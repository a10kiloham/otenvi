/**
 * Digi-Key adapter.
 *
 * `api` mode (when `digikey_client_id` + `digikey_client_secret` are set): Product Information API v4.
 *   token:   POST https://api.digikey.com/v1/oauth2/token  (client_credentials, form-encoded)
 *   detail:  GET  https://api.digikey.com/products/v4/search/{pn}/productdetails
 *   keyword: POST https://api.digikey.com/products/v4/search/keyword  {Keywords, Limit, Offset}
 *   barcode: GET  https://api.digikey.com/Barcoding/v3/Product2DBarcodes/{code}  (optional)
 *   headers: X-DIGIKEY-Client-Id, Authorization: Bearer, X-DIGIKEY-Locale-Site (UK), -Language (en), -Currency (GBP)
 *
 * `scrape` mode: `https://www.digikey.co.uk/en/products/result?keywords=<pn>` redirects to the
 * product-detail page for exact part numbers; the detail page carries a JSON-LD Product block and
 * the "Product Attributes" table. Keyword result pages are JS-rendered — best effort only.
 * 2026-10-18: digikey.co.uk answers the Chrome 116 curl-impersonate profile with a Cloudflare
 * "Just a moment…" challenge (403) but serves the detail page to the current Chrome profile
 * (curl-impersonate v2, Docker image); plain Node fetch on a dev host is still challenged.
 */
import type { NormalizedPart } from '@inventory/shared';
import { cached } from './cache.js';
import { digikeyPnScore, looksLikeMpn } from './heuristics.js';
import { toNumber } from './html.js';
import { parseProductPage } from './product-page.js';
import { AdapterUnavailable, emptyPart, scorePart, type AdapterEnv, type SupplierAdapter, type SupplierMode } from './types.js';

const API = 'https://api.digikey.com';
const SITE = 'https://www.digikey.co.uk';
export const dkSearchUrl = (q: string) => `${SITE}/en/products/result?keywords=${encodeURIComponent(q)}`;

const tokenCache = new Map<string, { token: string; exp: number }>();

/** v4 `Product` → parts (one per ProductVariation / packaging). */
export function partsFromDkProduct(prod: any, query: string, kind: 'pn' | 'mpn' | 'keyword'): NormalizedPart[] {
  if (!prod) return [];
  const variations: any[] = Array.isArray(prod.ProductVariations) && prod.ProductVariations.length ? prod.ProductVariations : [{ DigiKeyProductNumber: prod.DigiKeyPartNumber ?? prod.ManufacturerProductNumber, StandardPricing: prod.StandardPricing, PackageType: prod.Packaging, QuantityAvailableforPackageType: prod.QuantityAvailable }];
  const cats: string[] = [];
  let c = prod.Category;
  while (c) { if (c.Name) cats.push(c.Name); c = Array.isArray(c.ChildCategories) ? c.ChildCategories[0] : null; }
  const params: Record<string, string> = {};
  for (const p of prod.Parameters ?? []) { const n = p?.ParameterText ?? p?.Parameter; const v = p?.ValueText ?? p?.Value; if (n && v && v !== '-' && !(n in params)) params[n] = String(v); }
  return variations.map((v) => {
    const part = emptyPart('digikey', String(v.DigiKeyProductNumber ?? ''));
    part.mpn = prod.ManufacturerProductNumber ?? prod.ManufacturerPartNumber ?? null;
    part.manufacturer = prod.Manufacturer?.Name ?? prod.Manufacturer?.Value ?? null;
    part.description = prod.Description?.ProductDescription ?? prod.ProductDescription ?? '';
    if (prod.Description?.DetailedDescription && prod.Description.DetailedDescription !== part.description) part.description += ` — ${prod.Description.DetailedDescription}`;
    part.categoryHints = cats;
    part.parameters = { ...params };
    part.packaging = v.PackageType?.Name ?? v.PackageType?.Value ?? null;
    const ladder = (v.StandardPricing ?? []).map((x: any) => ({ qty: toNumber(x.BreakQuantity) ?? 1, price: toNumber(x.UnitPrice) ?? 0 })).filter((x: any) => x.price > 0);
    part.priceBreaks = ladder;
    part.unitPrice = ladder.length ? ladder[0].price : toNumber(prod.UnitPrice);
    part.currency = part.unitPrice !== null ? (prod.SearchLocaleUsed?.Currency ?? 'GBP') : null;
    part.qtyPerPack = toNumber(v.MinimumOrderQuantity) ?? null;
    part.stock = toNumber(v.QuantityAvailableforPackageType ?? prod.QuantityAvailable) ?? null;
    part.imageUrl = prod.PhotoUrl ?? null;
    part.datasheetUrl = prod.DatasheetUrl ?? null;
    part.productUrl = prod.ProductUrl ?? (part.supplierPartNumber ? dkSearchUrl(part.supplierPartNumber) : null);
    part.score = scorePart(part, query, kind);
    return part;
  });
}

