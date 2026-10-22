/**
 * Octopart via the Nexar GraphQL API — `api` mode only.
 *   token: POST https://identity.nexar.com/connect/token (client_credentials, scope supply.domain)
 *   query: POST https://api.nexar.com/graphql  { supSearchMpn(q, limit, country, currency) { results { part {...} } } }
 *
 * Scrape mode is `disabled` on purpose: octopart.com is a Cloudflare-protected single-page app whose
 * data arrives through the same authenticated GraphQL API; there is no server-rendered product
 * markup to parse, and scraping it violates Nexar's terms. Without keys the adapter reports
 * `disabled` and the orchestrator skips it.
 */
import type { NormalizedPart } from '@inventory/shared';
import { cached } from './cache.js';
import { toNumber } from './html.js';
import { AdapterUnavailable, emptyPart, scorePart, type AdapterEnv, type SupplierAdapter, type SupplierMode } from './types.js';

const TOKEN_URL = 'https://identity.nexar.com/connect/token';
const GQL_URL = 'https://api.nexar.com/graphql';
const tokenCache = new Map<string, { token: string; exp: number }>();

const PART_FIELDS = `mpn manufacturer { name } shortDescription octopartUrl category { name path } bestImage { url } bestDatasheet { url }
  specs { attribute { name } displayValue }
  sellers(authorizedOnly: true) { company { name } offers { sku clickUrl inventoryLevel moq packaging prices { quantity price currency } } }`;

export const QUERY_MPN = `query ($q: String!, $limit: Int!, $country: String!, $currency: String!) { supSearchMpn(q: $q, limit: $limit, country: $country, currency: $currency) { results { part { ${PART_FIELDS} } } } }`;
export const QUERY_KEYWORD = `query ($q: String!, $limit: Int!, $country: String!, $currency: String!) { supSearch(q: $q, limit: $limit, country: $country, currency: $currency) { results { part { ${PART_FIELDS} } } } }`;

export function partFromNexar(part: any, query: string, kind: 'mpn' | 'keyword', currency: string): NormalizedPart | null {
  if (!part?.mpn) return null;
  const p = emptyPart('octopart', String(part.mpn));
  p.mpn = part.mpn;
  p.manufacturer = part.manufacturer?.name ?? null;
  p.description = part.shortDescription ?? '';
  p.categoryHints = part.category?.path ? String(part.category.path).split('/').filter(Boolean) : part.category?.name ? [part.category.name] : [];
  for (const s of part.specs ?? []) { const n = s?.attribute?.name; const v = s?.displayValue; if (n && v && !(n in p.parameters)) p.parameters[n] = String(v); }
  p.imageUrl = part.bestImage?.url ?? null;
  p.datasheetUrl = part.bestDatasheet?.url ?? null;
  p.productUrl = part.octopartUrl ?? null;
  // best offer in our currency: lowest first-break price with stock
  let best: { price: number; qty: number; cur: string; stock: number | null; seller: string; packaging: string | null; breaks: Array<{ qty: number; price: number }> } | null = null;
  for (const s of part.sellers ?? []) for (const o of s.offers ?? []) {
    const prices = (o.prices ?? []).filter((x: any) => !currency || x.currency === currency).map((x: any) => ({ qty: toNumber(x.quantity) ?? 1, price: toNumber(x.price) ?? 0 })).filter((x: any) => x.price > 0).sort((a: any, b: any) => a.qty - b.qty);
    if (!prices.length) continue;
    const cand = { price: prices[0].price, qty: prices[0].qty, cur: currency || (o.prices[0]?.currency ?? 'USD'), stock: toNumber(o.inventoryLevel), seller: s.company?.name ?? '', packaging: o.packaging ?? null, breaks: prices };
    if (!best || (cand.stock ?? 0) > 0 && ((best.stock ?? 0) <= 0 || cand.price < best.price)) best = cand;
  }
  if (best) { p.unitPrice = best.price; p.currency = best.cur; p.stock = best.stock; p.packaging = best.packaging; p.priceBreaks = best.breaks; p.qtyPerPack = best.qty; }
  p.raw = { sellers: (part.sellers ?? []).map((s: any) => ({ name: s.company?.name, offers: (s.offers ?? []).map((o: any) => ({ sku: o.sku, url: o.clickUrl, stock: o.inventoryLevel })) })) };
  p.score = scorePart(p, query, kind);
  return p;
}

