import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { testApp } from './helpers.js';
import { _setProviderImpl } from '../ai/index.js';
import { deleteSetting, setSetting } from '../services/settings.js';
import { fitToBudget, newSweepState, SUMMARY_BUDGET, summaryTerms, sweepLabelSummaries, variantForSize } from '../services/labelSummary.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
afterAll(async () => { await t.close(); });
afterEach(() => { _setProviderImpl('anthropic', null); deleteSetting(t.ctx, 'anthropic_api_key'); });

const LONG = 'Makita drill, drill bits 1 to 10 mm, M3 to M6 screws, washers, cable ties, heat shrink, USB cables';
const SHORT = 'Makita drill, drill bits, screws, cable ties';

describe('label summary helpers', () => {
  it('splits, dedupes and trims to a budget on whole terms', () => {
    expect(summaryTerms(' a,  b ;A\nc. ')).toEqual(['a', 'b', 'c']);
    expect(fitToBudget('alpha, beta, gamma', 11)).toBe('alpha, beta');
    expect(fitToBudget('alpha, beta, gamma', 100)).toBe('alpha, beta, gamma');
    expect(variantForSize({ width_in: 4, height_in: 6, orientation: 'portrait' })).toBe('long');
    expect(variantForSize({ width_in: 4, height_in: 6, orientation: 'landscape' })).toBe('short');
    expect(variantForSize({ width_in: 3, height_in: 3, orientation: 'portrait' })).toBe('short');
  });
});

describe('container label contents text', () => {
  it('is written once for both sizes, used on the label, and rewritten after the contents change and settle', async () => {
    const box = (await t.api('POST', '/api/containers', { name: 'Summary box', kind: 'box' })).body;
    await t.api('POST', '/api/items', { name: 'Makita drill', container_id: box.id });
    await t.api('POST', '/api/items', { name: 'Drill bit 3', container_id: box.id });
    const zpl = async (size: string) => (await t.app.inject({ method: 'GET', url: `/api/labels/container/${box.id}.zpl?size=${size}` })).body;
    // no key: nothing generated, the plain list is printed
    const state = newSweepState();
    expect(await sweepLabelSummaries(t.ctx, state, { settleMs: 0 })).toEqual([]);
    expect((await t.api('GET', `/api/containers/${box.id}/label-summary`)).body).toEqual({ summary: null, fresh: false });

    setSetting(t.ctx, 'anthropic_api_key', 'sk-test');
    let calls = 0; let prompt = '';
    _setProviderImpl('anthropic', async (req) => { calls++; prompt = `${req.system}\n${req.text}`; return { text: JSON.stringify({ long: LONG, short: SHORT }), model: req.model, inputTokens: 300, outputTokens: 60, stopReason: 'end_turn' }; });
    // first sighting starts the settle clock; nothing is written until the contents have been stable
    expect(await sweepLabelSummaries(t.ctx, state, { now: 1000 })).not.toContain(box.id);
    expect(calls).toBe(0);
    await sweepLabelSummaries(t.ctx, state, { now: 1000 + 30_000, max: 100 });
    const s1 = (await t.api('GET', `/api/containers/${box.id}/label-summary`)).body;
    expect(s1.fresh).toBe(true);
    expect(s1.summary).toMatchObject({ long_text: LONG, short_text: SHORT });
    expect(prompt).toContain('Makita drill');
    expect(prompt).toContain(String(SUMMARY_BUDGET.long));
    expect(prompt).toContain(String(SUMMARY_BUDGET.short));
    // one stored result serves both sizes
    const before = calls;
    expect(await zpl('ls_4x6')).toContain('M3 to M6 screws');
    const small = await zpl('ls_3x3');
    expect(small).toContain('cable ties');
    expect(small).not.toContain('M3 to M6 screws');
    expect(calls).toBe(before);
    // unchanged contents: no further calls
    await sweepLabelSummaries(t.ctx, state, { now: 1000 + 90_000, max: 100 });
    expect(calls).toBe(before);

    // contents change → stale: label falls back to the plain list until the rewrite
    await t.api('POST', '/api/items', { name: 'Hex key set', container_id: box.id });
    expect((await t.api('GET', `/api/containers/${box.id}/label-summary`)).body.fresh).toBe(false);
    expect(await zpl('ls_4x6')).not.toContain('M3 to M6 screws');
    _setProviderImpl('anthropic', async (req) => { calls++; return { text: '{"long":"Makita drill, drill bits, hex keys","short":"drill, bits, hex keys"}', model: req.model, inputTokens: 1, outputTokens: 1, stopReason: 'end_turn' }; });
    await sweepLabelSummaries(t.ctx, state, { now: 200_000, max: 100 });
    await sweepLabelSummaries(t.ctx, state, { now: 230_000, max: 100 });
    expect(await zpl('ls_4x6')).toContain('hex keys');
    expect((await t.api('GET', `/api/containers/${box.id}/label-summary`)).body.fresh).toBe(true);
  });

  it('can be rewritten on demand, trims over-long text, and drops the text of an emptied container', async () => {
    setSetting(t.ctx, 'anthropic_api_key', 'sk-test');
    const box = (await t.api('POST', '/api/containers', { name: 'Demand box', kind: 'box' })).body;
    const it0 = (await t.api('POST', '/api/items', { name: 'Widget', container_id: box.id })).body;
    const many = Array.from({ length: 120 }, (_, i) => `thing number ${i}`).join(', ');
    _setProviderImpl('anthropic', async (req) => ({ text: JSON.stringify({ long: many, short: many }), model: req.model, inputTokens: 1, outputTokens: 1, stopReason: 'end_turn' }));
    const r = (await t.api('POST', `/api/containers/${box.id}/label-summary`)).body;
    expect(r.fresh).toBe(true);
    expect(r.summary.long_text.length).toBeLessThanOrEqual(SUMMARY_BUDGET.long);
    expect(r.summary.short_text.length).toBeLessThanOrEqual(SUMMARY_BUDGET.short);
    expect(r.summary.short_text.length).toBeLessThan(r.summary.long_text.length);
    await t.api('DELETE', `/api/items/${it0.id}`);
    expect((await t.api('POST', `/api/containers/${box.id}/label-summary`)).body.summary).toBeNull();
    expect((await t.api('GET', `/api/containers/${box.id}/label-summary`)).body.summary).toBeNull();
  });
});
