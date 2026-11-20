/**
 * One-off data migration: give every container created under the random 5-char scheme a structured
 * code (`US-B001`: nearest ancestor zone, kind letter, creation order within zone + letter), parents
 * first and in creation order so numbering follows how the places were set up. Old codes stay in
 * `short_codes` as aliases, so already-printed QR labels keep resolving.
 */
import { isContainerCode } from '@inventory/shared';
import { all, one, run } from '../db/index.js';
import type { DB } from '../db/index.js';
import { nowIso } from '../lib/time.js';
import { issueContainerCode } from './codes.js';
import { alignContainerCodes, reindexContainerFts, zoneForCode } from './containers.js';

const NAME = '0004_container_codes_data';
const NAME_FOLLOW = '0010_container_codes_follow_place';

export function applyContainerCodesV4(db: DB): number {
  if (one(db, 'SELECT name FROM schema_migrations WHERE name = ?', NAME)) return 0;
  const rows = all<{ id: string; parent_id: string | null; kind: string; zone_code: string | null; short_code: string }>(db, 'SELECT id, parent_id, kind, zone_code, short_code FROM containers ORDER BY depth, created_at, id');
  let n = 0;
  const tx = db.transaction(() => {
    for (const r of rows) {
      if (isContainerCode(r.short_code)) continue;
      const code = issueContainerCode(db, r.id, zoneForCode(db, r.parent_id, r.zone_code), r.kind);
      run(db, 'UPDATE containers SET short_code = ? WHERE id = ?', code, r.id);
      reindexContainerFts(db, r.id);
      n++;
    }
    run(db, 'INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)', NAME, nowIso());
  });
  tx();
  return n;
}

/**
 * One-off: codes used to be given when a container was created and never again, so a box that was
 * moved, or whose shelf got another zone code, kept a prefix that no longer said where it is. This
 * brings every container in line once; from then on `alignContainerCodes` runs with each change.
 */
export function applyContainerCodesFollowPlace(db: DB): number {
  if (one(db, 'SELECT name FROM schema_migrations WHERE name = ?', NAME_FOLLOW)) return 0;
  let n = 0;
  const tx = db.transaction(() => {
    for (const r of all<{ id: string }>(db, 'SELECT id FROM containers WHERE parent_id IS NULL ORDER BY created_at, id')) n += alignContainerCodes(db, r.id).length;
    run(db, 'INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)', NAME_FOLLOW, nowIso());
  });
  tx();
  return n;
}
