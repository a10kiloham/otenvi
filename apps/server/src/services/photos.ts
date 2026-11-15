/**
 * Photos: any number per item, one per container. Files live under `<data>/photos/<id>.jpg` (max 1600 px
 * JPEG). An item's main photo is whichever row's path equals `items.image_path`, so list thumbnails and
 * `/api/items/:id/image` keep working; images stored through the older single-image route are adopted
 * into the table on first listing.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { newId } from '@inventory/shared';
import type { Photo } from '@inventory/shared';
import type { Ctx } from '../context.js';
import { all, one, run } from '../db/index.js';
import { nowIso } from '../lib/time.js';

export type PhotoOwner = 'item' | 'container';
interface Row { id: string; owner_kind: PhotoOwner; owner_id: string; path: string; created_at: string }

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
  return { id: r.id, owner_kind: r.owner_kind, owner_id: r.owner_id, url: `/api/photos/${r.id}`, is_main: r.owner_kind === 'container' || r.path === mainPath, created_at: r.created_at };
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

/** Store a photo. Items: appended (first one becomes the main photo). Containers: replaces the existing one. */
export async function addPhoto(ctx: Ctx, kind: PhotoOwner, ownerId: string, buf: Buffer): Promise<Photo> {
  fs.mkdirSync(abs(ctx, 'photos'), { recursive: true });
  const id = newId();
  const rel = path.join('photos', `${id}.jpg`);
  await sharp(buf).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toFile(abs(ctx, rel));
  if (kind === 'container') for (const old of all<Row>(ctx.db, "SELECT * FROM photos WHERE owner_kind = 'container' AND owner_id = ?", ownerId)) removeRow(ctx, old);
  const created_at = nowIso();
  run(ctx.db, 'INSERT INTO photos (id, owner_kind, owner_id, path, created_at) VALUES (?, ?, ?, ?, ?)', id, kind, ownerId, rel, created_at);
  let main: string | null = null;
  if (kind === 'item') {
    main = itemMainPath(ctx, ownerId);
    if (!main || !fs.existsSync(abs(ctx, main))) { setItemMain(ctx, ownerId, rel); main = rel; }
  } else run(ctx.db, 'UPDATE containers SET updated_at = ? WHERE id = ?', created_at, ownerId);
  return toPhoto({ id, owner_kind: kind, owner_id: ownerId, path: rel, created_at }, main);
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
