/**
 * RS Components (uk.rs-online.com) adapter — scrape mode only (RS has no public product API).
 *
 * URL shapes: search `/web/c/?searchTerm=<q>` (an exact stock number redirects to the product
 * page); product `/web/p/<category-slug>/<7-8 digit stock number>/`. The page carries a schema.org
 * `Product` JSON-LD block (name, brand, mpn, sku=stock number, image, offers) plus a
 * "Specifications" attribute table; `parseProductPage` reads all of them.
 *
 * Status on 2026-10-16 from this dev host: every RS URL returned Akamai "Access Denied" (403) for
 * plain curl regardless of headers/UA/HTTP2 — RS fingerprints the TLS stack. The parser is therefore
 * written against the documented structure and a synthetic fixture; it needs curl-impersonate
 * (present in the Docker image) to be exercised live. A block puts RS on a 10-minute cooldown.
 */
import type { NormalizedPart } from '@inventory/shared';
import { cached } from './cache.js';
import { rsStockScore } from './heuristics.js';
import { extractProductLinks, parseProductPage } from './product-page.js';
import { AdapterUnavailable, scorePart, type AdapterEnv, type SupplierAdapter, type SupplierMode } from './types.js';

const BASE = 'https://uk.rs-online.com';
export const rsSearchUrl = (q: string) => `${BASE}/web/c/?searchTerm=${encodeURIComponent(q)}`;
export const rsProductUrl = (stock: string) => `${BASE}/web/p/products/${stock.replace(/\D/g, '')}/`;

export function formatRsStock(s: string): string {
  const d = s.replace(/\D/g, '');
  return d.length >= 7 ? `${d.slice(0, 3)}-${d.slice(3)}` : d;
}

export function parseRsProductPage(html: string, url: string, query = ''): NormalizedPart | null {
  const m = url.match(/\/web\/p\/[^/]*\/(\d{6,8})/) ?? html.match(/RS Stock No\.?:?\s*<[^>]*>\s*(\d{3}-?\d{3,4})/i);
  const stock = m ? formatRsStock(m[1]) : null;
  const part = parseProductPage('rs', html, url, { supplierPartNumber: stock, pnKeys: ['stockNumber', 'stockNo', 'rsStockNumber'] });
  if (!part) return null;
  if (!part.supplierPartNumber) return null;
  part.supplierPartNumber = formatRsStock(part.supplierPartNumber);
  part.currency ||= 'GBP';
  if (!part.productUrl) part.productUrl = url;
  part.score = scorePart(part, query, rsStockScore(query) ? 'pn' : 'mpn');
  return part;
}

export function createRsAdapter(env: AdapterEnv): SupplierAdapter {
  const mode = (): SupplierMode => (env.setting('supplier_enabled_rs') !== '0' ? 'scrape' : 'disabled');

  async function fetchProduct(url: string, query: string): Promise<NormalizedPart | null> {
    const r = await env.fetch(url);
    if (!r.ok || r.blocked) return null;
    return parseRsProductPage(r.body, r.url || url, query);
  }

  /** search → either a product page (redirect) or result links → top 5 product pages */
  async function search(q: string, limit = 5): Promise<NormalizedPart[]> {
    return cached(env.ctx.db, 'rs', 'search', q, async () => {
      const r = await env.fetch(rsSearchUrl(q));
      if (!r.ok || r.blocked) return [];
      if (/\/web\/p\//.test(r.url) || /application\/ld\+json/.test(r.body) && /"@type"\s*:\s*"Product"/.test(r.body)) {
        const p = parseRsProductPage(r.body, r.url, q);
        if (p) return [p];
      }
      const links = extractProductLinks(r.body, /href=["'](?:https?:\/\/uk\.rs-online\.com)?\/web\/p\/[a-z0-9-]+\/\d{6,8}\/?["']/i, BASE, limit);
      const out: NormalizedPart[] = [];
      for (const l of links) { const p = await fetchProduct(l, q); if (p) { p.score = scorePart(p, q, 'keyword'); out.push(p); } }
      return out;
    }, { fresh: env.fresh });
  }

  return {
    id: 'rs',
    mode,
    looksLikeTheirPartNumber: rsStockScore,
    async searchByPartNumber(pn) {
      if (mode() === 'disabled') throw new AdapterUnavailable('RS disabled');
      const q = pn.trim();
      if (rsStockScore(q)) {
        const stock = formatRsStock(q);
        const direct = await cached(env.ctx.db, 'rs', 'product', stock, () => fetchProduct(rsProductUrl(stock), stock), { fresh: env.fresh });
        if (direct) return [direct];
      }
      return search(q, 3);
    },
    async searchByKeyword(q) {
      if (mode() === 'disabled') throw new AdapterUnavailable('RS disabled');
      return search(q.trim(), 5);
    },
    async fetchByUrl(url) {
      const m = url.match(/\/web\/p\/[^/]*\/(\d{6,8})/);
      return m ? fetchProduct(url, formatRsStock(m[1])) : null;
    },
    async test() {
      const parts = await this.searchByPartNumber('707-9428');
      return parts.length ? { ok: true, sample: `${parts[0].manufacturer ?? ''} ${parts[0].mpn ?? ''} — ${parts[0].description}`.trim() } : { ok: false, error: 'no product parsed for 707-9428 (blocked or markup changed)' };
    },
  };
}
