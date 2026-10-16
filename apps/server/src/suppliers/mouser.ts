/**
 * Mouser adapter.
 *
 * `api` mode (when `mouser_api_key` is set): Mouser Search API v1.
 *   POST https://api.mouser.com/api/v1/search/partnumber?apiKey=KEY {SearchByPartRequest:{mouserPartNumber}}
 *   POST https://api.mouser.com/api/v1/search/keyword?apiKey=KEY    {SearchByKeywordRequest:{keyword, records, startingRecord}}
 *   Response: SearchResults.Parts[] (MouserPartNumber, ManufacturerPartNumber, Manufacturer, Description,
 *   Category, ImagePath, DataSheetUrl, ProductDetailUrl, Availability, PriceBreaks[{Quantity, Price "£0.12", Currency}],
 *   ProductAttributes[{AttributeName, AttributeValue}], Min, Mult).
 *
 * `scrape` mode: `https://www.mouser.co.uk/ProductDetail/<pn>` carries a JSON-LD Product block; keyword
 * `https://www.mouser.co.uk/c/?q=`. 2026-10-16: all mouser.co.uk requests from this host hit Akamai's
 * "Pardon Our Interruption" captcha (403). Scrape mode therefore soft-fails; the API key is the real path.
 */
import type { NormalizedPart } from '@inventory/shared';
import { cached } from './cache.js';
import { mouserPnScore } from './heuristics.js';
import { toNumber } from './html.js';
import { parseProductPage } from './product-page.js';
import { AdapterUnavailable, emptyPart, scorePart, type AdapterEnv, type SupplierAdapter, type SupplierMode } from './types.js';

const API = 'https://api.mouser.com/api/v1/search';
const SITE = 'https://www.mouser.co.uk';
export const mouserProductUrl = (pn: string) => `${SITE}/ProductDetail/${encodeURIComponent(pn)}`;

function currencyFromPrice(s: string | undefined, fallback: string | undefined): string | null {
  if (fallback) return fallback;
  if (!s) return null;
  if (s.includes('£')) return 'GBP'; if (s.includes('€')) return 'EUR'; if (s.includes('$')) return 'USD';
  return null;
}

export function partFromMouserApi(p: any, query: string, kind: 'pn' | 'mpn' | 'keyword'): NormalizedPart | null {
  if (!p?.MouserPartNumber && !p?.ManufacturerPartNumber) return null;
  const part = emptyPart('mouser', String(p.MouserPartNumber ?? ''));
  part.mpn = p.ManufacturerPartNumber ?? null;
  part.manufacturer = p.Manufacturer ?? null;
  part.description = p.Description ?? '';
  part.categoryHints = p.Category ? [String(p.Category)] : [];
  for (const a of p.ProductAttributes ?? []) { const n = a?.AttributeName; const v = a?.AttributeValue; if (n && v && !(n in part.parameters)) part.parameters[n] = String(v); }
  const ladder = (p.PriceBreaks ?? []).map((b: any) => ({ qty: toNumber(b.Quantity) ?? 1, price: toNumber(b.Price) ?? 0, cur: b.Currency as string | undefined, raw: b.Price as string | undefined })).filter((b: any) => b.price > 0);
  part.priceBreaks = ladder.map((b: any) => ({ qty: b.qty, price: b.price }));
  part.unitPrice = ladder.length ? ladder[0].price : null;
  part.currency = ladder.length ? currencyFromPrice(ladder[0].raw, ladder[0].cur) : null;
  part.stock = toNumber(p.AvailabilityInStock ?? p.Availability) ?? null;
  part.qtyPerPack = toNumber(p.Min) ?? null;
  part.imageUrl = p.ImagePath || null;
  part.datasheetUrl = p.DataSheetUrl || null;
  part.productUrl = p.ProductDetailUrl || (part.supplierPartNumber ? mouserProductUrl(part.supplierPartNumber) : null);
  part.score = scorePart(part, query, kind);
  return part;
}

