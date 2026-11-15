import { containerCode, codeKindLetter, codeZone, newShortCode } from '@inventory/shared';
import { all, one, run } from '../db/index.js';
import type { DB } from '../db/index.js';
import { nowIso } from '../lib/time.js';

/** Issue a unique short code that has never been used (even by deleted rows). */
export function issueShortCode(db: DB, kind: 'item' | 'container', targetId: string): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    const len = attempt < 20 ? 5 : 6;
    const code = newShortCode(len);
    const exists = one(db, 'SELECT code FROM short_codes WHERE code = ?', code);
    if (exists) continue;
    run(db, 'INSERT INTO short_codes (code, kind, target_id, issued_at) VALUES (?, ?, ?, ?)', code, kind, targetId, nowIso());
    return code;
  }
  throw new Error('could not allocate a short code');
}

/**
 * Structured container code `<zone>-<kind letter><NNN>` (see `containerCode()` in @inventory/shared):
 * the next number after the highest already issued for that zone + letter, recorded in `short_codes`
 * so a code is never reused even after a delete.
 */
export function issueContainerCode(db: DB, targetId: string, zone: string | null | undefined, kind: string | null | undefined): string {
  const prefix = `${codeZone(zone)}-${codeKindLetter(kind)}`;
  const rows = all<{ code: string }>(db, "SELECT code FROM short_codes WHERE kind = 'container' AND code LIKE ?", prefix + '%');
  const live = all<{ short_code: string }>(db, 'SELECT short_code FROM containers WHERE short_code LIKE ?', prefix + '%');
  let max = 0;
  for (const c of [...rows.map((r) => r.code), ...live.map((r) => r.short_code)]) {
    const m = c.startsWith(prefix) ? /^(\d+)$/.exec(c.slice(prefix.length)) : null;
    if (m) max = Math.max(max, Number(m[1]));
  }
  const code = containerCode(zone, kind, max + 1);
  run(db, 'INSERT INTO short_codes (code, kind, target_id, issued_at) VALUES (?, ?, ?, ?)', code, 'container', targetId, nowIso());
  return code;
}
