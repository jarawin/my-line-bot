import { FIXED_ODDS as K1_FIXED_ODDS } from './tenants/k1';

export interface FixedOddsConfig {
    side: 'ด' | 'ง' | 'ส';
    isSingleSide: boolean;
    isEqualOdds?: boolean;
    underdogWin?: number;
    favLoss?: number;
    favWin?: number;
    // Precomputed ratios (percentage-based, used directly with calculator formula)
    // If these are set, they bypass the normal favLoss/favWin/underdogWin computation
    redLossRatio?: number;
    redWinRatio?: number;
    blueLossRatio?: number;
    blueWinRatio?: number;
    // Display labels for flex card (used instead of d(ratio) for fixed odds)
    redLossLabel?: string;   // e.g., "50"
    redWinLabel?: string;    // e.g., "1"
    blueLossLabel?: string;  // e.g., "1"
    blueWinLabel?: string;   // e.g., "20"
}

export const FIXED_ODDS: Record<string, FixedOddsConfig> = {
    "ส/9/9": {
        side: 'ส',
        isSingleSide: false,
        isEqualOdds: true,
        favLoss: 10,
        favWin: 9,
    },

    // ─── ด/* (RED = ต่อ/favorite) ────────────────────────────────────────────
    "ด/50/1": {
        side: 'ด',
        isSingleSide: false,
        redLossRatio: 100, redWinRatio: 2,
        blueLossRatio: 5, blueWinRatio: 100,
        redLossLabel: '50', redWinLabel: '1',
        blueLossLabel: '1', blueWinLabel: '20',
    },
    "ด/50": {
        side: 'ง',
        isSingleSide: true,
        blueLossLabel: '1', blueWinLabel: '50',
        blueLossRatio: 2, blueWinRatio: 100,
    },
    "ด/40/1": {
        side: 'ด',
        isSingleSide: false,
        redLossRatio: 100, redWinRatio: 2.5,
        blueLossRatio: 5, blueWinRatio: 100,
        redLossLabel: '40', redWinLabel: '1',
        blueLossLabel: '1', blueWinLabel: '20',
    },
    "ด/40": {
        side: 'ง',
        isSingleSide: true,
        blueLossLabel: '1', blueWinLabel: '40',
        blueLossRatio: 2.5, blueWinRatio: 100,
    },
    "ด/30/1": {
        side: 'ด',
        isSingleSide: false,
        redLossRatio: 100, redWinRatio: 100 / 30,
        blueLossRatio: 10, blueWinRatio: 100,
        redLossLabel: '30', redWinLabel: '1',
        blueLossLabel: '1', blueWinLabel: '10',
    },
    "ด/30": {
        side: 'ง',
        isSingleSide: true,
        blueLossLabel: '1', blueWinLabel: '30',
        blueLossRatio: 100 / 30, blueWinRatio: 100,
    },
    "ด/20/1": {
        side: 'ด',
        isSingleSide: false,
        redLossRatio: 100, redWinRatio: 5,
        blueLossRatio: 10, blueWinRatio: 100,
        redLossLabel: '20', redWinLabel: '1',
        blueLossLabel: '1', blueWinLabel: '10',
    },
    "ด/20": {
        side: 'ง',
        isSingleSide: true,
        blueLossLabel: '1', blueWinLabel: '20',
        blueLossRatio: 5, blueWinRatio: 100,
    },
    "ด/15/1": {
        side: 'ด',
        isSingleSide: false,
        redLossLabel: '15', redWinLabel: '1',
        redLossRatio: 100, redWinRatio: 100 / 15,
        blueLossLabel: '2', blueWinLabel: '10',
        blueLossRatio: 20, blueWinRatio: 100,
    },
    "ด/15": {
        side: 'ง',
        isSingleSide: true,
        blueLossLabel: '1', blueWinLabel: '15',
        blueLossRatio: 100 / 15, blueWinRatio: 100,
    },
    "ด/10/1": {
        side: 'ด',
        isSingleSide: false,
        redLossRatio: 100, redWinRatio: 10,
        blueLossRatio: 25, blueWinRatio: 100,
        redLossLabel: '10', redWinLabel: '1',
        blueLossLabel: '2.5', blueWinLabel: '10',
    },
    "ด/10": {
        side: 'ง',
        isSingleSide: true,
        blueLossLabel: '1', blueWinLabel: '10',
        blueLossRatio: 10, blueWinRatio: 100,
    },

    // ─── ง/* (BLUE = ต่อ/favorite) ────────────────────────────────────────────
    "ง/50/1": {
        side: 'ง',
        isSingleSide: false,
        redLossRatio: 5, redWinRatio: 100,
        blueLossRatio: 100, blueWinRatio: 2,
        redLossLabel: '1', redWinLabel: '20',
        blueLossLabel: '50', blueWinLabel: '1',
    },
    "ง/50": {
        side: 'ง',
        isSingleSide: true,
        redLossLabel: '1', redWinLabel: '50',
        redLossRatio: 2, redWinRatio: 100,
    },
    "ง/40/1": {
        side: 'ง',
        isSingleSide: false,
        redLossRatio: 5, redWinRatio: 100,
        blueLossRatio: 100, blueWinRatio: 2.5,
        redLossLabel: '1', redWinLabel: '20',
        blueLossLabel: '40', blueWinLabel: '1',
    },
    "ง/40": {
        side: 'ง',
        isSingleSide: true,
        redLossLabel: '1', redWinLabel: '40',
        redLossRatio: 2.5, redWinRatio: 100,
    },
    "ง/30/1": {
        side: 'ง',
        isSingleSide: false,
        redLossRatio: 10, redWinRatio: 100,
        blueLossRatio: 100, blueWinRatio: 100 / 30,
        redLossLabel: '1', redWinLabel: '10',
        blueLossLabel: '30', blueWinLabel: '1',
    },
    "ง/30": {
        side: 'ง',
        isSingleSide: true,
        redLossLabel: '1', redWinLabel: '30',
        redLossRatio: 100 / 30, redWinRatio: 100,
    },
    "ง/20/1": {
        side: 'ง',
        isSingleSide: false,
        blueLossLabel: '20', blueWinLabel: '1',
        blueLossRatio: 100, blueWinRatio: 5, //100/20=5
        redLossLabel: '1', redWinLabel: '10',
        redLossRatio: 10, redWinRatio: 100,
    },
    "ง/20": {
        side: 'ง',
        isSingleSide: true,
        redLossLabel: '1', redWinLabel: '20',
        redLossRatio: 5, redWinRatio: 100,
    },
    "ง/15/1": {
        side: 'ง',
        isSingleSide: false,
        blueLossLabel: '15', blueWinLabel: '1',
        blueLossRatio: 100, blueWinRatio: 100 / 15,
        redLossLabel: '2', redWinLabel: '10',
        redLossRatio: 20, redWinRatio: 100,
    },
    "ง/15": {
        side: 'ง',
        isSingleSide: true,
        redLossLabel: '1', redWinLabel: '15',
        redLossRatio: 100 / 15, redWinRatio: 100,
    },
    "ง/10/1": {
        side: 'ง',
        isSingleSide: false,
        blueLossLabel: '10', blueWinLabel: '1',
        blueLossRatio: 100, blueWinRatio: 10,
        redLossLabel: '2.5', redWinLabel: '10',
        redLossRatio: 25, redWinRatio: 100,
    },
    "ง/10": {
        side: 'ง',
        isSingleSide: true,
        redLossLabel: '1', redWinLabel: '10',
        redLossRatio: 10, redWinRatio: 100,
    },
};

// ─── ตารางราคาแยกตามลูกค้า (เลือกด้วย env TENANT ใน bot_*.toml หรือ .env) ───
// ลูกค้าที่ไม่ได้อยู่ในรายการนี้จะใช้ FIXED_ODDS (default) ด้านบน
const TENANT_FIXED_ODDS: Record<string, Record<string, FixedOddsConfig>> = {
    k1: K1_FIXED_ODDS,
};

const TENANT = (process.env.TENANT ?? '').trim().toLowerCase();
const ACTIVE_FIXED_ODDS = TENANT_FIXED_ODDS[TENANT] ?? FIXED_ODDS;

console.log(`[fixed-odds] TENANT=${TENANT || '(none)'} → using ${TENANT_FIXED_ODDS[TENANT] ? TENANT : 'default'} table`);

export function getFixedOdds(commandPrefix: string): FixedOddsConfig | null {
    return ACTIVE_FIXED_ODDS[commandPrefix] ?? null;
}
