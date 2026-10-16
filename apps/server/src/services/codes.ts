import { newShortCode } from '@inventory/shared';
import { one, run } from '../db/index.js';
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
