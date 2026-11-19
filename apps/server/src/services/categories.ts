import { newId, buildSynonymMap, buildVariantSynonymMap, currentCategoryCode, flattenSeed, matchVariant, TAXONOMY_SEED, TAXONOMY_SEED_V1, TAXONOMY_SEED_V2, unionSchema } from '@inventory/shared';
import type { Category, CategorySeed, CategoryVariant, ParamDef, VariantSynonymMap } from '@inventory/shared';
import { all, one, run } from '../db/index.js';
import type { DB } from '../db/index.js';
import { nowIso } from '../lib/time.js';
import { j, parseJson } from '../lib/json.js';
import { badRequest, notFound } from '../lib/errors.js';

export function rowToCategory(r: any): Category {
  return { ...r, param_schema: parseJson(r.param_schema, []), synonyms: parseJson(r.synonyms, []), extra: parseJson(r.extra, {}) };
}

export function listCategories(db: DB, withCounts = false): Category[] {
  const rows = all(db, 'SELECT * FROM categories ORDER BY depth, sort_order, name').map(rowToCategory);
  if (withCounts) {
    const stats = new Map<string, { c: number; last: string | null }>(all<any>(db, "SELECT category_id, COUNT(*) c, MAX(created_at) last FROM items WHERE status != 'archived' GROUP BY category_id").map((r) => [r.category_id, { c: r.c, last: r.last ?? null }]));
    for (const c of rows) { const st = stats.get(c.id); c.item_count = st?.c ?? 0; c.last_used = st?.last ?? null; }
  }
  return rows;
}

export function getCategory(db: DB, id: string): Category | null {
  const r = one(db, 'SELECT * FROM categories WHERE id = ?', id);
  return r ? rowToCategory(r) : null;
}
/** By code. A retired code (the original, finer categories) resolves to the category that took it over. */
export function getCategoryByCode(db: DB, code: string): Category | null {
  const r = one(db, 'SELECT * FROM categories WHERE code = ? COLLATE NOCASE', code) ?? one(db, 'SELECT * FROM categories WHERE code = ? COLLATE NOCASE', currentCategoryCode(code));
  return r ? rowToCategory(r) : null;
}
export function findCategoryByPath(db: DB, path: string): Category | null {
  const norm = path.split(/\s*[\/›>]\s*/).map((s) => s.trim()).filter(Boolean).join(' / ');
  const r = one(db, 'SELECT * FROM categories WHERE path = ? COLLATE NOCASE', norm) ?? one(db, 'SELECT * FROM categories WHERE name = ? COLLATE NOCASE ORDER BY depth DESC LIMIT 1', norm.split(' / ').pop());
  if (r) return rowToCategory(r);
  // a path from before the category list was regrouped (an old export, "Electronics / Semiconductors / LEDs")
  const last = norm.split(' / ').pop()!.toLowerCase();
  const old = ORIGINAL_PATHS.get(norm.toLowerCase()) ?? ORIGINAL_NAMES.get(last);
  return old ? getCategoryByCode(db, old) : null;
}
// names and paths of the earlier lists still find their category (an old CSV, a path a model remembers)
const ORIGINAL_ROWS = [...flattenSeed(TAXONOMY_SEED_V1), ...flattenSeed(TAXONOMY_SEED_V2)];
const ORIGINAL_PATHS = new Map(ORIGINAL_ROWS.map((r) => [r.path.join(' / ').toLowerCase(), r.seed.code]));
const ORIGINAL_NAMES = new Map(ORIGINAL_ROWS.map((r) => [r.seed.name.toLowerCase(), r.seed.code]));

/** Ancestors from root to the category itself. */
export function categoryChain(db: DB, id: string | null): Category[] {
  const chain: Category[] = [];
  let cur = id ? getCategory(db, id) : null;
  while (cur) { chain.unshift(cur); cur = cur.parent_id ? getCategory(db, cur.parent_id) : null; }
  return chain;
}

/** Own schema, falling back to the nearest ancestor with one. Ancestors' schemas are merged (child keys win). */
export function effectiveSchema(db: DB, id: string | null): ParamDef[] {
  const chain = categoryChain(db, id);
  const byKey = new Map<string, ParamDef>();
  for (const c of chain) for (const d of c.param_schema) byKey.set(d.key, d);
  // if the leaf has its own schema, keep its ordering first
  const leaf = chain[chain.length - 1];
  if (!leaf) return [];
  const ordered: ParamDef[] = [];
  for (const d of leaf.param_schema) { ordered.push(byKey.get(d.key)!); byKey.delete(d.key); }
  for (const d of byKey.values()) ordered.push(d);
  return ordered;
}

/** The kind of thing an item is within its category, when the category tells kinds apart (an LED in "Diodes & LEDs"). */
export function itemVariant(db: DB, categoryId: string | null, params?: Record<string, unknown> | null): CategoryVariant | null {
  const c = categoryId && params ? getCategory(db, categoryId) : null;
  return matchVariant(c?.extra?.variants as CategoryVariant[] | undefined, params);
}

