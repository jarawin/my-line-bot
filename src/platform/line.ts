import { processEvent } from '../core/process';
import { printEventLog, nextWebhookId } from '../utils/logger';
import { isDuplicate } from '../utils/seen-events';
import { notifyAllTelegramGroups } from './telegram';
import { getOrCreateUser, SystemState } from '../store/game-state';
import { saveUser, saveBankAccount, getNotifyGroups } from '../store/persistence';
import { IMAGE_DIR } from '../config/paths';
import { generateCreditFlex } from '../flex/credit-flex';
import { generateBankCarouselFlex } from '../flex/account-flex';
import { ReplyBuilder } from '../utils/response';
import type { CommandResult, LineMessage, LineReplyContext, Mention, MentionData, NormalizedEvent } from '../types';

const LINE_CHANNEL_ACCESS_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN!;

function buildLineMessageWithMentions(text: string, mentions?: MentionData[]): LineMessage {
    if (!mentions || mentions.length === 0) {
        return { type: 'text', text };
    }

    const everyoneMention = mentions.find(m => m.userId === 'EVERYONE');

    if (everyoneMention) {
        const finalText = text.includes('{everyone}') ? text : `{everyone}\n${text}`;
        return {
            type: 'textV2',
            text: finalText,
            substitution: {
                everyone: {
                    type: 'mention',
                    mentionee: { type: 'all' },
                },
            },
        };
    }

    const mentionLines: string[] = [];
    const mentionees: Array<{ index: number; length: number; userId: string }> = [];
    let currentIndex = 0;

    for (const mention of mentions) {
        const mentionText = `@${mention.displayName}`;
        mentionLines.push(mentionText);
        mentionees.push({
            index: currentIndex,
            length: mentionText.length,
            userId: mention.userId,
        });
        currentIndex += mentionText.length + 1;
    }

    const finalText = mentionLines.join('\n') + '\n' + text;
    return {
        type: 'text',
        text: finalText,
        mention: { mentionees },
    };
}

async function sendLineReply(
    ctx: LineReplyContext,
    result: CommandResult,
): Promise<{ replyMs: number; replyOk: boolean }> {
    const t0 = Date.now();

    const lineMessages: Record<string, unknown>[] = [];

    const richSlots = new Map<number, Record<string, unknown>>();
    if (result.lineMessages && result.lineMessageIndices) {
        for (let i = 0; i < result.lineMessages.length; i++) {
            const m = result.lineMessages[i]!;
            const idx = result.lineMessageIndices[i]!;
            const obj: Record<string, unknown> = { type: m.type };
            if (m.text) obj.text = m.text;
            if (m.originalContentUrl) obj.originalContentUrl = m.originalContentUrl;
            if (m.previewImageUrl) obj.previewImageUrl = m.previewImageUrl;
            if (m.altText) obj.altText = m.altText;
            if (m.contents) obj.contents = m.contents;
            if (m.packageId) obj.packageId = m.packageId;
            if (m.stickerId) obj.stickerId = m.stickerId;
            if (m.mention) obj.mention = m.mention;
            if (m.substitution) obj.substitution = m.substitution;
            richSlots.set(idx, obj);
        }
    }

    const mentionIndex = result.mentionAtIndex ?? 0;
    for (let i = 0; i < result.messages.length; i++) {
        if (richSlots.has(i)) {
            lineMessages.push(richSlots.get(i)!);
        } else {
            const text = result.messages[i]!;
            const lineMsg = buildLineMessageWithMentions(text, i === mentionIndex ? result.mentions : undefined);
            const obj: Record<string, unknown> = { type: lineMsg.type };
            if (lineMsg.text) obj.text = lineMsg.text;
            if (lineMsg.mention) obj.mention = lineMsg.mention;
            if (lineMsg.substitution) obj.substitution = lineMsg.substitution;
            lineMessages.push(obj);
        }
    }

    if (lineMessages.length === 0) return { replyMs: 0, replyOk: true };

    // quoteToken ใส่ได้เฉพาะ text/textV2 เท่านั้น
    if (ctx.quoteToken) {
        const indicesToQuote = result.quoteIndices ?? [0];
        for (const idx of indicesToQuote) {
            const msg = lineMessages[idx];
            if (msg && (msg.type === 'text' || msg.type === 'textV2')) {
                msg.quoteToken = ctx.quoteToken;
            }
        }
    }

    try {
        const res = await fetch('https://api.line.me/v2/bot/message/reply', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${LINE_CHANNEL_ACCESS_TOKEN}`,
            },
            body: JSON.stringify({ replyToken: ctx.replyToken, messages: lineMessages.slice(0, 5) }),
        });

        console.log(`[LINE][REPLY] ${res.status} ${res.statusText} | msgs=[${lineMessages.slice(0, 5).map(m => m.type).join(', ')}]`);

        if (!res.ok) {
            const errorBody = await res.text();
            const msgTypes = lineMessages.slice(0, 5).map(m => m.type).join(', ');
            console.error(`[LINE][ERROR] ${res.status} ${res.statusText} | msgs=[${msgTypes}] | ${errorBody}`);
        }

        return { replyMs: Date.now() - t0, replyOk: res.ok };
    } catch (err) {
        console.error('[LINE][ERROR] Exception during reply:', err);
        return { replyMs: Date.now() - t0, replyOk: false };
    }
}

async function pushToLineNotifyGroups(text: string): Promise<void> {
    const notifyGroups = getNotifyGroups('LINE');
    for (const group of notifyGroups) {
        try {
            await fetch('https://api.line.me/v2/bot/message/push', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${LINE_CHANNEL_ACCESS_TOKEN}`,
                },
                body: JSON.stringify({ to: group.id, messages: [{ type: 'text', text }] }),
            });
        } catch (e) {
            console.error('[LINE][NOTIFY] push failed:', e);
        }
    }
}

