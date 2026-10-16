import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { testApp } from './helpers.js';
import { _setProviderImpl, classifyWithLlm, identifyImage, NoApiKeyError, normaliseCandidates, resolveProvider, testProvider } from '../ai/index.js';
import { asRecord, clamp01, extractJsonObject } from '../ai/json.js';
import { DEFAULT_PRICING, estimateCost, priceFor, pricingTable } from '../ai/pricing.js';
import { categoryLines, identifySystemPrompt } from '../ai/prompt.js';
import { supportsEffort } from '../ai/providers/anthropic.js';
import { deleteSetting, setSetting } from '../services/settings.js';
import { listCategories } from '../services/categories.js';
import { all } from '../db/index.js';

let t: Awaited<ReturnType<typeof testApp>>;
let png: Buffer;
beforeAll(async () => {
  t = await testApp();
  png = await sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 200, g: 30, b: 30 } } }).png().toBuffer();
});
afterAll(async () => { await t.close(); });
afterEach(() => {
  _setProviderImpl('anthropic', null); _setProviderImpl('google', null);
  for (const k of ['anthropic_api_key', 'google_ai_api_key', 'ai_default_provider', 'ai_pricing', 'ai_anthropic_model']) deleteSetting(t.ctx, k);
});

const SAMPLE = { candidates: [{ name: 'Resistor 10 kΩ 0603', category_path_guess: 'Electronics > Passives > Resistors', params_guess: { resistance: '10 kΩ', package: '0603' }, manufacturer_guess: null, mpn_guess: null, confidence: 0.8, search_terms: ['10k 0603 resistor'], notes: 'marking 103' }] };