/**
 * The schema that names and labels one item: its kind's own fields first, in their own order, then the
 * rest of the category's. Forms use `effectiveSchema` (every field of the category).
 */
export function itemSchema(db: DB, categoryId: string | null, params?: Record<string, unknown> | null): ParamDef[] {
  const schema = effectiveSchema(db, categoryId);
  const variant = itemVariant(db, categoryId, params);
  return variant?.schema?.length ? unionSchema(variant.schema, schema) : schema;
}

/**
 * Inherited attributes (label style, pictogram, noun) resolved up the chain. With an item's `params`,
 * the category's variants apply: an LED in "Diodes & LEDs" is named and drawn as an LED.
 */
export function effectiveCategoryMeta(db: DB, id: string | null, params?: Record<string, unknown> | null): { label_style: string; pictogram: string | null; noun: string | null; code: string | null; path: string | null; top: Category | null; leaf: Category | null; name_template: string | null; mpn_in_name: boolean } {
  const chain = categoryChain(db, id);
  let label_style = 'solid', pictogram: string | null = null, noun: string | null = null, name_template: string | null = null, mpn_in_name = false;
  for (const c of chain) {
    if (c.label_style) label_style = c.label_style;
    if (c.pictogram) pictogram = c.pictogram;
    if (c.noun) noun = c.noun;
    if (c.name_template) name_template = c.name_template;
    if (c.extra?.mpn_in_name !== undefined) mpn_in_name = !!c.extra.mpn_in_name;
  }
  const leaf = chain[chain.length - 1] ?? null;
  const variant = matchVariant(leaf?.extra?.variants as CategoryVariant[] | undefined, params);
  if (variant) {
    if (variant.noun) noun = variant.noun;
    if (variant.pictogram) pictogram = variant.pictogram;
    if (variant.mpnInName !== undefined) mpn_in_name = variant.mpnInName;
  }
  return { label_style, pictogram, noun: noun ?? leaf?.name ?? null, code: leaf?.code ?? null, path: leaf?.path ?? null, top: chain[0] ?? null, leaf, name_template, mpn_in_name };
}

export function subtreeIds(db: DB, id: string): string[] {
  const out = [id];
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const r of all<any>(db, 'SELECT id FROM categories WHERE parent_id = ?', cur)) { out.push(r.id); stack.push(r.id); }
  }
  return out;
}

export function getSynonymMap(db: DB): Map<string, string[]> {
  return buildSynonymMap(all<any>(db, 'SELECT code, name, synonyms FROM categories').map((r) => ({ code: r.code, name: r.name, synonyms: parseJson(r.synonyms, []) })));
}

/** Options for `parseQuery` from the categories as they are in the database (people edit synonyms). */
export function parseOptions(db: DB): { synonyms: Map<string, string[]>; variantSynonyms: VariantSynonymMap } {
  const rows = all<any>(db, 'SELECT code, name, synonyms, extra FROM categories').map((r) => ({ code: r.code as string, name: r.name as string, synonyms: parseJson<string[]>(r.synonyms, []), variants: parseJson<{ variants?: CategoryVariant[] }>(r.extra, {}).variants }));
  return { synonyms: buildSynonymMap(rows), variantSynonyms: buildVariantSynonymMap(rows) };
}

function rematerialise(db: DB, id: string): void {
  const c = getCategory(db, id)!;
  const parent = c.parent_id ? getCategory(db, c.parent_id) : null;
  const path = parent ? `${parent.path} / ${c.name}` : c.name;
  const depth = parent ? parent.depth + 1 : 0;
  run(db, 'UPDATE categories SET path = ?, depth = ? WHERE id = ?', path, depth, id);
  for (const ch of all<any>(db, 'SELECT id FROM categories WHERE parent_id = ?', id)) rematerialise(db, ch.id);
}

export interface CategoryInput {
  name: string; code?: string; parent_id?: string | null; param_schema?: ParamDef[]; synonyms?: string[]; icon?: string | null;
  label_style?: string | null; pictogram?: string | null; noun?: string | null; name_template?: string | null; sort_order?: number; extra?: Record<string, unknown>;
}

function uniqueCode(db: DB, base: string, exceptId?: string): string {
  let code = base.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'CAT';
  let n = 2;
  while (true) {
    const r = one<any>(db, 'SELECT id FROM categories WHERE code = ?', code);
    if (!r || r.id === exceptId) return code;
    code = `${base.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)}${n++}`;
  }
}