function parseLineEvents(body: any, wID: number, receivedAt: number): NormalizedEvent[] {
    const events: NormalizedEvent[] = [];
    const rawEvents = body.events ?? [];

    for (let i = 0; i < rawEvents.length; i++) {
        const event = rawEvents[i];
        if (event.type !== 'message' || event.message.type !== 'text') continue;

        const groupId: string = event.source.type === 'user'
            ? `dm_${event.source.userId}`
            : (event.source.groupId ?? event.source.roomId ?? '');
        if (!groupId) continue;

        const mentions: Mention[] = [];
        const mentionees = event.message.mention?.mentionees ?? [];
        for (const mentionee of mentionees) {
            if (mentionee.userId) {
                mentions.push({
                    userId: mentionee.userId,
                    platform: 'LINE',
                });
            }
        }

        events.push({
            platform: 'LINE',
            userId: event.source.userId,
            groupId,
            text: event.message.text.trim(),
            replyContext: {
                type: 'LINE',
                replyToken: event.replyToken,
                quoteToken: event.message.quoteToken,
            },
            mentions: mentions.length > 0 ? mentions : undefined,
            webhookId: wID,
            eventIndex: i + 1,
            totalEvents: rawEvents.length,
            receivedAt,
            transportMs: receivedAt - event.timestamp,
        });
    }

    return events;
}

async function handleImageMessage(event: any, groupId: string): Promise<void> {
    const shortId = SystemState.pendingImageFor.get(groupId);
    if (shortId === undefined) return;

    const account = SystemState.bankAccounts.get(shortId);
    if (!account) {
        SystemState.pendingImageFor.delete(groupId);
        return;
    }

    const messageId = event.message.id;
    const res = await fetch(`https://api-data.line.me/v2/bot/message/${messageId}/content`, {
        headers: { 'Authorization': `Bearer ${LINE_CHANNEL_ACCESS_TOKEN}` },
    });
    if (!res.ok) {
        console.error(`[LINE][IMAGE] Download failed: ${res.status} ${res.statusText}`);
        return;
    }

    const filename = `b${shortId}.jpg`;
    await Bun.write(`${IMAGE_DIR}/${filename}`, await res.arrayBuffer());

    const serverUrl = (process.env.SERVER_URL ?? `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
    account.imageUrl = `${serverUrl}/img/${filename}`;
    saveBankAccount(account);
    SystemState.pendingImageFor.delete(groupId);

    const accounts = [...SystemState.bankAccounts.values()].sort((a, b) => a.shortId - b.shortId);
    const active = accounts.find(a => a.isActive);
    const carouselAltText = `รายการบัญชี ${accounts.length} บัญชี | ใช้งาน: ${active ? `#b${active.shortId} ${active.bank}` : 'ไม่มี'}`;
    const carousel = generateBankCarouselFlex(accounts);

    await fetch('https://api.line.me/v2/bot/message/reply', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${LINE_CHANNEL_ACCESS_TOKEN}`,
        },
        body: JSON.stringify({
            replyToken: event.replyToken,
            messages: [
                { type: 'text', text: `✅ อัปเดตรูปบัญชี #b${shortId} (${account.bank}) เรียบร้อยแล้ว` },
                { type: 'flex', altText: carouselAltText, contents: carousel },
            ],
        }),
    });
}

