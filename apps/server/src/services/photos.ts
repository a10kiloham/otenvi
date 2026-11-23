/**
 * Photos: any number per item, one per container. Files live under `<data>/photos/<id>.jpg` (max 1600 px
 * JPEG). An item's main photo is whichever row's path equals `items.image_path`, so list thumbnails and
 * `/api/items/:id/image` keep working; images stored through the older single-image route are adopted
 * into the table on first listing.
 *
 * A third kind, `contents`, is a photo that a container's items were read from ("Items from photo").
 * Every one is kept with the container (any number), so the list can be checked against the photo
 * later and corrected by hand. It is stored larger than the others, because it is kept to be read:
 * the words on a label have to survive zooming in. It is stored before the AI reads it, so a photo
 * whose reading failed is kept as well; `services/photoRead.ts` does the reading, any number of times.
 *
 * Together with the container's own photo these are the container's photos, its history: a photo can
 * also be added only to be kept (no reading), and a container's own photo that is replaced or taken
 * off the top of its page stays among them. Only deleting a photo in the gallery removes it.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { newId } from '@inventory/shared';
import type { ContentsPhoto, Photo, PhotoRead } from '@inventory/shared';
import type { Ctx } from '../context.js';
import { all, one, run } from '../db/index.js';
import { nowIso } from '../lib/time.js';

export type PhotoOwner = 'item' | 'container' | 'contents';
interface Row { id: string; owner_kind: PhotoOwner; owner_id: string; path: string; created_at: string; added?: number; last_read?: string | null }

/** Longest edge kept, in pixels. */
const MAX_EDGE: Record<PhotoOwner, number> = { item: 1600, container: 1600, contents: 2400 };

const abs = (ctx: Ctx, rel: string) => path.join(ctx.config.dataDir, rel);
function clearItemThumbs(ctx: Ctx, itemId: string): void {
  const dir = abs(ctx, 'thumbs');
  try { for (const f of fs.readdirSync(dir)) if (f.startsWith(itemId + '_')) fs.rmSync(path.join(dir, f), { force: true }); } catch { /* ignore */ }
}
function clearPhotoThumbs(ctx: Ctx, photoId: string): void {
  const dir = abs(ctx, 'thumbs');
  try { for (const f of fs.readdirSync(dir)) if (f.startsWith(`ph_${photoId}_`)) fs.rmSync(path.join(dir, f), { force: true }); } catch { /* ignore */ }
}
function itemMainPath(ctx: Ctx, itemId: string): string | null {
  return one<any>(ctx.db, 'SELECT image_path FROM items WHERE id = ?', itemId)?.image_path ?? null;
}
function setItemMain(ctx: Ctx, itemId: string, rel: string | null): void {
  run(ctx.db, 'UPDATE items SET image_path = ?, updated_at = ? WHERE id = ?', rel, nowIso(), itemId);
  clearItemThumbs(ctx, itemId);
}
function toPhoto(r: Row, mainPath: string | null): Photo {
  return { id: r.id, owner_kind: r.owner_kind, owner_id: r.owner_id, url: `/api/photos/${r.id}`, is_main: r.owner_kind === 'container' || (r.owner_kind === 'item' && r.path === mainPath), created_at: r.created_at };
}

export function listPhotos(ctx: Ctx, kind: PhotoOwner, ownerId: string): Photo[] {
  const main = kind === 'item' ? itemMainPath(ctx, ownerId) : null;
  // adopt an image stored through the single-image route (or by a supplier lookup) into the table
  if (main && !one(ctx.db, "SELECT id FROM photos WHERE owner_kind = 'item' AND owner_id = ? AND path = ?", ownerId, main) && fs.existsSync(abs(ctx, main))) {
    run(ctx.db, 'INSERT INTO photos (id, owner_kind, owner_id, path, created_at) VALUES (?, ?, ?, ?, ?)', newId(), 'item', ownerId, main, nowIso());
  }
  const rows = all<Row>(ctx.db, 'SELECT * FROM photos WHERE owner_kind = ? AND owner_id = ? ORDER BY created_at, rowid', kind, ownerId);
  return rows.map((r) => toPhoto(r, main)).sort((a, b) => Number(b.is_main) - Number(a.is_main));
}

