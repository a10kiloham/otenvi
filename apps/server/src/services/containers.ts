import { newId } from '@inventory/shared';
import type { Container, ContainerCrumb, ContainerKind } from '@inventory/shared';
import { all, one, run } from '../db/index.js';
import type { DB } from '../db/index.js';
import { nowIso } from '../lib/time.js';
import { j, parseJson } from '../lib/json.js';
import { badRequest, notFound } from '../lib/errors.js';
import { issueContainerCode } from './codes.js';
import { logEvent } from './events.js';

export function rowToContainer(r: any): Container {
  return { ...r, path_ids: parseJson(r.path_ids, []), tags: parseJson(r.tags, []), extra: parseJson(r.extra, {}) };
}

export function getContainer(db: DB, id: string): Container | null {
  const r = one(db, 'SELECT * FROM containers WHERE id = ?', id);
  return r ? rowToContainer(r) : null;
}
export function getContainerByCode(db: DB, code: string): Container | null {
  const r = one(db, 'SELECT * FROM containers WHERE short_code = ?', code);
  if (r) return rowToContainer(r);
  // codes issued before the structured scheme stay valid (printed labels): short_codes keeps them as aliases
  const alias = one<{ target_id: string }>(db, "SELECT target_id FROM short_codes WHERE code = ? AND kind = 'container'", code);
  return alias ? getContainer(db, alias.target_id) : null;
}

/**
 * Zone for a container's structured code: the nearest ancestor's zone code; a root container uses
 * its own. Null when nothing in the chain has one (the code then starts with `X-`).
 */
export function zoneForCode(db: DB, parentId: string | null | undefined, ownZone?: string | null): string | null {
  let pid = parentId ?? null;
  const seen = new Set<string>();
  while (pid && !seen.has(pid)) {
    seen.add(pid);
    const r = one<{ parent_id: string | null; zone_code: string | null }>(db, 'SELECT parent_id, zone_code FROM containers WHERE id = ?', pid);
    if (!r) break;
    if (r.zone_code) return r.zone_code;
    pid = r.parent_id;
  }
  return parentId ? null : (ownZone ?? null);
}

export function listContainers(db: DB, opts: { parent_id?: string | null; withCounts?: boolean } = {}): Container[] {
  const rows = (opts.parent_id === undefined ? all(db, 'SELECT * FROM containers ORDER BY depth, sort_order, name') : all(db, 'SELECT * FROM containers WHERE parent_id IS ? ORDER BY sort_order, name', opts.parent_id)).map(rowToContainer);
  if (opts.withCounts !== false) attachCounts(db, rows);
  return rows;
}

function attachCounts(db: DB, rows: Container[]): void {
  const items = new Map<string, number>(all<any>(db, "SELECT container_id, COUNT(*) c FROM items WHERE status != 'archived' GROUP BY container_id").map((r) => [r.container_id, r.c]));
  const children = new Map<string, number>(all<any>(db, 'SELECT parent_id, COUNT(*) c FROM containers GROUP BY parent_id').map((r) => [r.parent_id, r.c]));
  for (const c of rows) { c.item_count = items.get(c.id) ?? 0; c.child_count = children.get(c.id) ?? 0; }
}

export interface ContainerTreeNode extends Container { children: ContainerTreeNode[]; subtree_item_count: number }

export function containerTree(db: DB): ContainerTreeNode[] {
  const rows = listContainers(db);
  const nodes = new Map<string, ContainerTreeNode>(rows.map((r) => [r.id, { ...r, children: [], subtree_item_count: r.item_count ?? 0 }]));
  const roots: ContainerTreeNode[] = [];
  for (const n of nodes.values()) {
    if (n.parent_id && nodes.has(n.parent_id)) nodes.get(n.parent_id)!.children.push(n);
    else roots.push(n);
  }
  const sum = (n: ContainerTreeNode): number => { n.subtree_item_count = (n.item_count ?? 0) + n.children.reduce((a, c) => a + sum(c), 0); return n.subtree_item_count; };
  roots.forEach(sum);
  return roots;
}

