import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NormalizedPart } from '@inventory/shared';
import { testApp } from './helpers.js';
import { detect, digikeyPnScore, lcscScore, looksLikeMpn, mouserPnScore, rsStockScore } from '../suppliers/heuristics.js';
import { partFromDetail, partFromJlc, partFromTscircuit, createLcscAdapter } from '../suppliers/lcsc.js';
import { parseRsProductPage } from '../suppliers/rs.js';
import { partsFromDkProduct } from '../suppliers/digikey.js';
import { partFromMouserApi } from '../suppliers/mouser.js';
import { partFromNexar } from '../suppliers/octopart.js';
import { cached, cacheKey, NEGATIVE_TTL_MS, POSITIVE_TTL_MS } from '../suppliers/cache.js';
import { _resetQueues, curlArgs, DEFAULT_USER_AGENT, enqueue, looksBlocked, makeSupplierFetch, type FetchResult } from '../suppliers/http.js';
import { cooldownUntil } from '../suppliers/status.js';
import { mergeParts } from '../suppliers/merge.js';
import { _resetImageRegistry, originalImageUrl, proxiedImageUrl } from '../suppliers/images.js';
import { _setAdaptersForTests, lookup, lookupStream, planTasks, supplierStatuses, type Adapters } from '../suppliers/index.js';
import { emptyPart, type AdapterEnv, type SupplierAdapter } from '../suppliers/types.js';
import { hashUrl } from '../services/images.js';
import { setSetting } from '../services/settings.js';
import { all } from '../db/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (n: string) => fs.readFileSync(path.join(here, '..', 'suppliers', '__fixtures__', n), 'utf8');

const ok = (body: string, url = 'https://example.test/', status = 200): FetchResult => ({ status, headers: {}, body, buffer: Buffer.from(body), ok: status >= 200 && status < 300, blocked: false, url, via: 'fetch' });

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
afterAll(async () => { await t.close(); });
afterEach(() => { _setAdaptersForTests(null); _resetQueues(); _resetImageRegistry(); });

describe('part-number heuristics', () => {
  it('routes RS stock numbers', () => {
    expect(detect('123-4567')).toMatchObject({ kind: 'supplier-pn', supplier: 'rs', value: '123-4567' });
    expect(detect('7079428')).toMatchObject({ kind: 'supplier-pn', supplier: 'rs', value: '707-9428' });
    expect(rsStockScore('707-9428')).toBe(1);
  });
  it('routes Digi-Key, LCSC and Mouser part numbers', () => {
    expect(detect('296-1234-1-ND')).toMatchObject({ kind: 'supplier-pn', supplier: 'digikey', value: '296-1234-1-ND' });
    expect(digikeyPnScore('311-10.0KHRCT-ND')).toBe(1);
    expect(detect('C14663')).toMatchObject({ kind: 'supplier-pn', supplier: 'lcsc', value: 'C14663' });
    expect(lcscScore('c14663')).toBe(1);
    expect(detect('71-RC0603FR-0710KL')).toMatchObject({ kind: 'supplier-pn', supplier: 'mouser' });
    expect(mouserPnScore('123-4567')).toBe(0); // that is RS
  });
  it('parses ECIA 2D bag codes and routes supplier PN + MPN', () => {
    const raw = '[)>\u001e06\u001dP311-10.0KHRCT-ND\u001d1PRC0603FR-0710KL\u001dQ100\u001d30P311-10.0KHRCT-ND\u001d1K12345678\u001d4LCN\u001e\u0004';
    const d = detect(raw);
    expect(d.kind).toBe('ecia-2d');
    expect(d.supplier).toBe('digikey');
    expect(d.value).toBe('311-10.0KHRCT-ND');
    expect(d.mpn).toBe('RC0603FR-0710KL');
    expect(d.quantity).toBe(100);
  });
  it('tells MPNs from keywords and values', () => {
    expect(detect('RC0603FR-0710KL')).toMatchObject({ kind: 'mpn' });
    expect(detect('10k resistor 0603')).toMatchObject({ kind: 'keyword' });
    expect(looksLikeMpn('100nF')).toBe(false);
    expect(looksLikeMpn('STM32F103C8T6')).toBe(true);
    expect(detect('https://www.lcsc.com/product-detail/C14663.html')).toMatchObject({ kind: 'url', supplier: 'lcsc', value: 'C14663' });
    expect(detect('https://otenvi.example.com/q/ABC12')).toMatchObject({ kind: 'inventory-url', shortCode: 'ABC12' });
  });
});