/** Store a photo. Items: appended (first one becomes the main photo). Containers: replaces the existing one. Contents photos: appended. */
export async function addPhoto(ctx: Ctx, kind: PhotoOwner, ownerId: string, buf: Buffer, opts: { /** a contents photo added only to be kept: no reading follows */ keptOnly?: boolean } = {}): Promise<Photo> {
  fs.mkdirSync(abs(ctx, 'photos'), { recursive: true });
  const id = newId();
  const rel = path.join('photos', `${id}.jpg`);
  await sharp(buf).rotate().resize({ width: MAX_EDGE[kind], height: MAX_EDGE[kind], fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toFile(abs(ctx, rel));
  if (kind === 'container') retireContainerPhoto(ctx, ownerId); // the one it replaces stays among the container's photos
  const created_at = nowIso();
  // a contents photo is stored first and read afterwards: until a reading is recorded it counts as not read
  const unread = kind === 'contents' ? JSON.stringify({ n: 0, at: created_at, ...(opts.keptOnly ? { kept_only: true } : {}) } satisfies PhotoRead) : null;
  run(ctx.db, 'INSERT INTO photos (id, owner_kind, owner_id, path, created_at, last_read) VALUES (?, ?, ?, ?, ?, ?)', id, kind, ownerId, rel, created_at, unread);
  let main: string | null = null;
  if (kind === 'item') {
    main = itemMainPath(ctx, ownerId);
    if (!main || !fs.existsSync(abs(ctx, main))) { setItemMain(ctx, ownerId, rel); main = rel; }
  } else if (kind === 'container') run(ctx.db, 'UPDATE containers SET updated_at = ? WHERE id = ?', created_at, ownerId);
  return toPhoto({ id, owner_kind: kind, owner_id: ownerId, path: rel, created_at }, main);
}

/**
 * The container's own photo stops being that (it is replaced, or taken off the top of the page) and
 * stays with the container as one of its kept photos. Returns whether there was one.
 */
export function retireContainerPhoto(ctx: Ctx, containerId: string): boolean {
  const rows = all<Row>(ctx.db, "SELECT * FROM photos WHERE owner_kind = 'container' AND owner_id = ?", containerId);
  for (const r of rows) run(ctx.db, "UPDATE photos SET owner_kind = 'contents', last_read = ? WHERE id = ?", r.last_read ?? JSON.stringify({ n: 0, at: r.created_at, kept_only: true } satisfies PhotoRead), r.id);
  if (rows.length) run(ctx.db, 'UPDATE containers SET updated_at = ? WHERE id = ?', nowIso(), containerId);
  return rows.length > 0;
}

function removeRow(ctx: Ctx, r: Row): void {
  run(ctx.db, 'DELETE FROM photos WHERE id = ?', r.id);
  clearPhotoThumbs(ctx, r.id);
  if (!one(ctx.db, 'SELECT id FROM photos WHERE path = ?', r.path)) fs.rmSync(abs(ctx, r.path), { force: true });
}

export function getPhotoRow(ctx: Ctx, id: string): Row | null {
  return one<Row>(ctx.db, 'SELECT * FROM photos WHERE id = ?', id) ?? null;
}

/** Delete a photo; when it was the item's main photo the next one (oldest) takes over. */
export function deletePhoto(ctx: Ctx, id: string): boolean {
  const r = getPhotoRow(ctx, id);
  if (!r) return false;
  const wasMain = r.owner_kind === 'item' && itemMainPath(ctx, r.owner_id) === r.path;
  removeRow(ctx, r);
  if (wasMain) {
    const next = one<Row>(ctx.db, "SELECT * FROM photos WHERE owner_kind = 'item' AND owner_id = ? ORDER BY created_at, rowid LIMIT 1", r.owner_id);
    setItemMain(ctx, r.owner_id, next?.path ?? null);
  }
  if (r.owner_kind === 'container') run(ctx.db, 'UPDATE containers SET updated_at = ? WHERE id = ?', nowIso(), r.owner_id);
  return true;
}

export function setMainPhoto(ctx: Ctx, id: string): boolean {
  const r = getPhotoRow(ctx, id);
  if (!r || r.owner_kind !== 'item') return false;
  setItemMain(ctx, r.owner_id, r.path);
  return true;
}

export function deleteOwnerPhotos(ctx: Ctx, kind: PhotoOwner, ownerId: string): void {
  for (const r of all<Row>(ctx.db, 'SELECT * FROM photos WHERE owner_kind = ? AND owner_id = ?', kind, ownerId)) removeRow(ctx, r);
}

/* ----- photos the contents were read from ----- */

/** Record how many items were created from a contents photo. */
export function setPhotoAdded(ctx: Ctx, id: string, added: number): void {
  run(ctx.db, 'UPDATE photos SET added = ? WHERE id = ?', added, id);
}

function lastRead(r: Row): PhotoRead | null {
  // a container's own photo was never read, unless a reading is recorded on it
  if (!r.last_read) return r.owner_kind === 'container' ? { n: 0, at: r.created_at, kept_only: true } : null;
  try { const j = JSON.parse(r.last_read); return j && typeof j === 'object' ? (j as PhotoRead) : null; } catch { return null; }
}

/** Record what a reading of a contents photo said. A photo kept before readings were recorded counts as read once already. */
export function notePhotoRead(ctx: Ctx, id: string, read: Omit<PhotoRead, 'n' | 'at'>): PhotoRead | null {
  const r = getPhotoRow(ctx, id);
  if (!r) return null;
  const before = lastRead(r);
  const note: PhotoRead = { n: (before ? before.n : 1) + 1, at: nowIso(), ...read };
  run(ctx.db, 'UPDATE photos SET last_read = ? WHERE id = ?', JSON.stringify(note), id);
  return note;
}

/** What a contents photo produced that still exists, wherever it is now, oldest first. */
export function contentsItems(ctx: Ctx, photoId: string): ContentsPhoto['items'] {
  return all<ContentsPhoto['items'][number]>(ctx.db,
    `SELECT i.id, i.name, i.quantity, i.container_id, c.name AS container_name FROM items i LEFT JOIN containers c ON c.id = i.container_id
     WHERE json_extract(i.extra, '$.detected.photo_id') = ? AND i.status != 'archived' ORDER BY i.created_at, i.rowid`, photoId);
}

/**
 * The photos kept with containers, newest first, each with the items it produced that still exist:
 * one container's, or (no container) every one that is kept. That is every photo used for "Items
 * from photo", every photo added only to be kept, and the container's own photo (`is_main`). An item stays listed under its photo
 * after it has been moved somewhere else: the photo is still the place to check what it is.
 */
export function listContentsPhotos(ctx: Ctx, containerId?: string | null): ContentsPhoto[] {
  const rows = all<Row & { container_name: string | null; container_code: string | null; container_kind: string | null }>(ctx.db,
    `SELECT p.*, c.name AS container_name, c.short_code AS container_code, c.kind AS container_kind FROM photos p LEFT JOIN containers c ON c.id = p.owner_id
     WHERE p.owner_kind IN ('contents', 'container') ${containerId ? 'AND p.owner_id = ?' : ''} ORDER BY p.created_at DESC, p.rowid DESC`, ...(containerId ? [containerId] : []));
  return rows.map((r) => {
    const items = contentsItems(ctx, r.id);
    let bytes = 0;
    try { bytes = fs.statSync(abs(ctx, r.path)).size; } catch { /* the file is gone: the row is still listed, so it can be deleted */ }
    return { ...toPhoto(r, null), items, added: Math.max(r.added ?? 0, items.length), container_name: r.container_name ?? null, container_code: r.container_code ?? null, container_kind: r.container_kind ?? null, bytes, last_read: lastRead(r) };
  });
}

/** Delete several of the containers' photos in one step; the items they produced stay. Ids of other photos (an item's) are left alone. */
export function deleteContentsPhotos(ctx: Ctx, ids: string[]): { deleted: string[]; missing: number } {
  const res = { deleted: [] as string[], missing: 0 };
  const tx = ctx.db.transaction(() => {
    for (const id of new Set(ids)) {
      const r = getPhotoRow(ctx, id);
      if (!r || r.owner_kind === 'item') { res.missing++; continue; }
      removeRow(ctx, r);
      if (r.owner_kind === 'container') run(ctx.db, 'UPDATE containers SET updated_at = ? WHERE id = ?', nowIso(), r.owner_id);
      res.deleted.push(id);
    }
  });
  tx();
  return res;
}

/** The stored file of a photo, to read it again. */
export function photoBuffer(ctx: Ctx, id: string): Buffer | null {
  const r = getPhotoRow(ctx, id);
  if (!r) return null;
  try { return fs.readFileSync(abs(ctx, r.path)); } catch { return null; }
}

/**
 * A container is being deleted. Its own photo goes with it. The photos its contents were read from go
 * where the contents go: up to the place the container was in, or away when there is no such place.
 */
export function releaseContainerPhotos(ctx: Ctx, containerId: string, parentId: string | null): void {
  deleteOwnerPhotos(ctx, 'container', containerId);
  if (parentId && one(ctx.db, 'SELECT id FROM containers WHERE id = ?', parentId)) run(ctx.db, "UPDATE photos SET owner_id = ? WHERE owner_kind = 'contents' AND owner_id = ?", parentId, containerId);
  else deleteOwnerPhotos(ctx, 'contents', containerId);
}

export function containerPhoto(ctx: Ctx, containerId: string): Photo | null {
  const r = one<Row>(ctx.db, "SELECT * FROM photos WHERE owner_kind = 'container' AND owner_id = ? ORDER BY created_at DESC LIMIT 1", containerId);
  return r ? toPhoto(r, null) : null;
}

/** Absolute path of the photo file, or of a cached thumbnail when `width` is given. */
export async function photoFile(ctx: Ctx, id: string, width?: number): Promise<string | null> {
  const r = getPhotoRow(ctx, id);
  if (!r) return null;
  const file = abs(ctx, r.path);
  if (!fs.existsSync(file)) return null;
  if (!width) return file;
  const w = Math.min(Math.max(32, Math.round(width / 16) * 16), 1600);
  const thumb = path.join(abs(ctx, 'thumbs'), `ph_${id}_${w}.jpg`);
  if (!fs.existsSync(thumb)) await sharp(file).resize({ width: w, height: w, fit: 'inside' }).jpeg({ quality: 80 }).toFile(thumb);
  return thumb;
}

/** JPEG buffers of an owner's photos for an AI call (main first, at most `limit`, downscaled). */
export async function photoBuffers(ctx: Ctx, kind: PhotoOwner, ownerId: string, limit = 6, maxEdge = 1280): Promise<Buffer[]> {
  const out: Buffer[] = [];
  for (const ph of listPhotos(ctx, kind, ownerId).slice(0, limit)) {
    const r = getPhotoRow(ctx, ph.id);
    if (!r || !fs.existsSync(abs(ctx, r.path))) continue;
    out.push(await sharp(abs(ctx, r.path)).resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer());
  }
  return out;
}