export function createCategory(db: DB, input: CategoryInput, id = newId()): Category {
  const now = nowIso();
  const code = uniqueCode(db, input.code ?? input.name.slice(0, 6));
  const sort = input.sort_order ?? ((one<any>(db, 'SELECT MAX(sort_order) m FROM categories WHERE parent_id IS ?', input.parent_id ?? null)?.m ?? 0) + 10);
  run(db, `INSERT INTO categories (id, parent_id, name, code, path, depth, param_schema, synonyms, icon, label_style, pictogram, noun, name_template, sort_order, extra, created_at, updated_at)
    VALUES (?, ?, ?, ?, '', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, input.parent_id ?? null, input.name, code, j(input.param_schema ?? []), j(input.synonyms ?? []), input.icon ?? null, input.label_style ?? null, input.pictogram ?? null, input.noun ?? null, input.name_template ?? null, sort, j(input.extra ?? {}), now, now);
  rematerialise(db, id);
  return getCategory(db, id)!;
}

export function updateCategory(db: DB, id: string, patch: Partial<CategoryInput>): Category {
  const c = getCategory(db, id);
  if (!c) throw notFound('Category not found');
  if (patch.parent_id !== undefined && patch.parent_id !== null) {
    if (patch.parent_id === id || subtreeIds(db, id).includes(patch.parent_id)) throw badRequest('Cannot move a category under itself');
  }
  const code = patch.code !== undefined ? uniqueCode(db, patch.code, id) : c.code;
  run(db, `UPDATE categories SET parent_id = ?, name = ?, code = ?, param_schema = ?, synonyms = ?, icon = ?, label_style = ?, pictogram = ?, noun = ?, name_template = ?, sort_order = ?, extra = ?, updated_at = ? WHERE id = ?`,
    patch.parent_id === undefined ? c.parent_id : patch.parent_id, patch.name ?? c.name, code, j(patch.param_schema ?? c.param_schema), j(patch.synonyms ?? c.synonyms), patch.icon === undefined ? c.icon : patch.icon,
    patch.label_style === undefined ? c.label_style : patch.label_style, patch.pictogram === undefined ? c.pictogram : patch.pictogram, patch.noun === undefined ? c.noun : patch.noun, patch.name_template === undefined ? c.name_template : patch.name_template,
    patch.sort_order ?? c.sort_order, j({ ...c.extra, ...(patch.extra ?? {}) }), nowIso(), id);
  rematerialise(db, id);
  return getCategory(db, id)!;
}

/** Delete a category; items and children move to `mergeIntoId` (or the parent). */
export function deleteCategory(db: DB, id: string, mergeIntoId?: string | null): void {
  const c = getCategory(db, id);
  if (!c) throw notFound('Category not found');
  const target = mergeIntoId ?? c.parent_id ?? null;
  if (target && subtreeIds(db, id).includes(target)) throw badRequest('Merge target is inside the deleted category');
  const tx = db.transaction(() => {
    run(db, 'UPDATE items SET category_id = ? WHERE category_id = ?', target, id);
    run(db, 'UPDATE categories SET parent_id = ? WHERE parent_id = ?', target, id);
    run(db, 'DELETE FROM categories WHERE id = ?', id);
    for (const ch of all<any>(db, 'SELECT id FROM categories WHERE parent_id IS ?', target)) rematerialise(db, ch.id);
  });
  tx();
}

/** Add a param to a category's schema (promote an ad-hoc field). */
export function adoptField(db: DB, id: string, def: ParamDef): Category {
  const c = getCategory(db, id);
  if (!c) throw notFound('Category not found');
  if (c.param_schema.some((d) => d.key === def.key)) return c;
  return updateCategory(db, id, { param_schema: [...c.param_schema, def] });
}

/** What a seed entry stores in a category's `extra`. */
export function seedExtra(seed: CategorySeed): Record<string, unknown> {
  return { ...(seed.mpnInName ? { mpn_in_name: true } : {}), ...(seed.variants?.length ? { variants: seed.variants } : {}) };
}

/** Seed the taxonomy; existing codes are left alone (idempotent). Returns number created. */
export function seedTaxonomy(db: DB, seed: CategorySeed[] = TAXONOMY_SEED): number {
  let created = 0;
  const idByCode = new Map<string, string>(all<any>(db, 'SELECT id, code FROM categories').map((r) => [r.code, r.id]));
  for (const row of flattenSeed(seed)) {
    if (idByCode.has(row.seed.code)) continue;
    const parentId = row.parentCode ? idByCode.get(row.parentCode) ?? null : null;
    const c = createCategory(db, {
      name: row.seed.name, code: row.seed.code, parent_id: parentId, param_schema: row.seed.paramSchema ?? [], synonyms: row.seed.synonyms ?? [],
      label_style: row.seed.labelStyle ?? null, pictogram: row.seed.pictogram ?? null, noun: row.seed.noun ?? null, name_template: row.seed.nameTemplate ?? null,
      extra: seedExtra(row.seed),
    });
    idByCode.set(c.code, c.id);
    created++;
  }
  return created;
}