describe('LCSC adapter parsing', () => {
  it('maps the detail endpoint record', () => {
    const j = JSON.parse(fixture('lcsc-detail-C14663.json'));
    const p = partFromDetail(j.result, 'C14663')!;
    expect(p.supplier).toBe('lcsc');
    expect(p.supplierPartNumber).toBe('C14663');
    expect(p.mpn).toBe('CC0603KRX7R9BB104');
    expect(p.manufacturer).toBe('YAGEO');
    expect(p.categoryHints).toEqual(['Passives', 'Capacitors', 'Ceramic Capacitors']);
    expect(p.parameters.Capacitance).toBe('100nF');
    expect(p.parameters.Package).toBe('0603');
    expect(p.currency).toBe('USD');
    expect(p.unitPrice).toBeCloseTo(0.0081);
    expect(p.priceBreaks!.length).toBeGreaterThan(1);
    expect(p.stock).toBe(863900);
    expect(p.imageUrl).toMatch(/^https:\/\/assets\.lcsc\.com/);
    expect(p.datasheetUrl).toMatch(/\.pdf/);
    expect(p.productUrl).toBe('https://www.lcsc.com/product-detail/C14663.html');
    expect(p.score).toBeGreaterThanOrEqual(1.0); // exact PN + image + params
  });
  it('maps JLCPCB search rows and tscircuit rows', () => {
    const j = JSON.parse(fixture('jlc-search-CC0603KRX7R9BB104.json'));
    const p = partFromJlc(j.data.componentPageInfo.list[0], 'CC0603KRX7R9BB104', 'mpn')!;
    expect(p.supplierPartNumber).toBe('C14663');
    expect(p.mpn).toBe('CC0603KRX7R9BB104');
    expect(p.parameters.Capacitance).toBe('100nF');
    expect(p.priceBreaks![0]).toEqual({ qty: 1, price: 0.0076 });
    expect(p.score).toBeGreaterThanOrEqual(0.9);
    const ts = JSON.parse(fixture('tscircuit-search-10k-0603.json'));
    const q = partFromTscircuit(ts.components[0], '10k 0603', 'keyword')!;
    expect(q.supplierPartNumber).toBe('C577211');
    expect(q.parameters.Package).toBe('1206');
    expect(q.unitPrice).toBeCloseTo(0.1598);
    const ladder = partFromTscircuit({ lcsc: 17414, mfr: 'X', description: '', price: '1-999:0.0034,1000-4999:0.0029,5000-:0.0024' }, 'x', 'keyword')!;
    expect(ladder.priceBreaks).toEqual([{ qty: 1, price: 0.0034 }, { qty: 1000, price: 0.0029 }, { qty: 5000, price: 0.0024 }]);
  });
  it('uses detail endpoint for C-codes and enriches search hits (fake fetch)', async () => {
    const calls: string[] = [];
    const env: AdapterEnv = {
      ctx: t.ctx, setting: () => null, country: 'GB', currency: 'GBP', fresh: true,
      fetch: async (url) => {
        calls.push(url);
        if (url.includes('/product/detail')) return ok(fixture('lcsc-detail-C14663.json'));
        if (url.includes('jlcpcb.com')) return ok(fixture('jlc-search-CC0603KRX7R9BB104.json'));
        return ok('{}', url, 500);
      },
    };
    const a = createLcscAdapter(env);
    expect(a.mode()).toBe('scrape');
    const byCode = await a.searchByPartNumber('C14663');
    expect(byCode).toHaveLength(1);
    expect(calls.filter((u) => u.includes('detail'))).toHaveLength(1);
    const byMpn = await a.searchByPartNumber('CC0603KRX7R9BB104');
    expect(byMpn[0].parameters['Temperature Coefficient']).toBe('X7R'); // enriched via detail
    expect(byMpn[0].manufacturer).toBe('YAGEO');
  });
});