async function handleMemberJoined(event: any, wID: number): Promise<void> {
    const t0 = Date.now();
    const members: Array<{ type: string; userId: string }> = event.joined?.members ?? [];
    const groupId: string = event.source?.groupId ?? '';
    const replyToken: string = event.replyToken ?? '';
    const evtId: string = (event.webhookEventId ?? '').substring(0, 10);

    if (!groupId || !SystemState.allowedGroups.has(groupId)) {
        for (const m of members) {
            if (m.type !== 'user') continue;
            printEventLog('LINE', wID, '·', 'JOIN', m.userId.substring(0, 12) + '...', undefined, `group not registered evtId:${evtId}`);
        }
        return;
    }

    for (const member of members) {
        if (member.type !== 'user') continue;

        const userShort = member.userId.substring(0, 10) + '...';

        if (SystemState.recentJoins.has(member.userId)) {
            printEventLog('LINE', wID, '⊘', 'JOIN', `${userShort}`, undefined, `dedup evtId:${evtId}`);
            continue;
        }

        const procStart = Date.now();
        const user = getOrCreateUser(member.userId, { platform: 'LINE' });
        const isNew = user.wasJustCreated;
        if (isNew) user.wasJustCreated = false;
        if (!user.isInGroup) {
            user.isInGroup = true;
            saveUser(user);
        }

        const userName = user.displayName ? `${user.displayName} #u${user.shortId}` : `#u${user.shortId}`;

        const groupInfo = SystemState.allowedGroups.get(groupId);
        const groupType = groupInfo?.type;
        const isPrivilegedGroup = groupType === 'BACKOFFICE' || groupType === 'NOTIFY';

        // Auto-promote to ADMIN when joining BACKOFFICE or NOTIFY (skip if already MASTER)
        let autoPromoted = false;
        if (isPrivilegedGroup && user.role !== 'MASTER' && user.role !== 'ADMIN') {
            user.role = 'ADMIN';
            autoPromoted = true;
            saveUser(user);
        }

        if (!replyToken) {
            printEventLog('LINE', wID, '·', 'JOIN', `${userShort} (${userName})`, undefined, `no replyToken evtId:${evtId}`);
            // Still send notification even without replyToken
            if (isPrivilegedGroup && user.role !== 'MASTER' && autoPromoted) {
                const notifyMsg = `📥 #u${user.shortId} ${user.displayName ?? member.userId.substring(0, 10)}\nเข้ากลุ่ม ${groupType}\n→ ตั้งเป็น ADMIN อัตโนมัติ`;
                queueMicrotask(async () => {
                    await pushToLineNotifyGroups(notifyMsg);
                    await notifyAllTelegramGroups([{ topic: 'Auto Promote', message: notifyMsg, level: 'INFO' }]);
                });
            }
            continue;
        }

        if (!SystemState.welcomeEnabled) {
            SystemState.recentJoins.add(member.userId);
            printEventLog('LINE', wID, '·', 'JOIN', `${userShort} (${userName})`, undefined, `welcome off evtId:${evtId}`);
            if (isPrivilegedGroup && user.role !== 'MASTER' && autoPromoted) {
                const notifyMsg = `📥 #u${user.shortId} ${user.displayName ?? member.userId.substring(0, 10)}\nเข้ากลุ่ม ${groupType}\n→ ตั้งเป็น ADMIN อัตโนมัติ`;
                queueMicrotask(async () => {
                    await pushToLineNotifyGroups(notifyMsg);
                    await notifyAllTelegramGroups([{ topic: 'Auto Promote', message: notifyMsg, level: 'INFO' }]);
                });
            }
            continue;
        }

        // Build greeting: no showWelcome for privileged groups
        const greeting = isNew ? 'ยินดีต้อนรับ {u0} 🎉' : 'ยินดีต้อนรับกลับมาอีกครั้ง {u0}';
        const flexes = generateCreditFlex({ user, transactions: [], currentRound: null, settledRound: null, showWelcome: !isPrivilegedGroup });
        const rb = ReplyBuilder.create().textV2UserMention(user.userId, greeting);
        for (const f of flexes) rb.flex(f.contents, f.altText ?? `#u${user.shortId} 💰 ${user.credit}`);

        const procMs = Date.now() - procStart;
        try {
            const replyStart = Date.now();
            await sendLineReply({ type: 'LINE', replyToken } as LineReplyContext, rb.build());
            const replyMs = Date.now() - replyStart;
            SystemState.recentJoins.add(member.userId);
            printEventLog('LINE', wID, '✓', 'JOIN', `${userShort} (${userName})`,
                { trans: t0 - t0, proc: procMs, reply: replyMs },
                `${isNew ? 'new' : 'returning'} evtId:${evtId}`);
            if (isPrivilegedGroup && user.role !== 'MASTER' && autoPromoted) {
                const notifyMsg = `📥 #u${user.shortId} ${user.displayName ?? member.userId.substring(0, 10)}\nเข้ากลุ่ม ${groupType}\n→ ตั้งเป็น ADMIN อัตโนมัติ`;
                queueMicrotask(async () => {
                    await pushToLineNotifyGroups(notifyMsg);
                    await notifyAllTelegramGroups([{ topic: 'Auto Promote', message: notifyMsg, level: 'INFO' }]);
                });
            }
        } catch (err) {
            console.error('[LINE][ERROR] memberJoined reply failed:', err);
            printEventLog('LINE', wID, '✗', 'JOIN', `${userShort} (${userName})`, undefined, `reply failed evtId:${evtId}`);
        }
        break;
    }
}