export function createOctopartAdapter(env: AdapterEnv): SupplierAdapter {
  const creds = () => ({ id: env.setting('nexar_client_id'), secret: env.setting('nexar_client_secret') });
  const mode = (): SupplierMode => { if (env.setting('supplier_enabled_octopart') === '0') return 'disabled'; const c = creds(); return c.id && c.secret ? 'api' : 'disabled'; };

  async function token(): Promise<string> {
    const { id, secret } = creds();
    if (!id || !secret) throw new AdapterUnavailable('Nexar keys missing');
    const hit = tokenCache.get(id);
    if (hit && hit.exp > Date.now() + 30_000) return hit.token;
    const r = await env.fetch(TOKEN_URL, { method: 'POST', noSpacing: true, headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret, scope: 'supply.domain' }).toString() });
    if (!r.ok) throw new Error(`Nexar token request failed (${r.status}): ${r.body.slice(0, 200)}`);
    const j = JSON.parse(r.body);
    tokenCache.set(id, { token: j.access_token, exp: Date.now() + (toNumber(j.expires_in) ?? 3600) * 1000 });
    return j.access_token;
  }
  async function gql(query: string, variables: Record<string, unknown>): Promise<any> {
    const t = await token();
    const r = await env.fetch(GQL_URL, { method: 'POST', noSpacing: true, headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ query, variables }) });
    if (!r.ok) throw new Error(`Nexar GraphQL failed (${r.status}): ${r.body.slice(0, 200)}`);
    const j = JSON.parse(r.body);
    if (j.errors?.length) throw new Error(`Nexar: ${j.errors.map((e: any) => e.message).join('; ')}`);
    return j.data;
  }
  async function search(q: string, kind: 'mpn' | 'keyword'): Promise<NormalizedPart[]> {
    if (mode() !== 'api') throw new AdapterUnavailable('Octopart needs Nexar client id/secret');
    const data = await cached(env.ctx.db, 'octopart', kind, q, () => gql(kind === 'mpn' ? QUERY_MPN : QUERY_KEYWORD, { q, limit: 8, country: env.country, currency: env.currency }), { fresh: env.fresh });
    const results = data?.supSearchMpn?.results ?? data?.supSearch?.results ?? [];
    const parts = results.map((r: any) => partFromNexar(r.part, q, kind, env.currency)).filter(Boolean) as NormalizedPart[];
    // RS Components cannot be scraped (Akamai), but Nexar lists RS offers with their stock numbers:
    // surface each RS offer as its own `rs` part so the card shows the RS number, price and link.
    const out: NormalizedPart[] = [];
    for (const p of parts) {
      out.push(p);
      for (const seller of ((p.raw as any)?.sellers ?? []) as Array<{ name?: string; offers?: Array<{ sku?: string; url?: string; stock?: unknown }> }>) {
        if (!/^rs\b|rs components|rs online|rs group|allied electronics/i.test(seller.name ?? '')) continue;
        for (const o of seller.offers ?? []) {
          if (!o.sku) continue;
          const sku = String(o.sku).replace(/^(\d{3})(\d{3,4})$/, '$1-$2');
          const rs: NormalizedPart = { ...p, supplier: 'rs', supplierPartNumber: sku, productUrl: o.url ?? `https://uk.rs-online.com/web/c/?searchTerm=${encodeURIComponent(sku)}`, stock: toNumber(o.stock), raw: { via: 'nexar', seller: seller.name }, score: sku.replace(/\D/g, '') === q.replace(/\D/g, '') ? 1 : Math.min(p.score, 0.85) };
          out.push(rs);
        }
      }
    }
    return out;
  }

  return {
    id: 'octopart',
    mode,
    looksLikeTheirPartNumber: () => 0,
    searchByPartNumber: (pn) => search(pn.trim(), 'mpn'),
    searchByKeyword: (q) => search(q.trim(), 'keyword'),
    async test() {
      if (mode() !== 'api') return { ok: false, error: 'Octopart is API-only; add Nexar client id + secret' };
      await token();
      const parts = await search('RC0603FR-0710KL', 'mpn');
      return { ok: true, sample: parts[0] ? `${parts[0].manufacturer} ${parts[0].mpn}` : 'token OK' };
    },
  };
}
