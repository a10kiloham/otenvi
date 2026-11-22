import { BUILTIN_LABEL_SIZES, builtinSortOrder, dotsFor, newId } from '@inventory/shared';
import type { LabelSize } from '@inventory/shared';
import { all, one, run } from '../db/index.js';
import type { DB } from '../db/index.js';
import { badRequest, notFound } from '../lib/errors.js';
import { nowIso } from '../lib/time.js';

/** All sizes, or only the offered (non-hidden) ones for pickers. */
export function listLabelSizes(db: DB, opts: { offered?: boolean } = {}): LabelSize[] {
  return all(db, `SELECT * FROM label_sizes ${opts.offered ? 'WHERE hidden = 0 ' : ''}ORDER BY sort_order, width_in * height_in`);
}
export function getLabelSize(db: DB, id: string): LabelSize | null {
  return one(db, 'SELECT * FROM label_sizes WHERE id = ? OR name = ?', id, id) ?? null;
}
export function upsertLabelSize(db: DB, input: Partial<LabelSize> & { name: string; width_in: number; height_in: number }, id?: string): LabelSize {
  if (!(input.width_in > 0 && input.height_in > 0)) throw badRequest('width/height must be positive');
  if (input.width_in > 4.09) throw badRequest('ZD621 max print width is 4.09"');
  const existing = id ? getLabelSize(db, id) : null;
  const theId = existing?.id ?? id ?? newId();
  const orientation = input.orientation ?? existing?.orientation ?? 'portrait';
  if (orientation !== 'portrait' && orientation !== 'landscape') throw badRequest('orientation must be portrait or landscape');
  run(db, `INSERT INTO label_sizes (id, name, width_in, height_in, width_dots, height_dots, variant, default_printer_id, is_builtin, sort_order, orientation, hidden) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, width_in = excluded.width_in, height_in = excluded.height_in, width_dots = excluded.width_dots, height_dots = excluded.height_dots, variant = excluded.variant, default_printer_id = excluded.default_printer_id, sort_order = excluded.sort_order, orientation = excluded.orientation, hidden = excluded.hidden`,
    theId, input.name, input.width_in, input.height_in, dotsFor(input.width_in), dotsFor(input.height_in), input.variant ?? existing?.variant ?? 'auto', input.default_printer_id ?? existing?.default_printer_id ?? null, existing?.is_builtin ?? input.is_builtin ?? 0, input.sort_order ?? existing?.sort_order ?? 100,
    orientation, input.hidden === undefined ? (existing?.hidden ?? 0) : (input.hidden ? 1 : 0));
  return getLabelSize(db, theId)!;
}
export function deleteLabelSize(db: DB, id: string): void {
  const s = getLabelSize(db, id);
  if (!s) throw notFound('Label size not found');
  run(db, 'DELETE FROM label_sizes WHERE id = ?', s.id);
}
/** Adds the built-in sizes a database does not have yet (a size added in a later version appears on the next start). */
export function seedLabelSizes(db: DB): void {
  for (const s of BUILTIN_LABEL_SIZES) {
    // by id only: a size the user made with the same name must not hide a built-in
    if (one(db, 'SELECT id FROM label_sizes WHERE id = ?', s.id)) continue;
    run(db, 'INSERT INTO label_sizes (id, name, width_in, height_in, width_dots, height_dots, variant, is_builtin, sort_order, orientation, hidden) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)', s.id, s.name, s.width_in, s.height_in, dotsFor(s.width_in), dotsFor(s.height_in), s.variant, builtinSortOrder(s.id), s.orientation ?? 'portrait', s.hidden ? 1 : 0);
  }
}

/** Container kinds and their default label size after milestone 3b (building, room, container first). */
export const CONTAINER_KIND_SEED: Array<[name: string, size: string | null, icon: string]> = [
  ['building', 'ls_4x6', 'business'], ['room', 'ls_4x6', 'door'], ['container', 'ls_3x3', 'cube'],
  ['workspace', 'ls_4x6', 'building'], ['shelf', 'ls_4x6', 'shelf'], ['rack', 'ls_4x6', 'rack'], ['cabinet', 'ls_4x6', 'cabinet'],
  ['crate', 'ls_3x3', 'crate'], ['box', 'ls_3x3', 'box'], ['bin', 'ls_3x3', 'bin'], ['tray', 'ls_3x3', 'tray'], ['drawer', 'ls_3x3', 'drawer'], ['organiser', 'ls_3x3', 'grid'], ['toolbox', 'ls_3x3', 'toolbox'],
  ['bag', 'ls_3x3', 'bag'], ['reel', 'ls_3x3', 'reel'], ['envelope', 'ls_3x3', 'envelope'], ['compartment', 'ls_3x3', 'cell'], ['vehicle', 'ls_4x6', 'car'],
];

/**
 * One-shot data step for migration 0003_labels (recorded in schema_migrations so user edits are
 * never overwritten later): hide the item/strip built-ins, add the three kinds and point the
 * existing kinds at the offered sizes, ordering building, room, container first. Existing
 * containers, their label_size_id and all print history are left untouched.
 */
export function applyLabelsV3Data(db: DB): boolean {
  const marker = '0003_labels_data';
  if (one(db, 'SELECT name FROM schema_migrations WHERE name = ?', marker)) return false;
  const tx = db.transaction(() => {
    for (const s of BUILTIN_LABEL_SIZES) run(db, 'UPDATE label_sizes SET hidden = ?, orientation = ? WHERE id = ? AND is_builtin = 1', s.hidden ? 1 : 0, s.orientation ?? 'portrait', s.id);
    for (const s of BUILTIN_LABEL_SIZES) run(db, 'UPDATE label_sizes SET sort_order = ? WHERE id = ? AND is_builtin = 1', builtinSortOrder(s.id), s.id);
    CONTAINER_KIND_SEED.forEach(([name, size, icon], i) => {
      const existing = one<{ id: string; icon: string | null }>(db, 'SELECT id, icon FROM container_kinds WHERE id = ? OR name = ?', name, name);
      if (existing) run(db, 'UPDATE container_kinds SET default_label_size_id = ?, sort_order = ? WHERE id = ?', size, i * 10, existing.id);
      else run(db, 'INSERT INTO container_kinds (id, name, default_label_size_id, icon, sort_order, has_label) VALUES (?, ?, ?, ?, ?, ?)', name, name, size, icon, i * 10, ['building', 'room', 'workspace', 'vehicle'].includes(name) ? 0 : 1);
    });
    // user-defined kinds keep their size unless it is now hidden; those fall back to 3x3
    run(db, "UPDATE container_kinds SET default_label_size_id = 'ls_3x3' WHERE default_label_size_id IN (SELECT id FROM label_sizes WHERE hidden = 1)");
    run(db, 'INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)', marker, nowIso());
  });
  tx();
  return true;
}
