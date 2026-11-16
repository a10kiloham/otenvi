import { LEGACY_CATEGORIES, composeName, newId, normaliseParams, primaryValue, displayParam } from '@inventory/shared';
import type { Item, ItemSupplier, ParamDef } from '@inventory/shared';
import { all, one, run } from '../db/index.js';
import type { DB } from '../db/index.js';
import { nowIso } from '../lib/time.js';
import { j, parseJson } from '../lib/json.js';
import { badRequest, notFound } from '../lib/errors.js';
import { issueShortCode } from './codes.js';
import { logEvent } from './events.js';
import { effectiveCategoryMeta, effectiveSchema, getCategory, getCategoryByCode, itemSchema, itemVariant } from './categories.js';
import { containerCrumbs, getContainer } from './containers.js';
import { recordParamUsage } from './fields.js';

export function rowToItem(r: any): Item {
  return { ...r, tags: parseJson(r.tags, []), params: parseJson(r.params, {}), extra: parseJson(r.extra, {}) };
}

export function getItem(db: DB, id: string): Item | null {
  const r = one(db, 'SELECT * FROM items WHERE id = ?', id);
  return r ? rowToItem(r) : null;
}
export function getItemByCode(db: DB, code: string): Item | null {
  const r = one(db, 'SELECT * FROM items WHERE short_code = ?', code);
  return r ? rowToItem(r) : null;
}

/** Add derived fields: category path/code, container path & crumbs, image url, suppliers. */
export function hydrateItem(db: DB, item: Item, opts: { suppliers?: boolean } = {}): Item {
  const cat = item.category_id ? getCategory(db, item.category_id) : null;
  const cont = item.container_id ? getContainer(db, item.container_id) : null;
  item.category_path = cat?.path ?? null;
  item.category_code = cat?.code ?? null;
  item.container_path = cont?.path ?? null;
  item.container_crumbs = containerCrumbs(db, item.container_id);
  item.image_url = item.image_path ? `/api/items/${item.id}/image?v=${encodeURIComponent(item.updated_at)}` : null;
  if (opts.suppliers !== false) item.suppliers = itemSuppliers(db, item.id);
  return item;
}

export function itemSuppliers(db: DB, itemId: string): ItemSupplier[] {
  return all<any>(db, 'SELECT * FROM item_suppliers WHERE item_id = ? ORDER BY supplier', itemId).map((r) => ({ ...r, raw: parseJson(r.raw, null) }));
}

export interface ItemInput {
  name?: string | null;
  name_auto?: boolean;
  category_id?: string | null;
  category_code?: string | null;
  description?: string | null;
  manufacturer?: string | null;
  mpn?: string | null;
  package?: string | null;
  quantity?: number;
  quantity_unit?: string;
  pack_quantity?: number | null;
  min_quantity?: number | null;
  container_id?: string | null;
  datasheet_url?: string | null;
  notes?: string | null;
  tags?: string[];
  params?: Record<string, unknown>;
  primary_value?: string | null;
  status?: string;
  source?: string;
  extra?: Record<string, unknown>;
  suppliers?: Array<Partial<ItemSupplier> & { supplier: string }>;
}

function cleanParams(p: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p ?? {})) {
    const key = k.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    if (!key) continue;
    if (v === null || v === undefined || v === '') continue;
    out[key] = typeof v === 'string' ? v.trim() : typeof v === 'number' ? Number(v.toPrecision(10)) : v;
  }
  return out;
}

function resolveCategoryId(db: DB, input: ItemInput, current: string | null): string | null {
  if (input.category_id !== undefined) return input.category_id;
  if (input.category_code) return getCategoryByCode(db, input.category_code)?.id ?? current;
  return current;
}

/**
 * A retired category code still says what the item is: "SHC" was socket head cap screws, so an item
 * sent with that code lands in "Screws & bolts" with head: socket cap unless it says otherwise.
 */
function withLegacyParams(db: DB, input: ItemInput, params: Record<string, unknown>): Record<string, unknown> {
  const code = input.category_id === undefined ? input.category_code?.toUpperCase() : undefined;
  const legacy = code ? LEGACY_CATEGORIES[code] : undefined;
  if (!legacy?.set || legacy.to === code || one(db, 'SELECT id FROM categories WHERE code = ? COLLATE NOCASE', code)) return params;
  const out = { ...params };
  for (const [k, v] of Object.entries(legacy.set)) if (out[k] === undefined) out[k] = v;
  return out;
}

/** The name this item would be given if it were composed now (what `name_auto` items carry). */
export function composedName(db: DB, it: Pick<Item, 'category_id' | 'params' | 'manufacturer' | 'mpn' | 'package'>): string {
  return deriveNames(db, it.category_id, it.params ?? {}, { manufacturer: it.manufacturer, mpn: it.mpn, package: it.package }).name;
}

