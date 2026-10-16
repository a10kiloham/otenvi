/**
 * LCSC adapter (works without keys).
 *
 * Verified 2026-10-16 from this host:
 *  - `https://wmsc.lcsc.com/ftps/wm/product/detail?productCode=C14663` → 200 JSON with the full
 *    parametric record (paramVOList, productPriceList in USD, productImages, pdfUrl, catalog chain).
 *    Only accepts LCSC `C` codes (an MPN returns `result: null`).
 *  - `wmsc.lcsc.com/ftps/wm/search/global` is Akamai-blocked (403) for non-browser clients;
 *    `/search/v3/global` returns code 500; `/search/v2/global` 404. Not used.
 *  - JLCPCB's parts search `POST https://jlcpcb.com/api/overseas-pcb-order/v1/shoppingCart/smtGood/selectSmtComponentList`
 *    → 200 JSON; results carry the LCSC code (`componentCode`), MPN, brand, description, price
 *    ladder, stock and datasheet. Used for MPN + keyword search.
 *  - Community mirror `https://jlcsearch.tscircuit.com/components/list.json?search=…` (and
 *    `/api/search?q=…&full=true`) → 200 JSON with code, MPN, package, description, category /
 *    subcategory, stock, price ladder. Fallback for search.
 * Search hits are enriched with the detail endpoint (top 3, cached 30 days) to get parameters/images.
 *
 * `api` mode: LCSC has an official partner API (HMAC-signed, key+secret). It is stubbed below —
 * keys enable the mode flag but scraping is still used until the TODO is implemented.
 */
import type { NormalizedPart } from '@inventory/shared';
import { cached } from './cache.js';
import { toNumber } from './html.js';
import { lcscScore } from './heuristics.js';
import { AdapterUnavailable, emptyPart, scorePart, type AdapterEnv, type SupplierAdapter, type SupplierMode } from './types.js';

const DETAIL = 'https://wmsc.lcsc.com/ftps/wm/product/detail?productCode=';
const JLC_SEARCH = 'https://jlcpcb.com/api/overseas-pcb-order/v1/shoppingCart/smtGood/selectSmtComponentList';
const TSC_SEARCH = 'https://jlcsearch.tscircuit.com/components/list.json?limit=20&search=';
const JSON_HEADERS = { accept: 'application/json, text/plain, */*', 'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors', 'sec-fetch-site': 'same-site', origin: 'https://www.lcsc.com', referer: 'https://www.lcsc.com/' };

export const productUrl = (code: string) => `https://www.lcsc.com/product-detail/${code}.html`;

/** Map the detail endpoint's `result` object to a NormalizedPart. */
export function partFromDetail(r: any, query = ''): NormalizedPart | null {
  if (!r || !r.productCode) return null;
  const p = emptyPart('lcsc', String(r.productCode));
  p.mpn = r.productModel ?? null;
  p.manufacturer = r.brandNameEn ?? null;
  p.description = r.productIntroEn || r.productDescEn || r.productNameEn || '';
  const cats: string[] = [];
  for (const c of r.parentCatalogList ?? []) if (c?.catalogNameEn) cats.push(c.catalogNameEn);
  if (r.parentCatalogName && !cats.includes(r.parentCatalogName)) cats.push(r.parentCatalogName);
  if (r.catalogName && !cats.includes(r.catalogName)) cats.push(r.catalogName);
  p.categoryHints = cats;
  for (const pv of r.paramVOList ?? []) {
    const n = pv?.paramNameEn; const v = pv?.paramValueEn;
    if (n && v && v !== '-' && !(n in p.parameters)) p.parameters[n] = String(v);
  }
  if (r.encapStandard && !p.parameters.Package) p.parameters.Package = r.encapStandard;
  p.packaging = r.productArrange ?? r.minPacketUnit ?? null;
  p.qtyPerPack = toNumber(r.minBuyNumber ?? r.split) ?? null;
  const ladder = (r.productPriceList ?? []).map((x: any) => ({ qty: toNumber(x.ladder) ?? 0, price: toNumber(x.usdPrice ?? x.productPrice) ?? 0 })).filter((x: any) => x.price > 0);
  p.priceBreaks = ladder;
  p.unitPrice = ladder.length ? ladder[0].price : null;
  p.currency = ladder.length ? 'USD' : null;
  p.stock = toNumber(r.stockNumber) ?? null;
  p.imageUrl = Array.isArray(r.productImages) && r.productImages.length ? r.productImages[0] : null;
  p.datasheetUrl = r.pdfUrl ?? r.pdfLinkUrl ?? null;
  p.productUrl = productUrl(p.supplierPartNumber);
  p.score = scorePart(p, query, 'pn');
  return p;
}