export function parseMouserProductPage(html: string, url: string, query: string): NormalizedPart | null {
  const m = url.match(/\/ProductDetail\/(?:[^/?]+\/)?([^/?#]+)/i);
  const part = parseProductPage('mouser', html, url, { supplierPartNumber: m ? decodeURIComponent(m[1]) : null, pnKeys: ['mouserPartNumber', 'MouserPartNumber'] });
  if (!part || !part.supplierPartNumber) return null;
  part.currency ||= 'GBP';
  part.score = scorePart(part, query, mouserPnScore(query) ? 'pn' : 'mpn');
  return part;
}

export function createMouserAdapter(env: AdapterEnv): SupplierAdapter {
  const key = () => env.setting('mouser_api_key');
  const mode = (): SupplierMode => (env.setting('supplier_enabled_mouser') === '0' ? 'disabled' : key() ? 'api' : 'scrape');

  async function api(path: 'partnumber' | 'keyword', body: unknown): Promise<any[]> {
    const k = key();
    if (!k) throw new AdapterUnavailable('Mouser API key missing');
    const r = await env.fetch(`${API}/${path}?apiKey=${encodeURIComponent(k)}`, { method: 'POST', noSpacing: true, headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`Mouser API ${path} failed (${r.status}): ${r.body.slice(0, 200)}`);
    const j = JSON.parse(r.body);
    if (Array.isArray(j?.Errors) && j.Errors.length) throw new Error(`Mouser API: ${j.Errors.map((e: any) => e.Message ?? e.Code).join('; ')}`);
    return j?.SearchResults?.Parts ?? [];
  }
  async function scrapeDetail(pn: string): Promise<NormalizedPart[]> {
    return cached(env.ctx.db, 'mouser', 'scrape', pn, async () => {
      const r = await env.fetch(mouserProductUrl(pn));
      if (!r.ok || r.blocked) return [];
      const p = parseMouserProductPage(r.body, r.url, pn);
      return p ? [p] : [];
    }, { fresh: env.fresh });
  }

  return {
    id: 'mouser',
    mode,
    looksLikeTheirPartNumber: mouserPnScore,
    async searchByPartNumber(pn) {
      const m = mode();
      if (m === 'disabled') throw new AdapterUnavailable('Mouser disabled');
      const q = pn.trim();
      if (m === 'api') {
        const parts = await cached(env.ctx.db, 'mouser', 'api-pn', q, () => api('partnumber', { SearchByPartRequest: { mouserPartNumber: q, partSearchOptions: 'None' } }), { fresh: env.fresh });
        return parts.map((p) => partFromMouserApi(p, q, mouserPnScore(q) ? 'pn' : 'mpn')).filter(Boolean) as NormalizedPart[];
      }
      return scrapeDetail(q);
    },
    async searchByKeyword(q) {
      const m = mode();
      if (m === 'disabled') throw new AdapterUnavailable('Mouser disabled');
      if (m === 'api') {
        const parts = await cached(env.ctx.db, 'mouser', 'api-kw', q, () => api('keyword', { SearchByKeywordRequest: { keyword: q.trim(), records: 10, startingRecord: 0 } }), { fresh: env.fresh });
        return parts.map((p) => partFromMouserApi(p, q, 'keyword')).filter(Boolean) as NormalizedPart[];
      }
      return []; // keyword result pages are JS-rendered and bot-protected; nothing to parse without the API
    },
    async fetchByUrl(url) {
      const r = await env.fetch(url);
      return r.ok && !r.blocked ? parseMouserProductPage(r.body, r.url, '') : null;
    },
    async test() {
      if (mode() === 'api') { const parts = await api('keyword', { SearchByKeywordRequest: { keyword: 'RC0603FR-0710KL', records: 1, startingRecord: 0 } }); return { ok: true, sample: parts[0] ? `${parts[0].Manufacturer} ${parts[0].ManufacturerPartNumber}` : 'API reachable (no parts)' }; }
      const parts = await scrapeDetail('71-RC0603FR-0710KL');
      return parts.length ? { ok: true, sample: `${parts[0].manufacturer ?? ''} ${parts[0].mpn ?? ''}`.trim() } : { ok: false, error: 'scrape blocked (Akamai captcha) — add a Mouser API key' };
    },
  };
}