function deriveNames(db: DB, categoryId: string | null, params: Record<string, unknown>, fields: { manufacturer?: string | null; mpn?: string | null; package?: string | null }): { name: string; primary: string | null; schema: ParamDef[] } {
  const schema = itemSchema(db, categoryId, params);
  const meta = effectiveCategoryMeta(db, categoryId, params);
  const ctx = { noun: meta.noun, categoryName: meta.leaf?.name ?? null, nameTemplate: meta.name_template, schema, params, manufacturer: fields.manufacturer, mpn: fields.mpn, package: fields.package, includeMpn: meta.mpn_in_name };
  return { name: composeName(ctx), primary: primaryValue(ctx), schema };
}

export function createItem(db: DB, input: ItemInput): Item {
  const id = newId();
  const now = nowIso();
  const params = withLegacyParams(db, input, cleanParams(input.params));
  const categoryId = resolveCategoryId(db, input, null);
  if (input.container_id && !getContainer(db, input.container_id)) throw badRequest('container not found');
  const pkg = input.package?.trim() || (typeof params.package === 'string' ? params.package : null) || null;
  if (pkg && !params.package) params.package = pkg;
  const derived = deriveNames(db, categoryId, params, { manufacturer: input.manufacturer, mpn: input.mpn, package: pkg });
  const nameAuto = input.name_auto ?? !input.name?.trim();
  const name = nameAuto ? derived.name : input.name!.trim();
  if (!name) throw badRequest('name is required');
  const code = issueShortCode(db, 'item', id);
  const qty = input.quantity ?? 0;
  const status = input.status ?? (qty <= 0 ? 'depleted' : 'active');
  run(db, `INSERT INTO items (id, short_code, name, name_auto, category_id, description, manufacturer, mpn, package, quantity, quantity_unit, pack_quantity, min_quantity, container_id, datasheet_url, notes, tags, params, primary_value, status, source, extra, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, code, name, nameAuto ? 1 : 0, categoryId, input.description ?? null, input.manufacturer?.trim() || null, input.mpn?.trim() || null, pkg, qty, input.quantity_unit ?? 'pcs', input.pack_quantity ?? null, input.min_quantity ?? null,
    input.container_id ?? null, input.datasheet_url ?? null, input.notes ?? null, j(input.tags ?? []), j(params), input.primary_value ?? derived.primary, status, input.source ?? 'manual', j(input.extra ?? {}), now, now);
  writeParams(db, id, params, derived.schema);
  recordParamUsage(db, categoryId, params, derived.schema);
  if (input.suppliers) for (const s of input.suppliers) upsertItemSupplier(db, id, s);
  reindexItemFts(db, id);
  logEvent(db, 'item.created', 'item', id, { name, quantity: qty, container_id: input.container_id ?? null, source: input.source ?? 'manual' });
  return getItem(db, id)!;
}

export function updateItem(db: DB, id: string, patch: ItemInput): Item {
  const it = getItem(db, id);
  if (!it) throw notFound('Item not found');
  const params = patch.params !== undefined ? cleanParams(patch.params) : it.params;
  const categoryId = resolveCategoryId(db, patch, it.category_id);
  if (patch.container_id && !getContainer(db, patch.container_id)) throw badRequest('container not found');
  const manufacturer = patch.manufacturer === undefined ? it.manufacturer : (patch.manufacturer?.trim() || null);
  const mpn = patch.mpn === undefined ? it.mpn : (patch.mpn?.trim() || null);
  let pkg = patch.package === undefined ? it.package : (patch.package?.trim() || null);
  if (patch.params && typeof params.package === 'string' && patch.package === undefined) pkg = params.package;
  if (pkg && params.package !== pkg) params.package = pkg;
  const derived = deriveNames(db, categoryId, params, { manufacturer, mpn, package: pkg });
  let nameAuto = patch.name_auto ?? (patch.name !== undefined ? !patch.name?.trim() : !!it.name_auto);
  let name = it.name;
  if (patch.name !== undefined && patch.name?.trim()) { name = patch.name.trim(); nameAuto = patch.name_auto ?? name === derived.name; }
  if (nameAuto) name = derived.name;
  const qty = patch.quantity ?? it.quantity;
  let status = patch.status ?? it.status;
  if (patch.quantity !== undefined && patch.status === undefined) status = qty <= 0 ? 'depleted' : it.status === 'depleted' ? 'active' : it.status;
  const containerChanged = patch.container_id !== undefined && patch.container_id !== it.container_id;
  run(db, `UPDATE items SET name = ?, name_auto = ?, category_id = ?, description = ?, manufacturer = ?, mpn = ?, package = ?, quantity = ?, quantity_unit = ?, pack_quantity = ?, min_quantity = ?, container_id = ?, datasheet_url = ?, notes = ?, tags = ?, params = ?, primary_value = ?, status = ?, source = ?, extra = ?, updated_at = ? WHERE id = ?`,
    name, nameAuto ? 1 : 0, categoryId, patch.description === undefined ? it.description : patch.description, manufacturer, mpn, pkg, qty, patch.quantity_unit ?? it.quantity_unit, patch.pack_quantity === undefined ? it.pack_quantity : patch.pack_quantity, patch.min_quantity === undefined ? it.min_quantity : patch.min_quantity,
    patch.container_id === undefined ? it.container_id : patch.container_id, patch.datasheet_url === undefined ? it.datasheet_url : patch.datasheet_url, patch.notes === undefined ? it.notes : patch.notes, j(patch.tags ?? it.tags), j(params),
    patch.primary_value === undefined ? (patch.params !== undefined || categoryId !== it.category_id ? derived.primary : it.primary_value) : patch.primary_value, status, patch.source ?? it.source, j({ ...it.extra, ...(patch.extra ?? {}) }), nowIso(), id);
  writeParams(db, id, params, derived.schema);
  if (patch.params !== undefined) recordParamUsage(db, categoryId, params, derived.schema);
  if (patch.suppliers) for (const s of patch.suppliers) upsertItemSupplier(db, id, s);
  reindexItemFts(db, id);
  if (containerChanged) logEvent(db, 'item.moved', 'item', id, { from: it.container_id, to: patch.container_id ?? null, name });
  if (patch.quantity !== undefined && patch.quantity !== it.quantity) logEvent(db, 'item.qty', 'item', id, { from: it.quantity, to: qty, name });
  logEvent(db, 'item.updated', 'item', id, { fields: Object.keys(patch) });
  return getItem(db, id)!;
}

export function deleteItem(db: DB, id: string): void {
  const it = getItem(db, id);
  if (!it) throw notFound('Item not found');
  run(db, 'DELETE FROM items_fts WHERE item_id = ?', id);
  run(db, 'DELETE FROM items WHERE id = ?', id);
  logEvent(db, 'item.deleted', 'item', id, { name: it.name, short_code: it.short_code, snapshot: it });
}

export function moveItem(db: DB, id: string, containerId: string | null): Item {
  return updateItem(db, id, { container_id: containerId });
}

export function adjustQuantity(db: DB, id: string, op: { delta?: number; set?: number }): Item {
  const it = getItem(db, id);
  if (!it) throw notFound('Item not found');
  let q = it.quantity;
  if (op.set !== undefined) q = op.set;
  else if (op.delta !== undefined) q = it.quantity + op.delta;
  if (q < 0) q = 0;
  return updateItem(db, id, { quantity: q });
}

export function upsertItemSupplier(db: DB, itemId: string, s: Partial<ItemSupplier> & { supplier: string }): void {
  const id = s.id ?? newId();
  run(db, `INSERT INTO item_suppliers (id, item_id, supplier, supplier_part_number, url, unit_price, currency, price_qty, stock_hint, last_seen_at, raw) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(item_id, supplier, supplier_part_number) DO UPDATE SET url = excluded.url, unit_price = excluded.unit_price, currency = excluded.currency, price_qty = excluded.price_qty, stock_hint = excluded.stock_hint, last_seen_at = excluded.last_seen_at, raw = excluded.raw`,
    id, itemId, s.supplier, s.supplier_part_number ?? null, s.url ?? null, s.unit_price ?? null, s.currency ?? null, s.price_qty ?? null, s.stock_hint ?? null, s.last_seen_at ?? nowIso(), s.raw ? j(s.raw) : null);
}

export function deleteItemSupplier(db: DB, itemId: string, supplierRowId: string): void {
  run(db, 'DELETE FROM item_suppliers WHERE id = ? AND item_id = ?', supplierRowId, itemId);
}

export function writeParams(db: DB, itemId: string, params: Record<string, unknown>, schema: ParamDef[]): void {
  run(db, 'DELETE FROM item_params WHERE item_id = ?', itemId);
  const ins = db.prepare('INSERT INTO item_params (item_id, key, text_value, numeric_value, unit) VALUES (?, ?, ?, ?, ?)');
  for (const r of normaliseParams(params, schema)) ins.run(itemId, r.key, r.text_value, r.numeric_value, r.unit);
}

export function paramsText(db: DB, item: Item): string {
  const schema = effectiveSchema(db, item.category_id);
  const defs = new Map(schema.map((d) => [d.key, d]));
  const parts: string[] = [];
  for (const [k, v] of Object.entries(item.params)) {
    const shown = displayParam(k, v, defs.get(k));
    if (shown) parts.push(`${k.replace(/_/g, ' ')} ${shown}`);
    if (typeof v === 'string' && v !== shown) parts.push(v);
  }
  return parts.join(' · ');
}

export function reindexItemFts(db: DB, id: string): void {
  const it = getItem(db, id);
  run(db, 'DELETE FROM items_fts WHERE item_id = ?', id);
  if (!it) return;
  const cat = it.category_id ? getCategory(db, it.category_id) : null;
  const cont = it.container_id ? getContainer(db, it.container_id) : null;
  // the kind of thing inside a broad category is searchable too ("socket head cap screw" in "Screws & bolts")
  const variant = cat ? itemVariant(db, cat.id, it.params) : null;
  const catText = [cat?.path, variant?.label, variant?.noun].filter(Boolean).join(' ');
  const pns = all<any>(db, 'SELECT supplier_part_number FROM item_suppliers WHERE item_id = ?', id).map((r) => r.supplier_part_number).filter(Boolean).join(' ');
  run(db, 'INSERT INTO items_fts (item_id, name, description, mpn, manufacturer, package, category_path, params_text, supplier_pns, tags, notes, container_path, short_code) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, it.name, it.description ?? '', it.mpn ?? '', it.manufacturer ?? '', it.package ?? '', catText, paramsText(db, it), pns, it.tags.join(' '), it.notes ?? '', cont?.path ?? '', it.short_code);
}

export function reindexItemsInContainers(db: DB, containerIds: Array<string | null>): void {
  if (!containerIds.length) return;
  const ids = containerIds.filter((x): x is string => !!x);
  if (ids.length) for (const r of all<any>(db, `SELECT id FROM items WHERE container_id IN (${ids.map(() => '?').join(',')})`, ...ids)) reindexItemFts(db, r.id);
  if (containerIds.includes(null)) for (const r of all<any>(db, 'SELECT id FROM items WHERE container_id IS NULL')) reindexItemFts(db, r.id);
}

export function reindexAll(db: DB): void {
  run(db, 'DELETE FROM items_fts');
  for (const r of all<any>(db, 'SELECT id FROM items')) reindexItemFts(db, r.id);
}

export interface ItemListFilter {
  category_id?: string; container_id?: string; subtree?: boolean; status?: string; unprinted?: boolean; q?: string; limit?: number; offset?: number; sort?: string; created_after?: string; low_stock?: boolean;
}

export function listItems(db: DB, f: ItemListFilter, categorySubtree?: string[], containerSubtree?: string[]): { items: Item[]; total: number } {
  const where: string[] = [];
  const params: unknown[] = [];
  if (f.status) { where.push('i.status = ?'); params.push(f.status); } else { where.push("i.status != 'archived'"); }
  if (categorySubtree?.length) { where.push(`i.category_id IN (${categorySubtree.map(() => '?').join(',')})`); params.push(...categorySubtree); }
  else if (f.category_id) { where.push('i.category_id = ?'); params.push(f.category_id); }
  if (containerSubtree?.length) { where.push(`i.container_id IN (${containerSubtree.map(() => '?').join(',')})`); params.push(...containerSubtree); }
  else if (f.container_id === 'none') where.push('i.container_id IS NULL');
  else if (f.container_id) { where.push('i.container_id = ?'); params.push(f.container_id); }
  if (f.unprinted) where.push('i.label_printed_at IS NULL');
  if (f.created_after) { where.push('i.created_at >= ?'); params.push(f.created_after); }
  if (f.low_stock) where.push('i.min_quantity IS NOT NULL AND i.quantity <= i.min_quantity');
  if (f.q) { where.push('(i.name LIKE ? OR i.mpn LIKE ? OR i.short_code = ?)'); params.push(`%${f.q}%`, `%${f.q}%`, f.q.toUpperCase()); }
  const sort = { name: 'i.name', updated: 'i.updated_at DESC', created: 'i.created_at DESC', qty: 'i.quantity', category: 'cat.path, i.name' }[f.sort ?? 'updated'] ?? 'i.updated_at DESC';
  const sql = `FROM items i LEFT JOIN categories cat ON cat.id = i.category_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`;
  const total = one<any>(db, `SELECT COUNT(*) c ${sql}`, ...params)?.c ?? 0;
  const rows = all(db, `SELECT i.* ${sql} ORDER BY ${sort} LIMIT ? OFFSET ?`, ...params, f.limit ?? 100, f.offset ?? 0).map(rowToItem);
  return { items: rows.map((r) => hydrateItem(db, r, { suppliers: false })), total };
}