function handleMemberLeft(event: any, wID: number): void {
    const members: Array<{ type: string; userId: string }> = event.left?.members ?? [];
    const groupId: string = event.source?.groupId ?? '';
    const groupInfo = groupId ? SystemState.allowedGroups.get(groupId) : undefined;
    const groupType = groupInfo?.type;
    const isPrivilegedGroup = groupType === 'BACKOFFICE' || groupType === 'NOTIFY';

    for (const member of members) {
        if (member.type !== 'user') continue;
        const user = SystemState.users.get(member.userId);
        const userShort = member.userId.substring(0, 10) + '...';
        const userName = user?.displayName ? `${user.displayName} #u${user.shortId}` : (user ? `#u${user.shortId}` : 'unknown');
        if (user?.isInGroup) {
            user.isInGroup = false;
            saveUser(user);
        }
        printEventLog('LINE', wID, '·', 'LEFT', `${userShort} (${userName})`);

        // Auto-demote ADMIN when leaving BACKOFFICE or NOTIFY (skip MASTER)
        if (isPrivilegedGroup && user && user.role !== 'MASTER') {
            if (user.role === 'ADMIN') {
                user.role = 'CUSTOMER';
                saveUser(user);
                const notifyMsg = `📤 #u${user.shortId} ${user.displayName ?? member.userId.substring(0, 10)}\nออกกลุ่ม ${groupType}\n→ ลด role เป็น CUSTOMER`;
                queueMicrotask(async () => {
                    await pushToLineNotifyGroups(notifyMsg);
                    await notifyAllTelegramGroups([{ topic: 'Auto Demote', message: notifyMsg, level: 'INFO' }]);
                });
            }
        }
    }
}

export async function handleLineWebhook(req: Request): Promise<Response> {
    const receivedAt = Date.now();
    const wID = nextWebhookId();

    try {
        const body = await req.json() as any;

        for (const raw of body.events ?? []) {
            if (raw.webhookEventId && isDuplicate(raw.webhookEventId)) {
                const evtId = (raw.webhookEventId ?? '').substring(0, 10);
                printEventLog('LINE', wID, '⊘', 'DUP', raw.type ?? 'unknown', undefined, `evtId:${evtId}`);
                continue;
            }
            if (raw.type === 'memberJoined') await handleMemberJoined(raw, wID);
            else if (raw.type === 'memberLeft') handleMemberLeft(raw, wID);
            else if (raw.type === 'message' && raw.message?.type === 'image') {
                const gId: string = raw.source?.groupId ?? raw.source?.roomId ?? '';
                const uShort = (raw.source?.userId ?? 'unknown').substring(0, 12) + '...';
                printEventLog('LINE', wID, '·', 'IMG', uShort, undefined, `gId:${gId.substring(0, 10)}`);
                if (gId) await handleImageMessage(raw, gId);
            }
        }

        const events = parseLineEvents(body, wID, receivedAt);

        if (events.length === 0) return new Response('OK');

        const tasks = events.map(async (event) => {
            const shortId = SystemState.users.get(event.userId)?.shortId;
            const uTag = shortId !== undefined ? ` #u${shortId}` : '';
            const eInfo = `E${event.eventIndex}/${event.totalEvents}${uTag}`;
            const processResult = await processEvent(event);

            if (!processResult) {
                printEventLog('LINE', event.webhookId, '·', 'MSG', event.text,
                    { trans: event.transportMs }, eInfo);
                return;
            }

            const { result, procMs } = processResult;

            if (result.messages.length === 0 && !result.lineMessages?.length) {
                printEventLog('LINE', event.webhookId, '·', 'CMD', event.text,
                    { trans: event.transportMs, proc: procMs }, eInfo);
                return;
            }

            const { replyMs, replyOk } = await sendLineReply(
                event.replyContext as LineReplyContext,
                result,
            );

            await notifyAllTelegramGroups(result.notifications);

            printEventLog('LINE', event.webhookId, replyOk ? '✓' : '✗', 'CMD', event.text,
                { trans: event.transportMs, proc: procMs, reply: replyMs }, eInfo);
        });

        await Promise.all(tasks);
        return new Response('OK');

    } catch (err) {
        console.error('[LINE][ERROR]', err);
        return new Response('Error', { status: 500 });
    }
}