describe('JSON extraction', () => {
  it('handles fences, prose, trailing commas and arrays', () => {
    expect(extractJsonObject('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJsonObject('Sure! Here is the JSON:\n{"a": [1, 2,], "b": {"c": "x",},}\nHope this helps.')).toEqual({ a: [1, 2], b: { c: 'x' } });
    expect(extractJsonObject('{"text": "a } brace inside \\" quotes", "n": 2}')).toEqual({ text: 'a } brace inside " quotes', n: 2 });
    expect(extractJsonObject('nothing here')).toBeNull();
    expect(extractJsonObject('')).toBeNull();
    expect(clamp01(85)).toBe(0.85);
    expect(clamp01('0.4')).toBe(0.4);
    expect(clamp01('x', 0.3)).toBe(0.3);
    expect(asRecord({ 'Thread Size': 'M3', empty: '', nested: { a: 1 } })).toEqual({ thread_size: 'M3', nested: '{"a":1}' });
  });
  it('normalises candidates against our categories', () => {
    const cats = listCategories(t.ctx.db);
    const res = normaliseCandidates({ candidates: [{ name: 'A', category_path_guess: 'resistors', confidence: 1.2, search_terms: 'a, b' }, { name: 'B', category: cats[0].code, confidence: '0.2' }, { title: 'C' }, { name: 'D' }, { name: 'E' }, { name: 'F' }, { name: 'G' }] }, cats);
    expect(res).toHaveLength(5);
    expect(res[0]).toMatchObject({ name: 'A', confidence: 1, search_terms: ['a', 'b'] });
    expect(res[0].category_path_guess.toLowerCase()).toMatch(/resistors/);
    expect(res.find((c) => c.name === 'B')!.category_path_guess).toBe(cats[0].path);
    expect(normaliseCandidates(null, cats)).toEqual([]);
    expect(normaliseCandidates([{ name: 'solo' }], cats)).toHaveLength(1);
  });
  it('prompt lists every category path', () => {
    const cats = listCategories(t.ctx.db);
    const sys = identifySystemPrompt(categoryLines(cats));
    for (const c of cats.slice(0, 20)) expect(sys).toContain(c.path);
    expect(sys).toMatch(/ONLY a JSON object/);
  });
});

describe('pricing', () => {
  it('matches exact ids and prefixes, honours ai_pricing override', () => {
    expect(priceFor(DEFAULT_PRICING, 'claude-sonnet-5-5')).toEqual({ input: 2, output: 10 });
    expect(priceFor(DEFAULT_PRICING, 'gemini-2.5-flash-preview-09-2025')).toEqual({ input: 0.3, output: 2.5 });
    expect(estimateCost(DEFAULT_PRICING, 'claude-sonnet-5-5', 1_000_000, 100_000)).toEqual({ cost: 3, known: true });
    expect(estimateCost(DEFAULT_PRICING, 'mystery-model', 10, 10)).toEqual({ cost: 0, known: false });
    setSetting(t.ctx, 'ai_pricing', JSON.stringify({ 'mystery-model': { input: 1, output: 1 }, bad: { input: 'x' } }));
    const tbl = pricingTable(t.ctx);
    expect(estimateCost(tbl, 'mystery-model', 500_000, 500_000).cost).toBe(1);
    expect(tbl.bad).toBeUndefined();
    expect(supportsEffort('claude-sonnet-5-5')).toBe(true);
    expect(supportsEffort('claude-haiku-4-5')).toBe(false);
  });
});

describe('provider resolution', () => {
  it('throws no_api_key with the alternative provider named', () => {
    expect(() => resolveProvider(t.ctx, 'anthropic')).toThrow(NoApiKeyError);
    setSetting(t.ctx, 'google_ai_api_key', 'g-key');
    try { resolveProvider(t.ctx, 'anthropic'); throw new Error('should have thrown'); } catch (e: any) {
      expect(e.status).toBe(409); expect(e.code).toBe('no_api_key'); expect(e.details).toEqual({ provider: 'anthropic', alternative: 'google' });
    }
    // unspecified provider falls over to the configured one
    expect(resolveProvider(t.ctx, null)).toMatchObject({ provider: 'google', model: 'gemini-2.5-flash' });
    setSetting(t.ctx, 'anthropic_api_key', 'a-key');
    setSetting(t.ctx, 'ai_anthropic_model', 'claude-opus-5-5');
    expect(resolveProvider(t.ctx, null)).toMatchObject({ provider: 'anthropic', model: 'claude-opus-5-5' });
  });
});

describe('POST /api/identify', () => {
  it('400 without an image, 409 without a key', async () => {
    expect((await t.api('POST', '/api/identify', {})).status).toBe(400);
    const r = await t.api('POST', '/api/identify', { image_base64: png.toString('base64'), provider: 'anthropic' });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: 'no_api_key', details: { provider: 'anthropic', alternative: null } });
  });

  it('runs the provider, parses candidates, stores the image token and records spend', async () => {
    setSetting(t.ctx, 'anthropic_api_key', 'sk-test');
    let got: any = null;
    _setProviderImpl('anthropic', async (req) => {
      got = req;
      return { text: '```json\n' + JSON.stringify(SAMPLE) + '\n```', model: 'claude-sonnet-5-5', inputTokens: 2000, outputTokens: 300, stopReason: 'end_turn' };
    });
    const before = all(t.ctx.db, 'SELECT * FROM ai_spend').length;
    const r = await t.api('POST', '/api/identify', { image_base64: `data:image/png;base64,${png.toString('base64')}`, hint: 'from a reel' });
    expect(r.status).toBe(200);
    expect(r.body.provider).toBe('anthropic');
    expect(r.body.model).toBe('claude-sonnet-5-5');
    expect(r.body.candidates).toHaveLength(1);
    expect(r.body.candidates[0]).toMatchObject({ name: 'Resistor 10 kΩ 0603', confidence: 0.8, params_guess: { resistance: '10 kΩ', package: '0603' } });
    expect(r.body.candidates[0].category_path_guess).toMatch(/Resistors/);
    expect(r.body.image_token).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(fs.existsSync(path.join(t.ctx.config.dataDir, 'identify', `${r.body.image_token}.jpg`))).toBe(true);
    expect(r.body.usage).toEqual({ input_tokens: 2000, output_tokens: 300, cost_usd: 0.007 }); // 2000*2 + 300*10 per 1M
    expect(got.imageJpeg).toBeInstanceOf(Buffer);
    expect(got.text).toContain('from a reel');
    expect(got.system).toContain('category_path_guess');
    const rows = all<any>(t.ctx.db, 'SELECT * FROM ai_spend ORDER BY at');
    expect(rows.length).toBe(before + 1);
    expect(rows.at(-1)).toMatchObject({ provider: 'anthropic', model: 'claude-sonnet-5-5', purpose: 'identify', input_tokens: 2000, output_tokens: 300, cost_usd: 0.007 });
    // the token can be adopted by an item
    const item = await t.api('POST', '/api/items', { name: 'From photo' });
    const img = await t.api('POST', `/api/items/${item.body.id}/image`, { image_token: r.body.image_token });
    expect(img.status).toBe(200);
    expect(img.body.image_path).toBeTruthy();
  });

  it('accepts multipart uploads and per-call provider selection', async () => {
    setSetting(t.ctx, 'google_ai_api_key', 'g-key');
    _setProviderImpl('google', async () => ({ text: JSON.stringify(SAMPLE), model: 'gemini-2.5-flash', inputTokens: 1000, outputTokens: 100, stopReason: 'STOP' }));
    const boundary = '----vitest';
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="provider"\r\n\r\ngoogle\r\n--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="x.png"\r\nContent-Type: image/png\r\n\r\n`),
      png,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const res = await t.app.inject({ method: 'POST', url: '/api/identify', payload: body, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } });
    expect(res.statusCode).toBe(200);
    const j = res.json();
    expect(j.provider).toBe('google');
    expect(j.usage.cost_usd).toBeCloseTo(0.00055);
  });

  it('identifyImage rejects empty buffers and surfaces provider errors', async () => {
    setSetting(t.ctx, 'anthropic_api_key', 'sk-test');
    await expect(identifyImage(t.ctx, Buffer.alloc(0))).rejects.toMatchObject({ status: 400 });
    _setProviderImpl('anthropic', async () => { throw new Error('Anthropic rejected the API key (401)'); });
    await expect(identifyImage(t.ctx, png)).rejects.toThrow(/rejected the API key/);
  });
});

describe('classify fallback and provider test', () => {
  it('classifyWithLlm is cached and constrained to known codes', async () => {
    expect(await classifyWithLlm(t.ctx, { description: 'x', categoryHints: [], parameters: {}, mpn: null, manufacturer: null })).toBeNull(); // no key
    setSetting(t.ctx, 'anthropic_api_key', 'sk-test');
    let calls = 0;
    _setProviderImpl('anthropic', async () => { calls++; return { text: '{"categoryCode":"res","params":{"resistance":"4.7 kΩ"},"package":"0805","confidence":0.9}', model: 'claude-sonnet-5-5', inputTokens: 500, outputTokens: 50, stopReason: 'end_turn' }; });
    const part = { description: 'Some mysterious 4K7 0805 thing', categoryHints: ['Misc'], parameters: {}, mpn: null, manufacturer: null };
    const a = await classifyWithLlm(t.ctx, part);
    expect(a).toMatchObject({ categoryCode: 'RES', via: 'llm', package: '0805', confidence: 0.9 });
    expect(a!.categoryId).toBeTruthy();
    const b = await classifyWithLlm(t.ctx, part);
    expect(b!.categoryCode).toBe('RES');
    expect(calls).toBe(1);
    _setProviderImpl('anthropic', async () => { calls++; return { text: '{"categoryCode":"NOPE","confidence":0.9}', model: 'claude-sonnet-5-5', inputTokens: 1, outputTokens: 1, stopReason: 'end_turn' }; });
    const c = await classifyWithLlm(t.ctx, { ...part, description: 'other' });
    expect(c!.categoryCode).toBeNull();
    // POST /api/classify uses the fallback when rules are weak
    _setProviderImpl('anthropic', async () => ({ text: '{"categoryCode":"MAG","params":{"grade":"N52"},"package":null,"confidence":0.85}', model: 'claude-sonnet-5-5', inputTokens: 1, outputTokens: 1, stopReason: 'end_turn' }));
    const r = await t.api('POST', '/api/classify', { part: { supplier: 'other', supplierPartNumber: '', description: 'Round disc 10x2 N52', categoryHints: [], parameters: {} } });
    expect(r.body).toMatchObject({ categoryCode: 'MAG', via: 'llm' });
  });

  it('testProvider reports model, ok and cost', async () => {
    expect(await testProvider(t.ctx, 'google')).toMatchObject({ ok: false, model: 'gemini-2.5-flash', cost_usd: 0 });
    setSetting(t.ctx, 'google_ai_api_key', 'g-key');
    _setProviderImpl('google', async (req) => { expect(req.text).toBe('Reply with OK'); return { text: 'OK', model: 'gemini-2.5-flash', inputTokens: 20, outputTokens: 2, stopReason: 'STOP' }; });
    const r = await testProvider(t.ctx, 'google');
    expect(r).toMatchObject({ ok: true, model: 'gemini-2.5-flash', reply: 'OK' });
    expect(r.cost_usd).toBeCloseTo(0.000011, 6);
    const viaRoute = await t.api('POST', '/api/settings/test/google');
    expect(viaRoute.body).toMatchObject({ ok: true, model: 'gemini-2.5-flash' });
  });
});