describe('RS / Digi-Key / Mouser / Nexar parsers', () => {
  it('parses an RS product page (JSON-LD + spec table)', () => {
    const url = 'https://uk.rs-online.com/web/p/multilayer-ceramic-capacitors-mlcc/7079428/';
    const p = parseRsProductPage(fixture('rs-product-synthetic-7079428.html'), url, '707-9428')!;
    expect(p.supplier).toBe('rs');
    expect(p.supplierPartNumber).toBe('707-9428');
    expect(p.mpn).toBe('GRM188R71H104KA93D');
    expect(p.manufacturer).toBe('Murata');
    expect(p.currency).toBe('GBP');
    expect(p.unitPrice).toBeCloseTo(0.079);
    expect(p.parameters['Capacitance']).toBe('100nF');
    expect(p.parameters['Mounting Type']).toBe('Surface Mount');
    expect(p.qtyPerPack).toBe(50);
    expect(p.imageUrl).toMatch(/assets\.rs-online\.com/);
    expect(p.score).toBeGreaterThanOrEqual(1);
  });
  it('maps a Digi-Key v4 product with variations', () => {
    const prod = { ManufacturerProductNumber: 'RC0603FR-0710KL', Manufacturer: { Name: 'YAGEO' }, Description: { ProductDescription: 'RES 10K OHM 1% 1/10W 0603' }, PhotoUrl: 'https://mm.digikey.com/x.jpg', DatasheetUrl: 'https://x/ds.pdf', ProductUrl: 'https://www.digikey.co.uk/en/products/detail/x', QuantityAvailable: 5000,
      Category: { Name: 'Resistors', ChildCategories: [{ Name: 'Chip Resistor - Surface Mount' }] }, Parameters: [{ ParameterText: 'Resistance', ValueText: '10 kOhms' }, { ParameterText: 'Package / Case', ValueText: '0603 (1608 Metric)' }],
      ProductVariations: [{ DigiKeyProductNumber: '311-10.0KHRCT-ND', PackageType: { Name: 'Cut Tape (CT)' }, StandardPricing: [{ BreakQuantity: 1, UnitPrice: 0.1 }, { BreakQuantity: 10, UnitPrice: 0.02 }], QuantityAvailableforPackageType: 5000 }, { DigiKeyProductNumber: '311-10.0KHRTR-ND', PackageType: { Name: 'Tape & Reel (TR)' }, StandardPricing: [{ BreakQuantity: 5000, UnitPrice: 0.002 }] }] };
    const parts = partsFromDkProduct(prod, '311-10.0KHRCT-ND', 'pn');
    expect(parts).toHaveLength(2);
    expect(parts[0]).toMatchObject({ supplier: 'digikey', supplierPartNumber: '311-10.0KHRCT-ND', mpn: 'RC0603FR-0710KL', manufacturer: 'YAGEO', packaging: 'Cut Tape (CT)', unitPrice: 0.1, currency: 'GBP' });
    expect(parts[0].categoryHints).toEqual(['Resistors', 'Chip Resistor - Surface Mount']);
    expect(parts[0].score).toBeGreaterThan(parts[1].score);
  });
  it('maps Mouser and Nexar records', () => {
    const m = partFromMouserApi({ MouserPartNumber: '71-RC0603FR-0710KL', ManufacturerPartNumber: 'RC0603FR-0710KL', Manufacturer: 'YAGEO', Description: 'Thick Film Resistors - SMD 10K OHM 1%', Category: 'Thick Film Resistors - SMD', ImagePath: 'https://www.mouser.com/images/x.jpg', PriceBreaks: [{ Quantity: 1, Price: '£0.09', Currency: 'GBP' }], ProductAttributes: [{ AttributeName: 'Resistance', AttributeValue: '10 kOhms' }], AvailabilityInStock: '12345', Min: '1' }, '71-RC0603FR-0710KL', 'pn')!;
    expect(m).toMatchObject({ supplier: 'mouser', mpn: 'RC0603FR-0710KL', unitPrice: 0.09, currency: 'GBP', stock: 12345 });
    expect(m.parameters.Resistance).toBe('10 kOhms');
    const n = partFromNexar({ mpn: 'RC0603FR-0710KL', manufacturer: { name: 'Yageo' }, shortDescription: 'Res 10k', category: { path: '/electronic-parts/passive-components/resistors' }, specs: [{ attribute: { name: 'Resistance' }, displayValue: '10kΩ' }], bestImage: { url: 'https://o/x.jpg' }, sellers: [{ company: { name: 'Digi-Key' }, offers: [{ sku: '311-10', inventoryLevel: 100, prices: [{ quantity: 1, price: 0.12, currency: 'GBP' }, { quantity: 1, price: 0.15, currency: 'USD' }] }] }] }, 'RC0603FR-0710KL', 'mpn', 'GBP')!;
    expect(n).toMatchObject({ supplier: 'octopart', unitPrice: 0.12, currency: 'GBP', stock: 100 });
    expect(n.categoryHints).toEqual(['electronic-parts', 'passive-components', 'resistors']);
  });
});

