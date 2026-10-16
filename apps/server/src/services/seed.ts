import type { Ctx } from '../context.js';
import { one, run } from '../db/index.js';
import { seedTaxonomy } from './categories.js';
import { createContainer, upsertKind } from './containers.js';
import { seedLabelSizes } from './labelSizes.js';
import { seedPrinters } from './printers.js';
import { reindexItemsInContainers } from './items.js';

const KINDS: Array<[string, string | null, string]> = [
  ['workspace', 'ls_4x6', 'building'], ['room', 'ls_4x6', 'door'], ['shelf', 'ls_4x1', 'shelf'], ['rack', 'ls_4x6', 'rack'], ['cabinet', 'ls_4x6', 'cabinet'], ['drawer', 'ls_4x2', 'drawer'],
  ['crate', 'ls_4x6', 'crate'], ['box', 'ls_3x3', 'box'], ['bin', 'ls_3x3', 'bin'], ['tray', 'ls_4x2', 'tray'], ['bag', 'ls_1x1', 'bag'], ['reel', 'ls_1x1', 'reel'], ['envelope', 'ls_2x1', 'envelope'],
  ['organiser', 'ls_4x2', 'grid'], ['compartment', 'ls_1x05', 'cell'], ['toolbox', 'ls_4x2', 'toolbox'], ['vehicle', 'ls_4x2', 'car'],
];

/** Idempotent first-run seed. */
export function seedBase(ctx: Ctx): { categories: number } {
  const { db } = ctx;
  seedLabelSizes(db);
  KINDS.forEach(([name, size, icon], i) => { if (!one(db, 'SELECT id FROM container_kinds WHERE id = ?', name)) upsertKind(db, { id: name, name, default_label_size_id: size, icon, sort_order: i * 10 }); });
  const categories = seedTaxonomy(db);
  if (!one(db, 'SELECT id FROM containers LIMIT 1')) {
    createContainer(db, { name: 'Workshop', kind: 'workspace', zone_code: 'W' }, (ids) => reindexItemsInContainers(db, ids));
  }
  seedPrinters(db);
  for (const sid of ['rs', 'lcsc', 'digikey', 'mouser', 'octopart']) run(db, 'INSERT OR IGNORE INTO supplier_status (id, enabled) VALUES (?, 1)', sid);
  return { categories };
}
