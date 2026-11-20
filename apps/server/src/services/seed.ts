import type { Ctx } from '../context.js';
import { one, run } from '../db/index.js';
import { seedTaxonomy } from './categories.js';
import { createContainer, upsertKind } from './containers.js';
import { CONTAINER_KIND_SEED, applyLabelsV3Data, seedLabelSizes } from './labelSizes.js';
import { applyContainerCodesFollowPlace, applyContainerCodesV4 } from './containerCodes.js';
import { seedPrinters } from './printers.js';
import { reindexItemsInContainers } from './items.js';
import { applyTaxonomyV2, applyTaxonomyV3 } from './taxonomyV2.js';

const KINDS = CONTAINER_KIND_SEED;

/** Idempotent first-run seed. */
export function seedBase(ctx: Ctx): { categories: number } {
  const { db } = ctx;
  seedLabelSizes(db);
  KINDS.forEach(([name, size, icon], i) => { if (!one(db, 'SELECT id FROM container_kinds WHERE id = ?', name)) upsertKind(db, { id: name, name, default_label_size_id: size, icon, sort_order: i * 10 }); });
  applyLabelsV3Data(db);
  applyContainerCodesV4(db);
  applyContainerCodesFollowPlace(db);
  // existing data moves to the current category list before any missing defaults are added
  const fromFirstList = applyTaxonomyV2(db);
  applyTaxonomyV3(db, { alreadyCurrent: !!fromFirstList && fromFirstList.moved + fromFirstList.removed > 0 });
  const categories = seedTaxonomy(db);
  if (!one(db, 'SELECT id FROM containers LIMIT 1')) {
    createContainer(db, { name: 'Workshop', kind: 'workspace', zone_code: 'W' }, (ids) => reindexItemsInContainers(db, ids));
  }
  seedPrinters(db);
  for (const sid of ['rs', 'lcsc', 'digikey', 'mouser', 'octopart']) run(db, 'INSERT OR IGNORE INTO supplier_status (id, enabled) VALUES (?, 1)', sid);
  return { categories };
}
