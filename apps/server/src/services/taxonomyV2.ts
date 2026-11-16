/**
 * One-off data migration to the version 2 category list (fewer, broader choices; electrical,
 * plumbing, heating and ventilation, computer, household and maintenance added).
 *
 *  - Categories that are still in the list move to their new place and take their new name, fields
 *    and synonyms. Synonyms and fields a person added to an original category are carried over.
 *  - Items of a retired category move to the one that took it over (LEGACY_CATEGORIES). Where the old
 *    category said something the new one does not (a screw's head), that becomes a param on the item.
 *  - Categories a person created are left alone; if their parent is retired they move with its items.
 *  - No item is renamed: an auto-composed name that would now come out differently is kept as it is
 *    and stops being auto-composed. The one exception is the " · Category" tag the app appends to a
 *    typed name when a category is tapped: the tag follows the item to its new category.
 */
import { LEGACY_CATEGORIES, TAXONOMY_SEED, TAXONOMY_SEED_V1, flattenSeed, unionSchema } from '@inventory/shared';
import type { ParamDef } from '@inventory/shared';
import { all, one, run } from '../db/index.js';
import type { DB } from '../db/index.js';
import { nowIso } from '../lib/time.js';
import { j, parseJson } from '../lib/json.js';
import { deleteCategory, effectiveSchema, getCategory, listCategories, seedExtra, seedTaxonomy, updateCategory } from './categories.js';
import { composedName, reindexAll, rowToItem, writeParams } from './items.js';
import { logEvent } from './events.js';

const NAME = '0008_taxonomy_v2_data';

export interface TaxonomyV2Result { moved: number; removed: number; kept_names: number }

export function applyTaxonomyV2(db: DB): TaxonomyV2Result | null {
  if (one(db, 'SELECT name FROM schema_migrations WHERE name = ?', NAME)) return null;
  const stats: TaxonomyV2Result = { moved: 0, removed: 0, kept_names: 0 };
  const tx = db.transaction(() => {
    // a new database has nothing to move: the current list is seeded directly
    if (one(db, 'SELECT id FROM categories LIMIT 1')) migrate(db, stats);
    run(db, 'INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)', NAME, nowIso());
  });
  tx();
  return stats;
}

