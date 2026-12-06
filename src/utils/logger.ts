const colors = {
    reset: '\x1b[0m', green: '\x1b[32m', red: '\x1b[31m',
    yellow: '\x1b[33m', cyan: '\x1b[36m', dim: '\x1b[2m', bold: '\x1b[1m',
};
const B = colors.bold, R = colors.reset, G = colors.green, Y = colors.yellow, C = colors.cyan;

export function printBoot(port: string | number, ms: number, users: number, groups: number, roundInfo: string): void {
    console.log(`${B}${G}━━ BOOT${R}  🐂 Blue Bull Bot  port=${port}`);
    console.log(`${G}     ✓${R} ${C}State${R}  ${users} users · ${groups} groups · ${roundInfo}`);
    console.log(`${G}     ✓${R} ${C}Ready${R}  in ${ms}ms`);
}

export function printShutdownStart(signal: string): void {
    console.log(`\n${Y}━━ DOWN${R}  ${signal}`);
}

export function printShutdownDone(): void {
    console.log(`${Y}     ✓${R} WAL checkpoint · DB closed`);
}
const pad = (n: number, size = 4) => n.toString().padStart(size, ' ');

let webhookCount = 0;

export function nextWebhookId(): number {
    return ++webhookCount;
}

// Legacy — kept for backward compat but prefer printEventLog
export function printLog(
    platform: string, wID: number, eID: number, totalE: number,
    msg: string, transMs: number, procMs: number, replyMs: number, ok: boolean,
) {
    const totalMs = transMs + procMs + replyMs;
    const latencyColor = totalMs > 1000 ? colors.red : totalMs > 500 ? colors.yellow : colors.green;
    const status = ok ? `${colors.green}✓${colors.reset}` : `${colors.red}✗${colors.reset}`;
    const cleanMsg = msg.replace(/\n/g, ' ').substring(0, 20);
    console.log(
        `${colors.dim}[${platform}][W${wID}-E${eID}-${totalE}]${colors.reset} ${status} ` +
        `${colors.cyan}📡 In:${pad(transMs)}ms${colors.reset} | ` +
        `${colors.yellow}⚡ Proc:${pad(procMs)}ms${colors.reset} | ` +
        `${colors.green}📤 Out:${pad(replyMs)}ms${colors.reset} | ` +
        `${latencyColor}⏱ Total:${pad(totalMs)}ms${colors.reset} ` +
        `→ "${colors.bold}${cleanMsg}${colors.reset}"`
    );
}

const D = colors.dim;

/**
 * Comprehensive event logger — logs every incoming event.
 *
 * icon:  '✓' matched/replied  '·' no-match/no-reply  '⊘' duplicate skip  '✗' error
 * label: 'CMD' | 'MSG' | 'JOIN' | 'LEFT' | 'IMG' | 'DUP' | 'ERR'
 */
export function printEventLog(
    platform: string,
    wID: number,
    icon: '✓' | '·' | '⊘' | '✗',
    label: string,
    detail: string,
    timings?: { trans?: number; proc?: number; reply?: number },
    note?: string,
): void {
    const iconColor =
        icon === '✓' ? colors.green :
        icon === '⊘' ? colors.dim :
        icon === '✗' ? colors.red : colors.reset;

    const labelPadded = label.padEnd(4);
    const cleanDetail = detail.replace(/\n/g, ' ').substring(0, 40);

    let timingStr = '';
    if (timings) {
        const { trans = 0, proc = 0, reply = 0 } = timings;
        const total = trans + proc + reply;
        const tc = total > 1000 ? colors.red : total > 500 ? colors.yellow : colors.green;
        timingStr = ` ${D}│${colors.reset} ` +
            `${D}T:${colors.reset}${pad(trans, 3)}ms ` +
            `${D}P:${colors.reset}${pad(proc, 3)}ms ` +
            `${D}R:${colors.reset}${pad(reply, 3)}ms ` +
            `${tc}Σ:${pad(total, 4)}ms${colors.reset}`;
    }

    const noteStr = note ? ` ${D}(${note})${colors.reset}` : '';

    console.log(
        `${D}[${platform}][W${String(wID).padStart(3, '0')}]${colors.reset} ` +
        `${iconColor}${icon} ${labelPadded}${colors.reset} ` +
        `${colors.bold}"${cleanDetail}"${colors.reset}` +
        `${timingStr}${noteStr}`,
    );
}
