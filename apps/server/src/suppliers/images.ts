/**
 * Supplier image proxy registry. Lookups rewrite every `imageUrl` to `/api/img/<hash>`; the
 * original URL is remembered in memory and in `image_urls` so the first GET can fetch it lazily via
 * the impersonated fetcher (`cacheRemoteImage`) — the app never touches supplier CDNs.
 */
import type { Ctx } from '../context.js';
import { one, run } from '../db/index.js';
import { nowIso } from '../lib/time.js';
import { cacheRemoteImage, cachedImageThumb, hashUrl } from '../services/images.js';
import { fetchImpersonated } from './http.js';

const mem = new Map<string, string>();

export function registerImageUrl(ctx: Ctx, url: string, supplier?: string): string {
  const hash = hashUrl(url);
  if (!mem.has(hash)) {
    mem.set(hash, url);
    try { run(ctx.db, 'INSERT OR IGNORE INTO image_urls (hash, url, supplier, created_at) VALUES (?, ?, ?, ?)', hash, url, supplier ?? null, nowIso()); } catch { /* table missing in very old DBs */ }
  }
  return hash;
}

export function proxiedImageUrl(ctx: Ctx, url: string | null | undefined, supplier?: string): string | null {
  if (!url) return null;
  if (url.startsWith('/api/img/')) return url;
  if (!/^https?:\/\//i.test(url)) return null;
  return `/api/img/${registerImageUrl(ctx, url, supplier)}`;
}

export function originalImageUrl(ctx: Ctx, hash: string): string | null {
  const m = mem.get(hash);
  if (m) return m;
  const row = one<{ url: string }>(ctx.db, 'SELECT url FROM image_urls WHERE hash = ?', hash) ?? one<{ source_url: string }>(ctx.db, 'SELECT source_url AS url FROM image_cache WHERE hash = ?', hash) as any;
  if (row?.url) { mem.set(hash, row.url); return row.url; }
  return null;
}

async function imageFetcher(u: string): Promise<{ ok: boolean; buffer: Buffer; contentType: string | null }> {
  const r = await fetchImpersonated(u, { timeoutMs: 10000, headers: { accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8', 'sec-fetch-dest': 'image', 'sec-fetch-mode': 'no-cors', 'sec-fetch-site': 'cross-site' } });
  return { ok: r.ok && !r.blocked && r.buffer.length > 0, buffer: r.buffer, contentType: r.headers['content-type'] ?? null };
}

/** Resolve `/api/img/:hash` to a local file (fetching + caching on first use). Null when unknown. */
export async function resolveProxiedImage(ctx: Ctx, hash: string, width?: number): Promise<string | null> {
  if (!/^[0-9a-f]{40}$/.test(hash)) return null;
  const existing = await cachedImageThumb(ctx, hash, width);
  if (existing) return existing;
  const url = originalImageUrl(ctx, hash);
  if (!url) return null;
  const got = await cacheRemoteImage(ctx, url, imageFetcher);
  if (!got) return null;
  return cachedImageThumb(ctx, hash, width);
}

/** test hook */
export function _resetImageRegistry(): void { mem.clear(); }
