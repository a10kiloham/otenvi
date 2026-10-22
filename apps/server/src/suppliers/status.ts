import type { DB } from '../db/index.js';
import { all, one, run } from '../db/index.js';
import { nowIso } from '../lib/time.js';

export interface StatusRow {
  id: string;
  enabled: number;
  last_success_at: string | null;
  last_error: string | null;
  last_error_at: string | null;
  cooldown_until: string | null;
  extra: string;
}

function ensure(db: DB, id: string): void {
  run(db, 'INSERT OR IGNORE INTO supplier_status (id, enabled) VALUES (?, 1)', id);
}

export function getStatusRow(db: DB, id: string): StatusRow | undefined {
  return one<StatusRow>(db, 'SELECT * FROM supplier_status WHERE id = ?', id);
}
export function allStatusRows(db: DB): StatusRow[] {
  return all<StatusRow>(db, 'SELECT * FROM supplier_status');
}

export function markSuccess(db: DB, id: string): void {
  ensure(db, id);
  run(db, 'UPDATE supplier_status SET last_success_at = ?, last_error = NULL, last_error_at = NULL, cooldown_until = NULL WHERE id = ?', nowIso(), id);
}

export function markError(db: DB, id: string, error: string): void {
  ensure(db, id);
  run(db, 'UPDATE supplier_status SET last_error = ?, last_error_at = ? WHERE id = ?', error.slice(0, 500), nowIso(), id);
}

export function markCooldown(db: DB, id: string, ms: number, error: string): void {
  ensure(db, id);
  const until = new Date(Date.now() + ms).toISOString();
  run(db, 'UPDATE supplier_status SET cooldown_until = ?, last_error = ?, last_error_at = ? WHERE id = ?', until, error.slice(0, 500), nowIso(), id);
}

export function clearCooldown(db: DB, id: string): void {
  ensure(db, id);
  run(db, 'UPDATE supplier_status SET cooldown_until = NULL WHERE id = ?', id);
}

/** ISO timestamp if the supplier is currently cooling down, else null. */
export function cooldownUntil(db: DB, id: string): string | null {
  const row = getStatusRow(db, id);
  if (!row?.cooldown_until) return null;
  return new Date(row.cooldown_until).getTime() > Date.now() ? row.cooldown_until : null;
}