/** JLCPCB search result row → part (no parameters; enriched later). */
export function partFromJlc(row: any, query: string, kind: 'mpn' | 'keyword'): NormalizedPart | null {
  const code = row?.componentCode;
  if (!code) return null;
  const p = emptyPart('lcsc', String(code));
  p.mpn = row.componentModelEn ?? null;
  p.manufacturer = row.componentBrandEn ?? null;
  p.description = row.describe || [row.erpComponentName, row.componentSpecificationEn, row.componentTypeEn].filter(Boolean).join(' ') || '';
  p.categoryHints = [row.firstSortName, row.secondSortName, row.componentTypeEn].filter((x: unknown, i: number, a: unknown[]) => x && a.indexOf(x) === i) as string[];
  if (Array.isArray(row.attributes)) for (const a of row.attributes) {
    const n = a?.attribute_name_en ?? a?.attributeNameEn ?? a?.name; const v = a?.attribute_value_name ?? a?.attributeValueName ?? a?.value;
    if (n && v && !(n in p.parameters)) p.parameters[n] = String(v);
  }
  if (row.componentSpecificationEn && !p.parameters.Package) p.parameters.Package = row.componentSpecificationEn;
  const ladder = (row.componentPrices ?? []).map((x: any) => ({ qty: toNumber(x.startNumber) ?? 1, price: toNumber(x.productPrice) ?? 0 })).filter((x: any) => x.price > 0).sort((a: any, b: any) => a.qty - b.qty);
  p.priceBreaks = ladder;
  p.unitPrice = ladder.length ? ladder[0].price : toNumber(row.initialPrice);
  p.currency = p.unitPrice !== null ? 'USD' : null;
  p.stock = toNumber(row.stockCount) ?? null;
  p.datasheetUrl = row.dataManualUrl || null;
  p.imageUrl = row.componentImageUrl || row.minImage || null;
  p.productUrl = row.lcscGoodsUrl || productUrl(p.supplierPartNumber);
  p.qtyPerPack = toNumber(row.minPurchaseNum) ?? null;
  p.score = scorePart(p, query, kind);
  return p;
}

/** tscircuit mirror row → part. */
export function partFromTscircuit(row: any, query: string, kind: 'mpn' | 'keyword'): NormalizedPart | null {
  if (row?.lcsc === undefined || row?.lcsc === null) return null;
  const code = 'C' + String(row.lcsc);
  const p = emptyPart('lcsc', code);
  p.mpn = row.mfr ?? null;
  p.description = row.description ?? '';
  p.categoryHints = [row.category, row.subcategory].filter(Boolean);
  if (row.package) p.parameters.Package = String(row.package);
  if (typeof row.price === 'string') {
    p.priceBreaks = row.price.split(',').map((seg: string) => { const m = seg.match(/^(\d+)-\d*:([0-9.]+)$/); return m ? { qty: parseInt(m[1], 10), price: parseFloat(m[2]) } : null; }).filter(Boolean) as any;
  } else if (typeof row.price === 'number') p.priceBreaks = [{ qty: 1, price: row.price }];
  p.unitPrice = p.priceBreaks?.length ? p.priceBreaks[0].price : null;
  p.currency = p.unitPrice !== null ? 'USD' : null;
  p.stock = toNumber(row.stock) ?? null;
  p.productUrl = productUrl(code);
  p.score = scorePart(p, query, kind);
  return p;
}

