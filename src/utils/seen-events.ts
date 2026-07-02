/**
 * Idempotency guard — deduplicates webhook events by ID.
 * Keeps IDs for 2 minutes then evicts to prevent unbounded growth.
 */

const TTL_MS = 2 * 60 * 1000; // 2 minutes
const seen = new Map<string, number>(); // id → timestamp

export function isDuplicate(id: string): boolean {
    const now = Date.now();

    // Evict expired entries periodically (every ~100 checks)
    if (seen.size > 0 && seen.size % 100 === 0) {
        for (const [k, t] of seen) {
            if (now - t > TTL_MS) seen.delete(k);
        }
    }

    if (seen.has(id)) return true;
    seen.set(id, now);
    return false;
}