export function parseDkProductPage(html: string, url: string, query: string): NormalizedPart | null {
  const m = url.match(/\/products\/detail\/[^/]+\/([^/]+)\/\d+/);
  const pn = m ? decodeURIComponent(m[1]) : null;
  const part = parseProductPage('digikey', html, url, { supplierPartNumber: pn, pnKeys: ['digiKeyPartNumber', 'digikeyPartNumber', 'DigiKeyPartNumber'] });
  if (!part || !part.supplierPartNumber) return null;
  part.currency ||= 'GBP';
  part.score = scorePart(part, query, digikeyPnScore(query) ? 'pn' : 'mpn');
  return part;
}

export function createDigikeyAdapter(env: AdapterEnv): SupplierAdapter {
  const creds = () => ({ id: env.setting('digikey_client_id'), secret: env.setting('digikey_client_secret') });
  const mode = (): SupplierMode => {
    if (env.setting('supplier_enabled_digikey') === '0') return 'disabled';
    const c = creds();
    return c.id && c.secret ? 'api' : 'scrape';
  };
  const localeSite = () => (env.country === 'GB' ? 'UK' : env.country);

  async function token(): Promise<string> {
    const { id, secret } = creds();
    if (!id || !secret) throw new AdapterUnavailable('Digi-Key API keys missing');
    const hit = tokenCache.get(id);
    if (hit && hit.exp > Date.now() + 30_000) return hit.token;
    const r = await env.fetch(`${API}/v1/oauth2/token`, { method: 'POST', noSpacing: true, headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'client_credentials' }).toString() });
    if (!r.ok) throw new Error(`Digi-Key token request failed (${r.status}): ${r.body.slice(0, 200)}`);
    const j = JSON.parse(r.body);
    tokenCache.set(id, { token: j.access_token, exp: Date.now() + (toNumber(j.expires_in) ?? 600) * 1000 });
    return j.access_token;
  }
  async function apiCall(path: string, body?: unknown): Promise<any> {
    const t = await token();
    const r = await env.fetch(`${API}${path}`, { method: body ? 'POST' : 'GET', noSpacing: true, headers: { authorization: `Bearer ${t}`, 'x-digikey-client-id': creds().id!, 'x-digikey-locale-site': localeSite(), 'x-digikey-locale-language': 'en', 'x-digikey-locale-currency': env.currency, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Digi-Key API ${path} failed (${r.status}): ${r.body.slice(0, 200)}`);
    return JSON.parse(r.body);
  }

  async function apiDetail(pn: string, query: string): Promise<NormalizedPart[]> {
    const j = await cached(env.ctx.db, 'digikey', 'api-detail', pn, () => apiCall(`/products/v4/search/${encodeURIComponent(pn)}/productdetails`), { fresh: env.fresh });
    return partsFromDkProduct(j?.Product, query, digikeyPnScore(query) ? 'pn' : 'mpn');
  }
  async function apiKeyword(q: string, kind: 'mpn' | 'keyword'): Promise<NormalizedPart[]> {
    const j = await cached(env.ctx.db, 'digikey', 'api-keyword', q, () => apiCall('/products/v4/search/keyword', { Keywords: q, Limit: 10, Offset: 0 }), { fresh: env.fresh });
    const out: NormalizedPart[] = [];
    if (j?.ExactMatches) for (const p of j.ExactMatches) out.push(...partsFromDkProduct(p, q, kind));
    for (const p of j?.Products ?? []) if (!out.some((o) => o.mpn === p.ManufacturerProductNumber)) out.push(...partsFromDkProduct(p, q, kind));
    return out;
  }
  async function scrape(q: string): Promise<NormalizedPart[]> {
    return cached(env.ctx.db, 'digikey', 'scrape', q, async () => {
      const r = await env.fetch(dkSearchUrl(q));
      if (!r.ok || r.blocked) return [];
      const p = parseDkProductPage(r.body, r.url, q);
      return p ? [p] : [];
    }, { fresh: env.fresh });
  }

  return {
    id: 'digikey',
    mode,
    looksLikeTheirPartNumber: digikeyPnScore,
    async searchByPartNumber(pn) {
      const m = mode();
      if (m === 'disabled') throw new AdapterUnavailable('Digi-Key disabled');
      const q = pn.trim();
      if (m === 'api') { const d = await apiDetail(q, q); return d.length ? d : apiKeyword(q, 'mpn'); }
      return scrape(q);
    },
    async searchByKeyword(q) {
      const m = mode();
      if (m === 'disabled') throw new AdapterUnavailable('Digi-Key disabled');
      if (m === 'api') return apiKeyword(q.trim(), 'keyword');
      return looksLikeMpn(q.trim()) ? scrape(q.trim()) : []; // only exact-PN redirects yield anything in scrape mode; free text would just trip Cloudflare
    },
    async fetchByUrl(url) {
      const r = await env.fetch(url);
      return r.ok && !r.blocked ? parseDkProductPage(r.body, r.url, '') : null;
    },
    async test() {
      if (mode() === 'api') { await token(); const parts = await apiDetail('311-10.0KHRCT-ND', '311-10.0KHRCT-ND'); return { ok: true, sample: parts[0] ? `${parts[0].manufacturer} ${parts[0].mpn}` : 'token OK' }; }
      const parts = await scrape('RC0603FR-0710KL');
      return parts.length ? { ok: true, sample: `${parts[0].manufacturer ?? ''} ${parts[0].mpn ?? ''}`.trim() } : { ok: false, error: 'scrape returned nothing (Cloudflare challenge?) — add API keys' };
    },
  };
}