export function createLcscAdapter(env: AdapterEnv): SupplierAdapter {
  const enabled = () => env.setting('supplier_enabled_lcsc') !== '0';
  const hasApiKeys = () => !!(env.setting('lcsc_api_key') && env.setting('lcsc_api_secret'));
  const mode = (): SupplierMode => (!enabled() ? 'disabled' : hasApiKeys() ? 'api' : 'scrape');

  async function detail(code: string, query: string): Promise<NormalizedPart | null> {
    const raw = await cached(env.ctx.db, 'lcsc', 'detail', code.toUpperCase(), async () => {
      const r = await env.fetch(DETAIL + encodeURIComponent(code.toUpperCase()), { headers: JSON_HEADERS });
      if (!r.ok || r.blocked) return null;
      try { const j = JSON.parse(r.body); return j?.result ?? null; } catch { return null; }
    }, { fresh: env.fresh });
    return partFromDetail(raw, query);
  }

  async function jlcSearch(q: string): Promise<any[] | null> {
    const r = await env.fetch(JLC_SEARCH, { method: 'POST', headers: { ...JSON_HEADERS, 'content-type': 'application/json', origin: 'https://jlcpcb.com', referer: 'https://jlcpcb.com/parts' }, body: JSON.stringify({ keyword: q, currentPage: 1, pageSize: 20, searchSource: 'search' }) });
    if (!r.ok || r.blocked) return null;
    try { const j = JSON.parse(r.body); const list = j?.data?.componentPageInfo?.list; return Array.isArray(list) ? list : null; } catch { return null; }
  }
  async function tscSearch(q: string): Promise<any[] | null> {
    const r = await env.fetch(TSC_SEARCH + encodeURIComponent(q), { headers: { accept: 'application/json' }, noSpacing: true });
    if (!r.ok || r.blocked) return null;
    try { const j = JSON.parse(r.body); return Array.isArray(j?.components) ? j.components : null; } catch { return null; }
  }

  async function search(q: string, kind: 'mpn' | 'keyword'): Promise<NormalizedPart[]> {
    const rows = await cached(env.ctx.db, 'lcsc', 'search', q, async () => {
      const jlc = await jlcSearch(q);
      if (jlc) return { src: 'jlc', rows: jlc.slice(0, 20) };
      const tsc = await tscSearch(q);
      if (tsc) return { src: 'tsc', rows: tsc.slice(0, 20) };
      return null;
    }, { fresh: env.fresh });
    if (!rows) return [];
    const parts = rows.rows.map((r: any) => (rows.src === 'jlc' ? partFromJlc(r, q, kind) : partFromTscircuit(r, q, kind))).filter(Boolean) as NormalizedPart[];
    parts.sort((a, b) => b.score - a.score);
    // enrich the best few with the parametric detail record (cached per code); each uncached call
    // costs ~1.5 s of queue spacing, so keyword searches enrich fewer
    const n = kind === 'mpn' ? 3 : 2;
    const top = parts.slice(0, n);
    const enriched = await Promise.all(top.map(async (p) => {
      try { const d = await detail(p.supplierPartNumber, q); if (!d) return p; d.score = Math.max(scorePart(d, q, kind), p.score); d.manufacturer ||= p.manufacturer; return d; } catch { return p; }
    }));
    return [...enriched, ...parts.slice(n)];
  }

  return {
    id: 'lcsc',
    mode,
    looksLikeTheirPartNumber: lcscScore,
    async searchByPartNumber(pn) {
      if (mode() === 'disabled') throw new AdapterUnavailable('LCSC disabled');
      const q = pn.trim();
      if (lcscScore(q)) { const d = await detail(q, q); return d ? [d] : []; }
      return search(q, 'mpn');
    },
    async searchByKeyword(q) {
      if (mode() === 'disabled') throw new AdapterUnavailable('LCSC disabled');
      return search(q.trim(), 'keyword');
    },
    async fetchByUrl(url) {
      const m = url.match(/(C\d{3,8})(?:\.html|\b)/i);
      return m ? detail(m[1].toUpperCase(), m[1]) : null;
    },
    async test() {
      const d = await detail('C14663', 'C14663');
      return d ? { ok: true, sample: `${d.manufacturer} ${d.mpn} — ${d.description}` } : { ok: false, error: 'detail endpoint returned nothing for C14663' };
    },
  };
}

/* TODO(api): official LCSC API (https://www.lcsc.com/api) — requests are signed with
 * key/secret (`X-LCSC-Key`, timestamp + HMAC-SHA256 signature) and return the same product
 * schema as the detail endpoint above. Once a key exists: implement `apiDetail(code)` and
 * `apiSearch(keyword)` here and prefer them in `detail()`/`search()` when `hasApiKeys()`. */
