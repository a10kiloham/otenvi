import { BUILTIN_LABEL_SIZES, dotsFor, newId } from '@inventory/shared';
import type { LabelSize } from '@inventory/shared';
import { all, one, run } from '../db/index.js';
import type { DB } from '../db/index.js';
import { badRequest, notFound } from '../lib/errors.js';

export function listLabelSizes(db: DB): LabelSize[] {
  return all(db, 'SELECT * FROM label_sizes ORDER BY sort_order, width_in * height_in');
}
export function getLabelSize(db: DB, id: string): LabelSize | null {
  return one(db, 'SELECT * FROM label_sizes WHERE id = ? OR name = ?', id, id) ?? null;
}
export function upsertLabelSize(db: DB, input: Partial<LabelSize> & { name: string; width_in: number; height_in: number }, id?: string): LabelSize {
  if (!(input.width_in > 0 && input.height_in > 0)) throw badRequest('width/height must be positive');
  if (input.width_in > 4.09) throw badRequest('ZD621 max print width is 4.09"');
  const existing = id ? getLabelSize(db, id) : null;
  const theId = existing?.id ?? id ?? newId();
  run(db, `INSERT INTO label_sizes (id, name, width_in, height_in, width_dots, height_dots, variant, default_printer_id, is_builtin, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, width_in = excluded.width_in, height_in = excluded.height_in, width_dots = excluded.width_dots, height_dots = excluded.height_dots, variant = excluded.variant, default_printer_id = excluded.default_printer_id, sort_order = excluded.sort_order`,
    theId, input.name, input.width_in, input.height_in, dotsFor(input.width_in), dotsFor(input.height_in), input.variant ?? existing?.variant ?? 'auto', input.default_printer_id ?? existing?.default_printer_id ?? null, existing?.is_builtin ?? input.is_builtin ?? 0, input.sort_order ?? existing?.sort_order ?? 100);
  return getLabelSize(db, theId)!;
}
export function deleteLabelSize(db: DB, id: string): void {
  const s = getLabelSize(db, id);
  if (!s) throw notFound('Label size not found');
  run(db, 'DELETE FROM label_sizes WHERE id = ?', s.id);
}
export function seedLabelSizes(db: DB): void {
  BUILTIN_LABEL_SIZES.forEach((s, i) => {
    if (getLabelSize(db, s.id)) return;
    run(db, 'INSERT INTO label_sizes (id, name, width_in, height_in, width_dots, height_dots, variant, is_builtin, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)', s.id, s.name, s.width_in, s.height_in, dotsFor(s.width_in), dotsFor(s.height_in), s.variant, i * 10);
  });
}