export function containerCrumbs(db: DB, id: string | null): ContainerCrumb[] {
  if (!id) return [];
  const c = getContainer(db, id);
  if (!c) return [];
  const ids = [...c.path_ids, c.id];
  const rows = all<any>(db, `SELECT id, short_code, name, kind FROM containers WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((i) => byId.get(i)).filter(Boolean) as ContainerCrumb[];
}

export function containerSubtreeIds(db: DB, id: string): string[] {
  const out = [id];
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const r of all<any>(db, 'SELECT id FROM containers WHERE parent_id = ?', cur)) { out.push(r.id); stack.push(r.id); }
  }
  return out;
}

function rematerialise(db: DB, id: string, reindexItems: (containerIds: Array<string | null>) => void): void {
  const c = getContainer(db, id)!;
  const parent = c.parent_id ? getContainer(db, c.parent_id) : null;
  const path = parent ? `${parent.path} / ${c.name}` : c.name;
  const pathIds = parent ? [...parent.path_ids, parent.id] : [];
  run(db, 'UPDATE containers SET path = ?, path_ids = ?, depth = ? WHERE id = ?', path, j(pathIds), pathIds.length, id);
  reindexContainerFts(db, id);
  reindexItems([id]);
  for (const ch of all<any>(db, 'SELECT id FROM containers WHERE parent_id = ?', id)) rematerialise(db, ch.id, reindexItems);
}

export function reindexContainerFts(db: DB, id: string): void {
  const c = getContainer(db, id);
  run(db, 'DELETE FROM containers_fts WHERE container_id = ?', id);
  if (!c) return;
  run(db, 'INSERT INTO containers_fts (container_id, name, kind, description, content_hint, path, short_code, zone_code) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    c.id, c.name, c.kind, c.description ?? '', c.content_hint ?? '', c.path, c.short_code, c.zone_code ?? '');
}

export interface ContainerInput {
  name: string; kind?: string; parent_id?: string | null; description?: string | null; content_hint?: string | null; label_size_id?: string | null;
  zone_code?: string | null; sort_order?: number; tags?: string[]; extra?: Record<string, unknown>;
}

/** `reindexItems` is injected to avoid a circular import with items.ts */
export function createContainer(db: DB, input: ContainerInput, reindexItems: (ids: Array<string | null>) => void): Container {
  if (!input.name?.trim()) throw badRequest('name is required');
  const id = newId();
  const now = nowIso();
  if (input.parent_id && !getContainer(db, input.parent_id)) throw badRequest('parent not found');
  const code = issueContainerCode(db, id, zoneForCode(db, input.parent_id ?? null, input.zone_code), input.kind ?? 'box');
  const sort = input.sort_order ?? ((one<any>(db, 'SELECT MAX(sort_order) m FROM containers WHERE parent_id IS ?', input.parent_id ?? null)?.m ?? 0) + 10);
  run(db, `INSERT INTO containers (id, short_code, name, kind, parent_id, sort_order, description, content_hint, label_size_id, zone_code, tags, extra, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, code, input.name.trim(), input.kind ?? 'box', input.parent_id ?? null, sort, input.description ?? null, input.content_hint ?? null, input.label_size_id ?? null, input.zone_code?.toUpperCase() || null, j(input.tags ?? []), j(input.extra ?? {}), now, now);
  rematerialise(db, id, reindexItems);
  logEvent(db, 'container.created', 'container', id, { name: input.name, parent_id: input.parent_id ?? null });
  return getContainer(db, id)!;
}

export function updateContainer(db: DB, id: string, patch: Partial<ContainerInput>, reindexItems: (ids: Array<string | null>) => void): Container {
  const c = getContainer(db, id);
  if (!c) throw notFound('Container not found');
  const parentChanged = patch.parent_id !== undefined && patch.parent_id !== c.parent_id;
  if (parentChanged) return moveContainer(db, id, patch.parent_id ?? null, reindexItems, patch);
  run(db, `UPDATE containers SET name = ?, kind = ?, sort_order = ?, description = ?, content_hint = ?, label_size_id = ?, zone_code = ?, tags = ?, extra = ?, updated_at = ? WHERE id = ?`,
    patch.name?.trim() || c.name, patch.kind ?? c.kind, patch.sort_order ?? c.sort_order, patch.description === undefined ? c.description : patch.description, patch.content_hint === undefined ? c.content_hint : patch.content_hint,
    patch.label_size_id === undefined ? c.label_size_id : patch.label_size_id, patch.zone_code === undefined ? c.zone_code : (patch.zone_code?.toUpperCase() || null), j(patch.tags ?? c.tags), j({ ...c.extra, ...(patch.extra ?? {}) }), nowIso(), id);
  if (patch.name && patch.name.trim() !== c.name) rematerialise(db, id, reindexItems);
  else reindexContainerFts(db, id);
  logEvent(db, 'container.updated', 'container', id, { fields: Object.keys(patch) });
  return getContainer(db, id)!;
}

export function moveContainer(db: DB, id: string, newParentId: string | null, reindexItems: (ids: Array<string | null>) => void, extraPatch: Partial<ContainerInput> = {}): Container {
  const c = getContainer(db, id);
  if (!c) throw notFound('Container not found');
  if (newParentId) {
    if (newParentId === id || containerSubtreeIds(db, id).includes(newParentId)) throw badRequest('Cannot move a container into itself');
    if (!getContainer(db, newParentId)) throw badRequest('Destination not found');
  }
  const tx = db.transaction(() => {
    run(db, 'UPDATE containers SET parent_id = ?, name = ?, kind = ?, updated_at = ? WHERE id = ?', newParentId, (extraPatch.name?.trim() || c.name) as string, (extraPatch.kind ?? c.kind) as string, nowIso(), id);
    rematerialise(db, id, reindexItems);
    logEvent(db, 'container.moved', 'container', id, { from: c.parent_id, to: newParentId, name: c.name });
  });
  tx();
  return getContainer(db, id)!;
}

export function deleteContainer(db: DB, id: string, opts: { moveContentsTo?: string | null; force?: boolean }, reindexItems: (ids: Array<string | null>) => void): void {
  const c = getContainer(db, id);
  if (!c) throw notFound('Container not found');
  const target = opts.moveContentsTo === undefined ? c.parent_id : opts.moveContentsTo;
  const tx = db.transaction(() => {
    const kids = all<any>(db, 'SELECT id FROM containers WHERE parent_id = ?', id);
    const items = all<any>(db, 'SELECT id FROM items WHERE container_id = ?', id);
    if ((kids.length || items.length) && !opts.force && target === undefined) throw badRequest('Container is not empty');
    for (const k of kids) moveContainer(db, k.id, target ?? null, reindexItems);
    run(db, 'UPDATE items SET container_id = ?, updated_at = ? WHERE container_id = ?', target ?? null, nowIso(), id);
    if (items.length) reindexItems([target ?? null]);
    run(db, 'DELETE FROM containers_fts WHERE container_id = ?', id);
    run(db, 'DELETE FROM containers WHERE id = ?', id);
    logEvent(db, 'container.deleted', 'container', id, { name: c.name, path: c.path });
  });
  tx();
}

/** An item's name as the user typed it: without the " · Category" tag the app appends when a category is tapped. */
export function plainItemName(name: string, categoryName?: string | null): string {
  const n = (name ?? '').trim();
  const i = n.lastIndexOf(' · ');
  if (i > 0 && (!categoryName || n.slice(i + 3).trim().toLowerCase() === categoryName.toLowerCase())) return n.slice(0, i).trim();
  return n;
}

/** Derived contents summary: direct child containers + what is inside (named items, category groups for auto-named ones). */
export function containerSummary(db: DB, id: string): { children: Array<{ id: string; short_code: string; name: string; kind: string; content_hint: string | null; item_count: number }>; groups: Array<{ category_id: string | null; label: string; count: number; qty: number; packages: string[] }>; item_count: number; subtree_item_count: number } {
  const children = all<any>(db, `SELECT c.id, c.short_code, c.name, c.kind, c.content_hint, (SELECT COUNT(*) FROM items i WHERE i.container_id = c.id AND i.status != 'archived') item_count FROM containers c WHERE c.parent_id = ? ORDER BY c.sort_order, c.name`, id);
  // Items the user named keep their own words (one entry each, same names merged); auto-named items
  // (composed from category + parameters) are counted under their category. Nothing is ever "uncategorised".
  const rows = all<any>(db, `SELECT i.category_id, cat.name cat_name, i.package, i.name, i.name_auto, i.quantity q FROM items i LEFT JOIN categories cat ON cat.id = i.category_id WHERE i.container_id = ? AND i.status != 'archived' ORDER BY i.created_at DESC`, id);
  const groupMap = new Map<string, { category_id: string | null; label: string; count: number; qty: number; packages: string[] }>();
  for (const r of rows) {
    const byCategory = !!r.name_auto && !!r.category_id;
    const label = byCategory ? (r.cat_name as string) : plainItemName(r.name, r.cat_name);
    const key = byCategory ? `c:${r.category_id}` : `n:${label.toLowerCase()}`;
    const g = groupMap.get(key) ?? { category_id: r.category_id as string | null, label, count: 0, qty: 0, packages: [] as string[] };
    g.count += 1; g.qty += r.q ?? 0;
    if (byCategory && r.package && !g.packages.includes(r.package)) g.packages.push(r.package);
    groupMap.set(key, g);
  }
  const groups = [...groupMap.values()].sort((a, b) => b.count - a.count); // stable: newest first within a count
  const ids = containerSubtreeIds(db, id);
  const subtree = one<any>(db, `SELECT COUNT(*) c FROM items WHERE status != 'archived' AND container_id IN (${ids.map(() => '?').join(',')})`, ...ids)?.c ?? 0;
  const own = one<any>(db, "SELECT COUNT(*) c FROM items WHERE status != 'archived' AND container_id = ?", id)?.c ?? 0;
  return { children, groups, item_count: own, subtree_item_count: subtree };
}

/* ---------- kinds ---------- */
/** Kinds that are places, not containers: created without a label. */
export const PLACE_KINDS = ['building', 'room', 'workspace', 'vehicle'];
/** Places (building, room, workspace…) have no label; unknown kinds do. */
export function kindHasLabel(db: DB, kind: string): boolean {
  const r = one<{ has_label: number }>(db, 'SELECT has_label FROM container_kinds WHERE id = ? OR name = ?', kind, kind);
  return r ? !!r.has_label : !PLACE_KINDS.includes(kind);
}
export function listKinds(db: DB): ContainerKind[] {
  return all(db, 'SELECT * FROM container_kinds ORDER BY sort_order, name');
}
export function upsertKind(db: DB, k: Partial<ContainerKind> & { name: string }): ContainerKind {
  const id = k.id ?? k.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  run(db, `INSERT INTO container_kinds (id, name, default_label_size_id, icon, sort_order, has_label) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, default_label_size_id = excluded.default_label_size_id, icon = excluded.icon, sort_order = excluded.sort_order, has_label = excluded.has_label`,
    id, k.name, k.default_label_size_id ?? null, k.icon ?? null, k.sort_order ?? 100, k.has_label === undefined ? (kindHasLabel(db, id) ? 1 : 0) : (k.has_label ? 1 : 0));
  return one(db, 'SELECT * FROM container_kinds WHERE id = ?', id)!;
}
export function deleteKind(db: DB, id: string): void {
  run(db, 'DELETE FROM container_kinds WHERE id = ?', id);
}
