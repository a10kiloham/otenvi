import { newId } from '@inventory/shared';
import type { EventRow } from '@inventory/shared';
import { all, run } from '../db/index.js';
import type { DB } from '../db/index.js';
import { nowIso } from '../lib/time.js';
import { parseJson } from '../lib/json.js';

export function logEvent(db: DB, kind: string, targetKind: string, targetId: string | null, data: Record<string, unknown> = {}): string {
  const id = newId();
  run(db, 'INSERT INTO events (id, at, kind, target_kind, target_id, data) VALUES (?, ?, ?, ?, ?, ?)', id, nowIso(), kind, targetKind, targetId, JSON.stringify(data));
  return id;
}

export function listEvents(db: DB, limit = 50, before?: string): EventRow[] {
  const rows = before
    ? all(db, 'SELECT * FROM events WHERE at < ? ORDER BY at DESC LIMIT ?', before, limit)
    : all(db, 'SELECT * FROM events ORDER BY at DESC LIMIT ?', limit);
  return rows.map((r: any) => ({ ...r, data: parseJson(r.data, {}) }));
}
