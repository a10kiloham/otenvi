/**
 * Shared scrape-mode parser: turns a supplier product page into a NormalizedPart using, in order,
 * schema.org JSON-LD `Product`, `__NEXT_DATA__` / window state objects, and the visible attribute
 * table. Supplier adapters only add URL building and supplier-specific key names.
 */
import type { NormalizedPart } from '@inventory/shared';
import { absoluteUrl, extractAttributeTable, extractNextData, extractWindowState, findJsonLdProduct, firstString, propertyValues, stripTags, toNumber } from './html.js';
import { emptyPart, type AdapterId } from './types.js';

export interface PageParseOpts {
  /** supplier PN when known (e.g. from the URL) */
  supplierPartNumber?: string | null;
  /** JSON keys that hold the supplier's own part number in embedded state */
  pnKeys?: string[];
  /** window.* names holding state */
  windowNames?: string[];
}

/** Depth-first search for the first object containing any of `keys`. */
export function findObjectWithKeys(root: unknown, keys: string[], maxDepth = 12): any | null {
  const seen = new Set<unknown>();
  const walk = (v: unknown, d: number): any | null => {
    if (!v || typeof v !== 'object' || d > maxDepth || seen.has(v)) return null;
    seen.add(v);
    if (!Array.isArray(v)) {
      const o = v as Record<string, unknown>;
      if (keys.some((k) => k in o && (typeof o[k] === 'string' || typeof o[k] === 'number'))) return o;
    }
    for (const child of Object.values(v)) { const r = walk(child, d + 1); if (r) return r; }
    return null;
  };
  return walk(root, 0);
}

export function parseProductPage(supplier: AdapterId, html: string, url: string, opts: PageParseOpts = {}): NormalizedPart | null {
  const ld = findJsonLdProduct(html);
  const next = extractNextData(html) ?? extractWindowState(html, opts.windowNames ?? ['__INITIAL_STATE__', '__PRELOADED_STATE__', '__APOLLO_STATE__', '__NUXT__']);
  const table = extractAttributeTable(html);
  const state = next ? findObjectWithKeys(next, opts.pnKeys ?? ['stockNumber', 'digiKeyPartNumber', 'mouserPartNumber', 'productCode', 'sku']) : null;

  if (!ld && !state && Object.keys(table).length < 3) return null;

  const pn = opts.supplierPartNumber || (state ? firstString((opts.pnKeys ?? []).map((k) => state[k]).find(Boolean) ?? state.stockNumber ?? state.sku) : null) || (ld ? firstString(ld.sku) : null) || '';
  const part = emptyPart(supplier, pn);
  part.productUrl = url;

  if (ld) {
    part.mpn = firstString(ld.mpn) ?? null;
    part.manufacturer = firstString(ld.brand) ?? firstString(ld.manufacturer) ?? null;
    part.description = stripTags(firstString(ld.description) ?? firstString(ld.name) ?? '');
    part.imageUrl = absoluteUrl(firstString(ld.image), url);
    const offers = Array.isArray(ld.offers) ? ld.offers[0] : ld.offers;
    if (offers) {
      part.unitPrice = toNumber(offers.price ?? offers.lowPrice);
      part.currency = firstString(offers.priceCurrency) ?? null;
      const inv = toNumber(offers.inventoryLevel?.value ?? offers.inventoryLevel);
      if (inv !== null) part.stock = inv;
    }
    if (typeof ld.category === 'string') part.categoryHints.push(...ld.category.split(/\s*[>/|›]\s*/).filter(Boolean));
    Object.assign(part.parameters, propertyValues(ld.additionalProperty));
    const ds = firstString(ld.subjectOf) ?? null;
    if (ds && /\.pdf/i.test(ds)) part.datasheetUrl = ds;
  }
  if (state) {
    part.mpn ||= firstString(state.mpn ?? state.manufacturerPartNumber ?? state.mfrPartNumber) ?? null;
    part.manufacturer ||= firstString(state.brand ?? state.manufacturer ?? state.brandName) ?? null;
    part.description ||= stripTags(firstString(state.description ?? state.title ?? state.name) ?? '');
    part.imageUrl ||= absoluteUrl(firstString(state.image ?? state.imageUrl ?? state.primaryImage ?? state.images), url);
    part.datasheetUrl ||= absoluteUrl(firstString(state.datasheet ?? state.datasheetUrl ?? state.datasheets), url);
    const attrs = state.attributes ?? state.specifications ?? state.parameters;
    if (Array.isArray(attrs)) for (const a of attrs) {
      const n = firstString(a?.name ?? a?.label ?? a?.attributeName ?? a?.parameterText); const v = firstString(a?.value ?? a?.values ?? a?.attributeValue ?? a?.valueText);
      if (n && v && !(n in part.parameters)) part.parameters[n] = v;
    }
    const cats = state.breadcrumbs ?? state.categoryPath ?? state.categories;
    if (Array.isArray(cats)) for (const c of cats) { const s = firstString(c?.name ?? c?.label ?? c); if (s) part.categoryHints.push(s); }
  }
  for (const [k, v] of Object.entries(table)) {
    if (/^(brand|manufacturer)$/i.test(k)) part.manufacturer ||= v;
    else if (/^(mfr\.? part no\.?|manufacturer part number|manufacturers? part no\.?|mfr part #|mpn)$/i.test(k)) part.mpn ||= v;
    else if (/^(rs stock no\.?|stock number|digi-key part number|mouser part no\.?|mouser #)$/i.test(k)) { if (!part.supplierPartNumber) part.supplierPartNumber = v; }
    else if (!(k in part.parameters)) part.parameters[k] = v;
  }
  const pack = html.match(/pack of (\d+)|(\d+)\s*(?:pcs|pieces)?\s*per (?:pack|reel|bag)/i);
  if (pack) part.qtyPerPack = parseInt(pack[1] ?? pack[2], 10);
  if (!part.description && !part.mpn) return null;
  return part;
}

/** Extract product links from a search-result page (href pattern supplied by the adapter). */
export function extractProductLinks(html: string, re: RegExp, base: string, limit = 5): string[] {
  const out: string[] = [];
  let m: RegExpExecArray | null;
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  while ((m = g.exec(html)) && out.length < limit) {
    const u = absoluteUrl(m[0].replace(/^href=["']/, '').replace(/["']$/, ''), base);
    if (u && !out.includes(u)) out.push(u);
  }
  return out;
}
