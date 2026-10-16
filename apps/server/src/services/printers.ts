import { newId } from '@inventory/shared';
import type { Printer } from '@inventory/shared';
import { all, one, run } from '../db/index.js';
import type { DB } from '../db/index.js';
import { nowIso } from '../lib/time.js';
import { j, parseJson } from '../lib/json.js';
import { badRequest, notFound } from '../lib/errors.js';

const toPrinter = (r: any): Printer => ({ ...r, extra: parseJson(r.extra, {}) });

export function listPrinters(db: DB): Printer[] {
  return all(db, 'SELECT * FROM printers ORDER BY is_default DESC, name').map(toPrinter);
}
export function getPrinter(db: DB, id: string): Printer | null {
  const r = one(db, 'SELECT * FROM printers WHERE id = ?', id);
  return r ? toPrinter(r) : null;
}
export interface PrinterInput { name: string; host: string; port?: number; dpi?: number; loaded_label_size_id?: string | null; darkness?: number; print_speed_ips?: number; is_default?: boolean; ascii_safe?: boolean; extra?: Record<string, unknown> }

export function createPrinter(db: DB, p: PrinterInput): Printer {
  if (!p.name?.trim() || !p.host?.trim()) throw badRequest('name and host are required');
  const id = newId();
  const now = nowIso();
  const first = !one(db, 'SELECT id FROM printers LIMIT 1');
  const tx = db.transaction(() => {
    if (p.is_default) run(db, 'UPDATE printers SET is_default = 0');
    run(db, `INSERT INTO printers (id, name, host, port, dpi, loaded_label_size_id, darkness, print_speed_ips, is_default, ascii_safe, extra, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, p.name.trim(), p.host.trim(), p.port ?? 9100, p.dpi ?? 300, p.loaded_label_size_id ?? null, p.darkness ?? 20, p.print_speed_ips ?? 3, p.is_default || first ? 1 : 0, p.ascii_safe ? 1 : 0, j(p.extra ?? {}), now, now);
  });
  tx();
  return getPrinter(db, id)!;
}
export function updatePrinter(db: DB, id: string, p: Partial<PrinterInput>): Printer {
  const cur = getPrinter(db, id);
  if (!cur) throw notFound('Printer not found');
  const tx = db.transaction(() => {
    if (p.is_default) run(db, 'UPDATE printers SET is_default = 0');
    run(db, `UPDATE printers SET name = ?, host = ?, port = ?, dpi = ?, loaded_label_size_id = ?, darkness = ?, print_speed_ips = ?, is_default = ?, ascii_safe = ?, extra = ?, updated_at = ? WHERE id = ?`,
      p.name?.trim() || cur.name, p.host?.trim() || cur.host, p.port ?? cur.port, p.dpi ?? cur.dpi, p.loaded_label_size_id === undefined ? cur.loaded_label_size_id : p.loaded_label_size_id, p.darkness ?? cur.darkness, p.print_speed_ips ?? cur.print_speed_ips,
      p.is_default === undefined ? cur.is_default : p.is_default ? 1 : 0, p.ascii_safe === undefined ? cur.ascii_safe : p.ascii_safe ? 1 : 0, j({ ...cur.extra, ...(p.extra ?? {}) }), nowIso(), id);
  });
  tx();
  return getPrinter(db, id)!;
}
export function deletePrinter(db: DB, id: string): void {
  run(db, 'DELETE FROM printers WHERE id = ?', id);
}
export function recordPrinterResult(db: DB, id: string, ok: boolean, error?: string): void {
  if (ok) run(db, 'UPDATE printers SET last_ok_at = ?, last_error = NULL WHERE id = ?', nowIso(), id);
  else run(db, 'UPDATE printers SET last_error = ? WHERE id = ?', error ?? 'error', id);
}
export function seedPrinters(db: DB): void {
  if (one(db, 'SELECT id FROM printers LIMIT 1')) return;
  createPrinter(db, { name: 'Zebra 4x6 (192.168.1.50)', host: '192.168.1.50', loaded_label_size_id: 'ls_4x6', is_default: false });
  createPrinter(db, { name: 'Zebra small labels (192.168.1.51)', host: '192.168.1.51', loaded_label_size_id: 'ls_1x1', is_default: true });
}
