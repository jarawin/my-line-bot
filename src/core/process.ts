import { getOrCreateUser, SystemState } from '../store/game-state';
import { saveUser } from '../store/persistence';
import { registerGroup } from '../commands/setup';
import { claimFoundingMaster } from '../commands/user';
import { dispatch } from './dispatch';
import { ReplyBuilder } from '../utils/response';
import { fetchAndSaveLineProfile } from '../platform/line-profile';
import { generateCreditFlex } from '../flex/credit-flex';
import type { CommandResult, NormalizedEvent, UserState } from '../types';

const profileFetchAttempted = new Set<string>();

export interface ProcessResult {
    result: CommandResult;
    procMs: number;
}

export function tryWelcomeUser(user: UserState, groupId: string): CommandResult | null {
    if (!user.wasJustCreated) return null;
    user.wasJustCreated = false;
    if (user.platform === 'LINE' && !profileFetchAttempted.has(user.userId)) {
        profileFetchAttempted.add(user.userId);
        queueMicrotask(() => { fetchAndSaveLineProfile(user, groupId); });
    }
    if (!SystemState.welcomeEnabled) return ReplyBuilder.create().build();
    const flexes = generateCreditFlex({ user, transactions: [], currentRound: null, settledRound: null, showWelcome: true });
    const rb = ReplyBuilder.create().textV2UserMention(user.userId, 'ยินดีต้อนรับ {u0} 🎉');
    for (const f of flexes) rb.flex(f.contents, f.altText ?? `#u${user.shortId} 💰 ${user.credit}`);
    return rb.build();
}

export async function processEvent(event: NormalizedEvent): Promise<ProcessResult | null> {
    const t0 = Date.now();
    const { platform, userId, groupId, text } = event;

    if (/^(betgroup|notifygroup|backgroup)$/i.test(text)) {
        const sender = getOrCreateUser(userId, {
            platform,
            autoAdmin: false,
            telegramUsername: event.telegramUsername,
        });

        if (sender.role !== 'MASTER') {
            return { result: ReplyBuilder.create().text('❌ เฉพาะ Master เท่านั้นที่สามารถลงทะเบียนกลุ่มได้').build(), procMs: Date.now() - t0 };
        }

        let reply: CommandResult;
        if (/^betgroup$/i.test(text)) {
            reply = registerGroup(groupId, platform, 'BETTING', groupId);
        } else if (/^notifygroup$/i.test(text)) {
            if (platform === 'LINE') {
                return { result: ReplyBuilder.create().text('❌ คำสั่งนี้ใช้ได้เฉพาะ Telegram เท่านั้น').build(), procMs: Date.now() - t0 };
            }
            reply = registerGroup(groupId, platform, 'NOTIFY', groupId);
        } else {
            reply = registerGroup(groupId, platform, 'BACKOFFICE', groupId);
        }
        return { result: reply, procMs: Date.now() - t0 };
    }

    if (/^fm$/i.test(text)) {
        const sender = getOrCreateUser(userId, {
            platform,
            autoAdmin: false,
            telegramUsername: event.telegramUsername,
        });
        sender.wasJustCreated = false; // prevent welcome flex on the very next command
        return { result: claimFoundingMaster(sender.userId), procMs: Date.now() - t0 };
    }

    const isDM = groupId.startsWith('dm_');
    const groupInfo = !isDM ? SystemState.allowedGroups.get(groupId) : undefined;
    if (!groupInfo && !isDM) return null;

    const groupType = groupInfo?.type ?? 'DM';
    const isNotifyGroup = groupType === 'NOTIFY';
    const sender = getOrCreateUser(userId, {
        platform,
        autoAdmin: isNotifyGroup,
        telegramUsername: event.telegramUsername,
    });

    // DM: ต้องเคยอยู่ในกลุ่มมาก่อน (shortId > 0 แต่ wasJustCreated = false หรือมี credit)
    // ถ้าเพิ่งสร้างใหม่จาก DM ให้ ignore (ไม่มีข้อมูลใดๆ ในระบบ)
    if (isDM && sender.wasJustCreated) {
        sender.wasJustCreated = false;
        saveUser(sender);
        return null;
    }

    if (!sender.isActive) {
        sender.isActive = true;
        saveUser(sender);
    }

    const welcome = tryWelcomeUser(sender, groupId);
    if (welcome) return { result: welcome, procMs: Date.now() - t0 };

    if (platform === 'LINE' && !sender.displayName && !profileFetchAttempted.has(userId)) {
        profileFetchAttempted.add(userId);
        queueMicrotask(() => { fetchAndSaveLineProfile(sender, groupId); });
    }

    if (isNotifyGroup && sender.role === 'CUSTOMER') {
        sender.role = 'ADMIN';
        saveUser(sender);
    }

    const result = await dispatch(userId, event.groupId, text, sender, groupType, event.mentions, event.replyContext);
    if (!result) {
        if (isDM) {
            const link = SystemState.adminLink;
            const msg = link
                ? `กรุณาติดต่อแอดมิน คลิกที่ลิ้งข้างล่างนี้:\n${link}`
                : 'กรุณาติดต่อแอดมิน';
            return { result: ReplyBuilder.create().text(msg).build(), procMs: Date.now() - t0 };
        }
        return null;
    }

    return { result, procMs: Date.now() - t0 };
}
