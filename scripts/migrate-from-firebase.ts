/**
 * migrate-from-firebase.ts
 * ────────────────────────────────────────────────────────────────────────────
 * นำข้อมูล user จาก Firebase (export เป็น JSON) มา insert ลง SQLite ของ server ใหม่
 *
 * วิธีใช้:
 *   1. Export ข้อมูล user จาก Firebase เป็น JSON
 *   2. แก้ไข section "CONFIGURE" ด้านล่างให้ตรงกับโครงสร้าง Firebase ของคุณ
 *   3. รัน: bun run scripts/migrate-from-firebase.ts ./firebase-export.json
 *
 * ผลลัพธ์:
 *   - INSERT user ทุกคนลงตาราง users
 *   - INSERT transaction ประเภท DEPOSIT ตามยอดเครดิต (เพื่อให้ประวัติถูกต้อง)
 *   - แสดงสรุปจำนวน user ที่ import สำเร็จ/ข้ามไป
 */

import { Database } from 'bun:sqlite';
import { readFileSync } from 'fs';

// ─── CONFIGURE: แก้ field ให้ตรงกับโครงสร้าง Firebase ของคุณ ────────────────

/**
 * ฟังก์ชัน map: รับ entry จาก Firebase แล้วคืน object ที่ตรงกับ schema SQLite
 * key   = userId (LINE UID หรือ Telegram chatId)
 * value = ข้อมูล user จาก Firebase
 *
 * ตัวอย่าง Firebase structure:
 * {
 *   "users": {
 *     "Uabc123": { "name": "สมชาย", "balance": 5000, "platform": "LINE" },
 *     ...
 *   }
 * }
 */
function mapFirebaseUser(userId: string, data: Record<string, any>): {
    id: string;
    displayName: string | null;
    credit: number;
    platform: 'LINE' | 'TELEGRAM';
    role: 'CUSTOMER' | 'ADMIN' | 'MASTER';
} | null {
    // ── แก้ตรงนี้ให้ตรงกับ Firebase field names ของคุณ ──
    const credit = Number(data.balance ?? data.credit ?? data.amount ?? 0);
    const displayName: string | null = data.name ?? data.displayName ?? data.username ?? null;
    const platform: 'LINE' | 'TELEGRAM' =
        (data.platform === 'TELEGRAM' || String(userId).match(/^-?\d+$/)) ? 'TELEGRAM' : 'LINE';
    const role: 'CUSTOMER' | 'ADMIN' | 'MASTER' =
        data.role === 'ADMIN' ? 'ADMIN' :
        data.role === 'MASTER' ? 'MASTER' : 'CUSTOMER';

    // ข้าม user ที่ไม่มี userId หรือ credit = 0 (ถ้าต้องการ)
    if (!userId || userId === 'undefined') return null;

    return { id: userId, displayName, credit, platform, role };
}

/**
 * บอกว่า array of users อยู่ที่ path ไหนใน JSON
 * เช่น ถ้า JSON เป็น { "users": { ... } } ให้ return root.users
 * หรือถ้า JSON เป็น array [ {...}, ... ] ให้ return root โดยตรง
 */
function extractUsersFromJson(json: any): Record<string, any> {
    // ── แก้ตรงนี้ถ้า path ต่างออกไป ──
    if (json.users && typeof json.users === 'object') return json.users;
    if (json.members && typeof json.members === 'object') return json.members;
    // fallback: ถ้า root เป็น object ของ userId → data โดยตรง
    return json;
}

// ─── END CONFIGURE ───────────────────────────────────────────────────────────

const inputFile = process.argv[2];
if (!inputFile) {
    console.error('Usage: bun run scripts/migrate-from-firebase.ts <firebase-export.json>');
    process.exit(1);
}

const dbPath = process.env.DB_PATH ?? './betting.sqlite';
console.log(`📂 Database: ${dbPath}`);
console.log(`📄 Input:    ${inputFile}\n`);

const db = new Database(dbPath);
db.run(`PRAGMA journal_mode = WAL`);

const raw = JSON.parse(readFileSync(inputFile, 'utf-8'));
const usersMap = extractUsersFromJson(raw);
const entries = Object.entries(usersMap);

console.log(`🔍 พบ ${entries.length} records ใน Firebase export\n`);

// ── ดู short_id สูงสุดที่มีอยู่แล้ว ──
const maxShortIdRow = db.query(`SELECT MAX(short_id) as m FROM users`).get() as { m: number | null };
let nextShortId = (maxShortIdRow.m ?? 0) + 1;

let inserted = 0;
let skipped = 0;
let skippedIds: string[] = [];

const insertUser = db.prepare(`
    INSERT OR IGNORE INTO users
        (id, short_id, role, credit, platform, display_name, profile_picture_url,
         total_turnover, total_win, total_loss, is_in_group, is_active)
    VALUES (?, ?, ?, ?, ?, ?, NULL, 0, 0, 0, 1, 0)
`);

const insertTx = db.prepare(`
    INSERT INTO transactions (user_id, amount, type, ref_id, created_at)
    VALUES (?, ?, 'DEPOSIT', 'firebase-migration', ?)
`);

const now = Date.now();

db.transaction(() => {
    for (const [userId, data] of entries) {
        const mapped = mapFirebaseUser(userId, data as Record<string, any>);
        if (!mapped) {
            skipped++;
            skippedIds.push(userId);
            continue;
        }

        // ตรวจว่ามี user นี้อยู่แล้วหรือยัง
        const existing = db.query(`SELECT id FROM users WHERE id = ?`).get(mapped.id) as { id: string } | null;
        if (existing) {
            console.log(`  ⚠️  ข้าม (มีอยู่แล้ว): ${mapped.id} — ${mapped.displayName ?? ''}`);
            skipped++;
            continue;
        }

        insertUser.run(
            mapped.id,
            nextShortId,
            mapped.role,
            mapped.credit,
            mapped.platform,
            mapped.displayName,
        );

        // บันทึก DEPOSIT transaction ตามยอดเครดิต
        if (mapped.credit > 0) {
            insertTx.run(mapped.id, mapped.credit, now);
        }

        console.log(`  ✅ #u${nextShortId} [${mapped.platform}] ${mapped.displayName ?? mapped.id} — ${mapped.credit.toLocaleString()} บาท`);
        nextShortId++;
        inserted++;
    }
})();

console.log(`
────────────────────────────────────
✅ Import สำเร็จ : ${inserted} users
⚠️  ข้ามไป       : ${skipped} users
────────────────────────────────────`);

if (skippedIds.length > 0 && skippedIds.length <= 10) {
    console.log('IDs ที่ข้าม:', skippedIds.join(', '));
}

db.close();