describe('cache', () => {
  it('serves positive results for 30 days and empty results for 24 h; fresh bypasses', async () => {
    let n = 0;
    const v1 = await cached(t.ctx.db, 'lcsc', 'unit', 'Q1', async () => { n++; return [{ a: 1 }]; });
    const v2 = await cached(t.ctx.db, 'lcsc', 'unit', ' q1 ', async () => { n++; return [{ a: 2 }]; });
    expect(v1).toEqual(v2);
    expect(n).toBe(1);
    const row = all<any>(t.ctx.db, 'SELECT * FROM supplier_cache WHERE key = ?', cacheKey('lcsc', 'unit', 'Q1'))[0];
    expect(new Date(row.expires_at).getTime() - Date.now()).toBeGreaterThan(POSITIVE_TTL_MS - 60_000);
    await cached(t.ctx.db, 'lcsc', 'unit', 'empty', async () => []);
    const neg = all<any>(t.ctx.db, 'SELECT * FROM supplier_cache WHERE key = ?', cacheKey('lcsc', 'unit', 'empty'))[0];
    expect(new Date(neg.expires_at).getTime() - Date.now()).toBeLessThanOrEqual(NEGATIVE_TTL_MS);
    await cached(t.ctx.db, 'lcsc', 'unit', 'Q1', async () => { n++; return [{ a: 3 }]; }, { fresh: true });
    expect(n).toBe(2);
  });
});

