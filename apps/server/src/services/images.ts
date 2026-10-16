import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { Ctx } from '../context.js';
import { one, run } from '../db/index.js';
import { nowIso } from '../lib/time.js';

/** Store an uploaded/captured image as the item's image (resized to max 1600px, JPEG). */
export async function storeItemImage(ctx: Ctx, itemId: string, buf: Buffer): Promise<string> {
  const rel = path.join('images', `${itemId}.jpg`);
  const abs = path.join(ctx.config.dataDir, rel);
  await sharp(buf).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toFile(abs);
  // drop stale thumbs
  for (const f of fs.readdirSync(path.join(ctx.config.dataDir, 'thumbs'))) if (f.startsWith(itemId + '_')) fs.rmSync(path.join(ctx.config.dataDir, 'thumbs', f), { force: true });
  run(ctx.db, 'UPDATE items SET image_path = ?, updated_at = ? WHERE id = ?', rel, nowIso(), itemId);
  return rel;
}

export async function itemImagePath(ctx: Ctx, itemId: string, width?: number): Promise<string | null> {
  const row = one<any>(ctx.db, 'SELECT image_path FROM items WHERE id = ?', itemId);
  if (!row?.image_path) return null;
  const abs = path.join(ctx.config.dataDir, row.image_path);
  if (!fs.existsSync(abs)) return null;
  if (!width) return abs;
  const w = Math.min(Math.max(32, Math.round(width / 16) * 16), 1600);
  const thumb = path.join(ctx.config.dataDir, 'thumbs', `${itemId}_${w}.jpg`);
  if (!fs.existsSync(thumb)) await sharp(abs).resize({ width: w, height: w, fit: 'inside' }).jpeg({ quality: 80 }).toFile(thumb);
  return thumb;
}

/** Downscale for AI providers. Returns JPEG buffer. */
export async function downscaleForAi(buf: Buffer, maxEdge = 1600): Promise<Buffer> {
  return sharp(buf).rotate().resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
}

export function hashUrl(url: string): string {
  return createHash('sha1').update(url).digest('hex');
}

/** Fetch & cache a remote image (supplier CDN). Returns local path + content type, or null. */
export async function cacheRemoteImage(ctx: Ctx, url: string, fetcher?: (u: string) => Promise<{ ok: boolean; buffer: Buffer; contentType: string | null }>): Promise<{ path: string; contentType: string } | null> {
  const hash = hashUrl(url);
  const row = one<any>(ctx.db, 'SELECT * FROM image_cache WHERE hash = ?', hash);
  if (row && fs.existsSync(path.join(ctx.config.dataDir, row.path))) return { path: path.join(ctx.config.dataDir, row.path), contentType: row.content_type ?? 'image/jpeg' };
  try {
    let buf: Buffer; let ct: string | null = null;
    if (fetcher) { const r = await fetcher(url); if (!r.ok) return null; buf = r.buffer; ct = r.contentType; }
    else {
      const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', accept: 'image/*,*/*;q=0.8' }, signal: AbortSignal.timeout(10000) });
      if (!res.ok) return null;
      buf = Buffer.from(await res.arrayBuffer()); ct = res.headers.get('content-type');
    }
    if (!buf.length) return null;
    const rel = path.join('imgcache', `${hash}.jpg`);
    await sharp(buf).resize({ width: 800, height: 800, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toFile(path.join(ctx.config.dataDir, rel));
    run(ctx.db, 'INSERT OR REPLACE INTO image_cache (hash, source_url, path, content_type, fetched_at, bytes) VALUES (?, ?, ?, ?, ?, ?)', hash, url, rel, 'image/jpeg', nowIso(), buf.length);
    return { path: path.join(ctx.config.dataDir, rel), contentType: 'image/jpeg' };
  } catch (e) {
    ctx.log.warn({ err: (e as Error).message, url }, 'image cache fetch failed');
    return null;
  }
}

export async function cachedImageThumb(ctx: Ctx, hash: string, width?: number): Promise<string | null> {
  const row = one<any>(ctx.db, 'SELECT * FROM image_cache WHERE hash = ?', hash);
  if (!row) return null;
  const abs = path.join(ctx.config.dataDir, row.path);
  if (!fs.existsSync(abs)) return null;
  if (!width) return abs;
  const w = Math.min(Math.max(32, Math.round(width / 16) * 16), 800);
  const thumb = path.join(ctx.config.dataDir, 'thumbs', `img_${hash}_${w}.jpg`);
  if (!fs.existsSync(thumb)) await sharp(abs).resize({ width: w, height: w, fit: 'inside' }).jpeg({ quality: 80 }).toFile(thumb);
  return thumb;
}