function migrate(db: DB, stats: TaxonomyV2Result): void {
  const lower = (s: string) => s.toLowerCase();
  const seedRows = flattenSeed(TAXONOMY_SEED);
  const current = new Set(seedRows.map((r) => r.seed.code));
  const codeIds = () => new Map(all<{ id: string; code: string }>(db, 'SELECT id, code FROM categories').map((r) => [r.code.toUpperCase(), r.id]));

  // names that are composed from category and params today; step 6 keeps them from changing
  const composedBefore = new Set(all<any>(db, 'SELECT * FROM items WHERE name_auto = 1').map(rowToItem).filter((it) => composedName(db, it) === it.name).map((it) => it.id));

  // typed names that end in the " · Category" tag the app adds when a category is tapped; step 6 updates the tag
  const tagged = all<{ id: string; name: string; cat: string }>(db, "SELECT i.id, i.name, c.name cat FROM items i JOIN categories c ON c.id = i.category_id WHERE i.name LIKE '% · %'")
    .filter((r) => r.name.slice(r.name.lastIndexOf(' · ') + 3).trim().toLowerCase() === r.cat.toLowerCase());

  // 1. what people added to the original categories, so it is carried over
  const original = new Map(flattenSeed(TAXONOMY_SEED_V1).map((r) => [r.seed.code, r.seed]));
  const added = new Map<string, { synonyms: string[]; fields: ParamDef[] }>();
  for (const c of listCategories(db)) {
    const o = original.get(c.code);
    if (!o) continue;
    const syn = new Set((o.synonyms ?? []).map(lower));
    const keys = new Set((o.paramSchema ?? []).map((d) => d.key));
    added.set(c.code, { synonyms: c.synonyms.filter((s) => !syn.has(lower(s))), fields: c.param_schema.filter((d) => !keys.has(d.key)) });
  }

  // 2. the categories that are new
  seedTaxonomy(db);

  // 3. every category of the current list takes its place, name, fields and synonyms (parents first)
  let ids = codeIds();
  seedRows.forEach((row, i) => {
    const id = ids.get(row.seed.code)!;
    const own = LEGACY_CATEGORIES[row.seed.code];
    const sources = [
      ...(own && own.to !== row.seed.code ? [] : [row.seed.code]), // a code whose items moved on (PL) keeps none of its own additions
      ...Object.entries(LEGACY_CATEGORIES).filter(([from, l]) => l.to === row.seed.code && from !== row.seed.code).map(([from]) => from),
    ];
    const synonyms = [...(row.seed.synonyms ?? [])];
    for (const s of sources.flatMap((c) => added.get(c)?.synonyms ?? [])) if (!synonyms.some((x) => lower(x) === lower(s))) synonyms.push(s);
    updateCategory(db, id, {
      parent_id: row.parentCode ? ids.get(row.parentCode)! : null, name: row.seed.name, sort_order: (i + 1) * 10,
      param_schema: unionSchema(row.seed.paramSchema, sources.flatMap((c) => added.get(c)?.fields ?? [])), synonyms,
      label_style: row.seed.labelStyle ?? null, pictogram: row.seed.pictogram ?? null, noun: row.seed.noun ?? null, name_template: row.seed.nameTemplate ?? null,
      extra: { mpn_in_name: false, variants: [], ...seedExtra(row.seed) },
    });
  });

  // 4. items of retired and split categories move to their new category
  ids = codeIds();
  for (const [from, legacy] of Object.entries(LEGACY_CATEGORIES)) {
    const fromId = ids.get(from);
    if (!fromId) continue;
    for (const it of all<any>(db, 'SELECT * FROM items WHERE category_id = ?', fromId).map(rowToItem)) {
      const routed = legacy.route ? legacy.route.to[String(it.params[legacy.route.param] ?? '').trim().toLowerCase()] : undefined;
      const toId = ids.get(routed ?? legacy.to);
      if (!toId) continue;
      const params = { ...it.params };
      let stamped = false;
      for (const [k, v] of Object.entries(legacy.set ?? {})) if (params[k] === undefined || params[k] === null || params[k] === '') { params[k] = v; stamped = true; }
      if (toId === fromId && !stamped) continue;
      run(db, 'UPDATE items SET category_id = ?, params = ? WHERE id = ?', toId, j(params), it.id);
      if (stamped) writeParams(db, it.id, params, effectiveSchema(db, toId));
      if (toId !== fromId) stats.moved++;
    }
  }

  // 5. retired categories go, deepest first; what was learned about them (choices, field use) follows the items
  const retired = Object.entries(LEGACY_CATEGORIES)
    .filter(([from]) => !current.has(from))
    .map(([from, l]) => ({ cat: ids.get(from) ? getCategory(db, ids.get(from)!) : null, to: ids.get(l.to) ?? null }))
    .filter((r): r is { cat: NonNullable<ReturnType<typeof getCategory>>; to: string | null } => !!r.cat)
    .sort((a, b) => b.cat.depth - a.cat.depth);
  const replaced = new Map<string, string>();
  for (const r of retired) {
    if (r.to) {
      replaced.set(r.cat.id, r.to);
      run(db, `INSERT INTO choice_usage (category_id, key, value, count, last_used) SELECT ?, key, value, count, last_used FROM choice_usage WHERE category_id = ?
        ON CONFLICT(category_id, key, value) DO UPDATE SET count = count + excluded.count, last_used = MAX(last_used, excluded.last_used)`, r.to, r.cat.id);
    }
    run(db, 'DELETE FROM choice_usage WHERE category_id = ?', r.cat.id);
    deleteCategory(db, r.cat.id, r.to);
    stats.removed++;
  }
  for (const f of all<{ key: string; categories: string }>(db, 'SELECT key, categories FROM field_registry')) {
    const before: string[] = parseJson(f.categories, []);
    const after = [...new Set(before.map((id) => replaced.get(id) ?? id))];
    if (after.length !== before.length || after.some((id, i) => id !== before[i])) run(db, 'UPDATE field_registry SET categories = ? WHERE key = ?', j(after), f.key);
  }

  // 6. nobody's item is renamed by this: a name that would now be composed differently stays as it is
  for (const it of all<any>(db, 'SELECT * FROM items WHERE name_auto = 1').map(rowToItem)) {
    if (!composedBefore.has(it.id) || composedName(db, it) === it.name) continue;
    run(db, 'UPDATE items SET name_auto = 0 WHERE id = ?', it.id);
    stats.kept_names++;
  }
  // the category tag on a typed name follows the item ("Quickwire · Electrical (mains)" → "Quickwire · Connectors & terminals")
  for (const t of tagged) {
    const now = one<{ name: string }>(db, 'SELECT c.name FROM items i JOIN categories c ON c.id = i.category_id WHERE i.id = ?', t.id);
    if (now && now.name.toLowerCase() !== t.cat.toLowerCase()) run(db, 'UPDATE items SET name = ? WHERE id = ?', `${t.name.slice(0, t.name.lastIndexOf(' · '))} · ${now.name}`, t.id);
  }
  reindexAll(db);
  logEvent(db, 'taxonomy.v2', 'category', null, { ...stats });
}