describe('http layer', () => {
  it('detects blocks and cools the supplier down for 10 minutes', async () => {
    expect(looksBlocked(403, '')).toBe(true);
    expect(looksBlocked(429, '')).toBe(true);
    expect(looksBlocked(200, '<html><head><title>Just a moment...</title></head><body>cf_chl_opt</body></html>')).toBe(true);
    expect(looksBlocked(200, '<html><title>Product</title></html>')).toBe(false);
    const f = makeSupplierFetch(t.ctx, 'mouser', async (url) => ({ ...ok('<title>Access Denied</title>', url, 403), ok: false, blocked: true }));
    const r = await f('https://www.mouser.co.uk/x');
    expect(r.blocked).toBe(true);
    const cd = cooldownUntil(t.ctx.db, 'mouser');
    expect(cd).not.toBeNull();
    expect(new Date(cd!).getTime() - Date.now()).toBeGreaterThan(9 * 60_000);
    expect(supplierStatuses(t.ctx).find((s) => s.id === 'mouser')!.cooldown_until).toBe(cd);
    const res = await t.api('POST', '/api/suppliers/mouser/reset');
    expect(res.status).toBe(200);
    expect(cooldownUntil(t.ctx.db, 'mouser')).toBeNull();
  });
  it('drives curl-impersonate when a binary exists and parses its headers/body/status', async () => {
    const dir = fs.mkdtempSync(path.join(t.ctx.config.dataDir, 'curl-'));
    const bin = path.join(dir, 'curl_chrome116');
    // fake binary: records argv + stdin, emits a redirect header block, a final header block, a body and the -w status
    fs.writeFileSync(bin, `#!/bin/sh\nprintf '%s\\n' "$@" > "${dir}/args"\ncat > "${dir}/stdin"\nprintf 'HTTP/2 301\\r\\nlocation: https://x/\\r\\n\\r\\nHTTP/2 200\\r\\ncontent-type: text/html; charset=utf-8\\r\\nserver: fake\\r\\n\\r\\n<html><title>Prod</title>body</html>200'\n`, { mode: 0o755 });
    const { _setCurlBinary, fetchImpersonated } = await import('../suppliers/http.js');
    _setCurlBinary(bin);
    try {
      const r = await fetchImpersonated('https://example.test/p?x=1', { method: 'POST', body: '{"k":1}', headers: { 'content-type': 'application/json' } });
      expect(r.via).toBe('curl-impersonate');
      expect(r.status).toBe(200);
      expect(r.ok).toBe(true);
      expect(r.blocked).toBe(false);
      expect(r.headers['content-type']).toBe('text/html; charset=utf-8');
      expect(r.headers.location).toBeUndefined(); // only the final block is kept
      expect(r.body).toBe('<html><title>Prod</title>body</html>');
      const args = fs.readFileSync(path.join(dir, 'args'), 'utf8').split('\n');
      expect(args).toContain('--location'); expect(args).toContain('--include'); expect(args).toContain('-X'); expect(args).toContain('POST'); expect(args).toContain('--data-binary'); expect(args).toContain('@-');
      expect(args).toContain('content-type: application/json');
      // legacy binary: explicit Chrome 116 TLS flags and our own complete header set, user agent from the default
      expect(args).toContain('--ciphers'); expect(args).not.toContain('--impersonate');
      expect(args).toContain(`user-agent: ${DEFAULT_USER_AGENT}`);
      expect(args.filter((a) => a.startsWith('accept:'))).toHaveLength(1);
      expect(args.at(-2)).toBe('https://example.test/p?x=1');
      expect(fs.readFileSync(path.join(dir, 'stdin'), 'utf8')).toBe('{"k":1}');
      fs.writeFileSync(bin, `#!/bin/sh\ncat >/dev/null\nprintf 'HTTP/2 403\\r\\nserver: AkamaiGHost\\r\\n\\r\\n<HTML><HEAD><TITLE>Access Denied</TITLE></HEAD></HTML>403'\n`, { mode: 0o755 });
      const b = await fetchImpersonated('https://example.test/');
      expect(b.status).toBe(403); expect(b.blocked).toBe(true); expect(b.ok).toBe(false);
    } finally { _setCurlBinary(undefined); fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('builds curl argv so a caller header replaces the profile default (one Accept, never two)', () => {
    const lexi = { binary: '/x/curl-impersonate', impersonate: true, profiles: ['chrome131', 'chrome150', 'firefox147'] };
    const a = curlArgs(lexi, 'https://api.nexar.com/graphql', { method: 'POST', body: '{}', headers: { Accept: 'application/json', 'content-type': 'application/json' } });
    expect(a.slice(0, 2)).toEqual(['--impersonate', 'chrome150']); // newest chrome by default
    expect(a.filter((x) => /^accept:/i.test(x))).toEqual(['accept: application/json']);
    expect(a).toContain(`user-agent: ${DEFAULT_USER_AGENT}`);
    expect(a).toContain('sec-ch-ua: "Not_A Brand";v="24", "Chromium";v="153", "Google Chrome";v="153"');
    expect(a).not.toContain('--ciphers');
    expect(a.at(-1)).toBe('https://api.nexar.com/graphql');
    expect(curlArgs(lexi, 'https://x/', { tlsProfile: 'firefox147' })[1]).toBe('firefox147');
    expect(curlArgs(lexi, 'https://x/', { tlsProfile: 'nope' })[1]).toBe('chrome150'); // unknown profile → default
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';
    const b = curlArgs(lexi, 'https://x/', { userAgent: ua });
    expect(b).toContain(`user-agent: ${ua}`);
    expect(b.find((x) => x.startsWith('sec-ch-ua:'))).toContain('v="142"');
  });

  it('spaces calls per supplier', async () => {
    const times: number[] = [];
    await Promise.all([1, 2, 3].map(() => enqueue('spacing-test', async () => { times.push(Date.now()); }, 60)));
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(55);
    expect(times[2] - times[1]).toBeGreaterThanOrEqual(55);
  });
});

/* ---------- orchestrator with fake adapters ---------- */

function fakeAdapter(id: SupplierAdapter['id'], impl: { pn?: (q: string) => Promise<NormalizedPart[]>; kw?: (q: string) => Promise<NormalizedPart[]>; mode?: 'api' | 'scrape' | 'disabled' }): SupplierAdapter {
  return {
    id, mode: () => impl.mode ?? 'scrape', looksLikeTheirPartNumber: () => 0,
    searchByPartNumber: impl.pn ?? (async () => []), searchByKeyword: impl.kw ?? impl.pn ?? (async () => []),
    test: async () => ({ ok: true }),
  };
}
function part(supplier: SupplierAdapter['id'], spn: string, mpn: string, mfr: string, extra: Partial<NormalizedPart> = {}): NormalizedPart {
  return { ...emptyPart(supplier, spn), mpn, manufacturer: mfr, description: `${mpn} from ${supplier}`, score: 0.9, ...extra };
}
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakeSet(over: Partial<Record<SupplierAdapter['id'], SupplierAdapter>> = {}): Adapters {
  return {
    lcsc: over.lcsc ?? fakeAdapter('lcsc', { pn: async (q) => [part('lcsc', 'C14663', 'CC0603KRX7R9BB104', 'YAGEO', { imageUrl: 'https://assets.lcsc.com/a.jpg', parameters: { Capacitance: '100nF', Package: '0603' }, categoryHints: ['Capacitors', 'Ceramic Capacitors'], score: q === 'C14663' ? 1 : 0.9 })] }),
    rs: over.rs ?? fakeAdapter('rs', { pn: async () => { await delay(30); return [part('rs', '707-9428', 'cc0603krx7r9bb104', 'Yageo Group', { unitPrice: 0.05, currency: 'GBP' })]; } }),
    digikey: over.digikey ?? fakeAdapter('digikey', { pn: async () => { throw new Error('boom'); } }),
    mouser: over.mouser ?? fakeAdapter('mouser', { mode: 'disabled' }),
    octopart: over.octopart ?? fakeAdapter('octopart', { mode: 'disabled' }),
  };
}

describe('orchestrator', () => {
  it('plans tasks from the detection', () => {
    const a = fakeSet();
    expect(planTasks(detect('C14663'), a, ['lcsc', 'rs']).map((x) => [x.adapter.id, x.kind])).toEqual([['lcsc', 'pn']]);
    // RS stock numbers also go to Octopart (RS is Akamai-blocked; Nexar indexes RS SKUs)
    expect(planTasks(detect('707-9428'), a, ['lcsc', 'rs', 'octopart']).map((x) => [x.adapter.id, x.kind, x.value])).toEqual([['rs', 'pn', '707-9428'], ['octopart', 'keyword', '707-9428']]);
    expect(planTasks(detect('RC0603FR-0710KL'), a, ['lcsc', 'rs']).map((x) => [x.adapter.id, x.kind])).toEqual([['lcsc', 'mpn'], ['rs', 'mpn']]);
    const ecia = planTasks(detect('[)>\u001e06\u001dP311-10.0KHRCT-ND\u001d1PRC0603FR-0710KL\u001d30P311-10.0KHRCT-ND\u001e\u0004'), a, ['lcsc', 'rs', 'digikey']);
    expect(ecia.map((x) => [x.adapter.id, x.kind, x.value])).toEqual([['digikey', 'pn', '311-10.0KHRCT-ND'], ['lcsc', 'mpn', 'RC0603FR-0710KL'], ['rs', 'mpn', 'RC0603FR-0710KL']]);
  });

  it('merges by MPN+manufacturer, dedupes, rewrites images, reports errors, orders events', async () => {
    const events: string[] = [];
    let done: any = null;
    for await (const ev of lookupStream(t.ctx, 'CC0603KRX7R9BB104', null, { adapters: fakeSet(), llm: false })) {
      events.push(ev.event);
      if (ev.event === 'done') done = ev.data;
    }
    expect(events[0]).toBe('detected');
    expect(events.at(-1)).toBe('done');
    expect(events.filter((e) => e === 'card').length).toBeGreaterThanOrEqual(1);
    expect(events).toContain('error');
    expect(done.errors).toEqual([{ supplier: 'digikey', error: 'boom' }]);
    expect(done.cards).toHaveLength(1); // lcsc + rs merged (case-insensitive MPN, "Yageo Group" ≈ "YAGEO")
    const card = done.cards[0];
    expect(card.parts.map((p: NormalizedPart) => p.supplier).sort()).toEqual(['lcsc', 'rs']);
    expect(card.imageUrl).toBe(`/api/img/${hashUrl('https://assets.lcsc.com/a.jpg')}`);
    expect(card.parts.find((p: NormalizedPart) => p.supplier === 'lcsc').imageUrl).toMatch(/^\/api\/img\/[0-9a-f]{40}$/);
    expect(originalImageUrl(t.ctx, hashUrl('https://assets.lcsc.com/a.jpg'))).toBe('https://assets.lcsc.com/a.jpg');
    expect(card.classified.categoryCode).toBe('CAP');
    expect(card.classified.categoryPath).toBeTruthy();
    expect(card.classified.params.capacitance).toBe('100nF');
    expect(done.googleUrl).toMatch(/^https:\/\/www\.google\.com\/search\?q=CC0603KRX7R9BB104/);
    expect(done.detected).toEqual({ kind: 'mpn', supplier: undefined, value: 'CC0603KRX7R9BB104' });
  });

  it('runs a second phase on the MPN revealed by a supplier PN lookup', async () => {
    const seen: string[] = [];
    const a = fakeSet({ rs: fakeAdapter('rs', { pn: async (q) => { seen.push(q); return [part('rs', '707-9428', 'CC0603KRX7R9BB104', 'Yageo')]; } }) });
    const res = await lookup(t.ctx, 'C14663', null, { adapters: a, llm: false });
    expect(seen).toEqual(['CC0603KRX7R9BB104']);
    expect(res.cards).toHaveLength(1);
    expect(res.cards[0].parts).toHaveLength(2);
    expect(res.cards[0].bestScore).toBeGreaterThanOrEqual(1);
  });

  it('skips suppliers in cooldown with an error event and respects the per-adapter timeout', async () => {
    const a = fakeSet({ rs: fakeAdapter('rs', { pn: () => new Promise(() => { /* never resolves */ }) }) });
    const { markCooldown } = await import('../suppliers/status.js');
    markCooldown(t.ctx.db, 'lcsc', 60_000, 'test');
    const events: any[] = [];
    const gen = lookupStream(t.ctx, 'CC0603KRX7R9BB104', null, { adapters: a, llm: false });
    // only consume up to the cooldown error so the test does not wait the 8 s adapter timeout
    for await (const ev of gen) { events.push(ev); if (ev.event === 'error') break; }
    await gen.return(undefined as any);
    expect(events[1]).toEqual({ event: 'error', data: { supplier: 'lcsc', error: expect.stringMatching(/cooling down/) } });
    const { clearCooldown } = await import('../suppliers/status.js');
    clearCooldown(t.ctx.db, 'lcsc');
  });

  it('reports a supplier that got blocked mid-task as an error, not a success', async () => {
    const { markCooldown, clearCooldown } = await import('../suppliers/status.js');
    const a = fakeSet({ rs: fakeAdapter('rs', { pn: async () => { markCooldown(t.ctx.db, 'rs', 60_000, 'blocked (403) at uk.rs-online.com'); return []; } }) });
    const res = await lookup(t.ctx, 'CC0603KRX7R9BB104', null, { adapters: a, llm: false });
    expect(res.errors).toEqual(expect.arrayContaining([{ supplier: 'rs', error: expect.stringMatching(/blocked \(403\).*cooling down until/) }]));
    expect(res.cards).toHaveLength(1); // lcsc still answered
    expect(supplierStatuses(t.ctx).find((s) => s.id === 'rs')!.cooldown_until).not.toBeNull();
    clearCooldown(t.ctx.db, 'rs');
  });

  it('merge helper keeps manufacturer-less parts with the right card', () => {
    const cards = mergeParts([part('lcsc', 'C1', 'ABC-123', 'Vishay'), { ...part('rs', '111-2222', 'ABC123', ''), manufacturer: null }, part('mouser', '78-ABC-123', 'ABC-123', 'Vishay Intertechnology'), part('digikey', 'X-ND', 'XYZ', 'Other')]);
    expect(cards).toHaveLength(2);
    expect(cards[0].parts).toHaveLength(3);
    expect(cards[0].manufacturer).toBe('Vishay');
  });
});

describe('routes', () => {
  it('GET /api/suppliers/status lists all adapters with derived modes', async () => {
    const r = await t.api('GET', '/api/suppliers/status');
    expect(r.status).toBe(200);
    const byId = Object.fromEntries(r.body.map((s: any) => [s.id, s]));
    expect(Object.keys(byId).sort()).toEqual(['digikey', 'lcsc', 'mouser', 'octopart', 'rs']);
    expect(byId.lcsc.mode).toBe('scrape');
    expect(byId.octopart.mode).toBe('disabled'); // API-only, no keys
    setSetting(t.ctx, 'mouser_api_key', 'test-key');
    expect((await t.api('GET', '/api/suppliers/status')).body.find((s: any) => s.id === 'mouser').mode).toBe('api');
    setSetting(t.ctx, 'supplier_enabled_mouser', '0');
    expect((await t.api('GET', '/api/suppliers/status')).body.find((s: any) => s.id === 'mouser').mode).toBe('disabled');
    const { deleteSetting } = await import('../services/settings.js');
    deleteSetting(t.ctx, 'mouser_api_key'); deleteSetting(t.ctx, 'supplier_enabled_mouser');
  });

  it('POST /api/lookup and the SSE stream use the same pipeline', async () => {
    _setAdaptersForTests(() => fakeSet());
    const r = await t.api('POST', '/api/lookup', { query: 'C14663' });
    expect(r.status).toBe(200);
    expect(r.body.cards).toHaveLength(1);
    expect(r.body.cards[0].parts[0].supplierPartNumber).toBe('C14663');
    const res = await t.app.inject({ method: 'GET', url: '/api/lookup/stream?q=C14663' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/event-stream/);
    expect(res.headers['cache-control']).toMatch(/no-cache/);
    expect(res.headers['x-accel-buffering']).toBe('no');
    const evs = [...res.body.matchAll(/^event: (\w+)\ndata: (.*)$/gm)].map((m) => ({ event: m[1], data: JSON.parse(m[2]) }));
    expect(evs[0].event).toBe('detected');
    expect(evs[0].data).toMatchObject({ kind: 'supplier-pn', supplier: 'lcsc', value: 'C14663' });
    expect(evs.some((e) => e.event === 'card')).toBe(true);
    expect(evs.at(-1)!.event).toBe('done');
    expect(evs.at(-1)!.data.cards).toHaveLength(1);
    expect((await t.api('GET', '/api/lookup/stream')).status).toBe(400);
  });

  it('GET /api/img/:hash 404s for unknown hashes', async () => {
    const r = await t.api('GET', `/api/img/${'0'.repeat(40)}`);
    expect(r.status).toBe(404);
    expect((await t.api('GET', '/api/img/not-a-hash')).status).toBe(404);
    expect(proxiedImageUrl(t.ctx, 'data:image/png;base64,xx')).toBeNull();
  });

  it('POST /api/barcode/parse and /api/classify', async () => {
    const b = await t.api('POST', '/api/barcode/parse', { raw: '7079428' });
    expect(b.body).toMatchObject({ kind: 'rs-stock', supplierPN: '707-9428', detected: { supplier: 'rs' } });
    const c = await t.api('POST', '/api/classify', { part: { supplier: 'lcsc', supplierPartNumber: 'C1', description: '10kΩ 0603 Thick Film Resistor ±1%', categoryHints: ['Resistors', 'Chip Resistor - Surface Mount'], parameters: { Resistance: '10kΩ', Tolerance: '±1%' } }, llm: false });
    expect(c.status).toBe(200);
    expect(c.body.categoryCode).toBe('RES');
    expect(c.body.via).toBe('rules');
    expect(c.body.params.resistance).toBe('10kΩ');
    expect(c.body.categoryId).toBeTruthy();
    expect((await t.api('POST', '/api/classify', {})).status).toBe(400);
  });

  it('POST /api/items/:id/refresh-suppliers upserts fresh prices', async () => {
    _setAdaptersForTests(() => fakeSet());
    const created = await t.api('POST', '/api/items', { name: 'Test cap', mpn: 'CC0603KRX7R9BB104', manufacturer: 'YAGEO', quantity: 10 });
    expect(created.status).toBe(201);
    const r = await t.api('POST', `/api/items/${created.body.id}/refresh-suppliers`);
    expect(r.status).toBe(200);
    expect(r.body.map((s: any) => s.supplier).sort()).toEqual(['lcsc', 'rs']);
    expect(r.body.find((s: any) => s.supplier === 'rs')).toMatchObject({ supplier_part_number: '707-9428', unit_price: 0.05, currency: 'GBP' });
    // second run refreshes the stored supplier PNs instead of searching by MPN
    const again = await t.api('POST', `/api/items/${created.body.id}/refresh-suppliers`);
    expect(again.body).toHaveLength(2);
    expect((await t.api('POST', '/api/items/nope/refresh-suppliers')).status).toBe(404);
  });
});
