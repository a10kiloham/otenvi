import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { testApp } from './helpers.js';
import { _setProviderImpl, resolveProvider, runCompletion, testProvider } from '../ai/index.js';
import { openrouterComplete } from '../ai/providers/openrouter.js';
import { _clearModelCache, listModels } from '../ai/models.js';
import { deleteSetting, setSetting } from '../services/settings.js';
import { all } from '../db/index.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
afterAll(async () => { await t.close(); });
afterEach(() => {
  vi.unstubAllGlobals();
  _clearModelCache();
  _setProviderImpl('openrouter', null);
  for (const k of ['anthropic_api_key', 'google_ai_api_key', 'openrouter_api_key', 'ai_default_provider', 'ai_openrouter_model']) deleteSetting(t.ctx, k);
});

const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('OpenRouter provider', () => {
  it('posts an OpenAI-style chat completion with the image as a data URL and returns text, tokens and cost', async () => {
    let captured: any = null;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      captured = { url, init, body: JSON.parse(String(init.body)) };
      return jsonRes({ id: 'gen-1', model: 'anthropic/claude-sonnet-5.5', choices: [{ message: { role: 'assistant', content: '{"ok":true}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1200, completion_tokens: 30, cost: 0.0027 } });
    });
    const r = await openrouterComplete({ apiKey: 'sk-or-test', model: 'anthropic/claude-sonnet-5.5', system: 'sys', text: 'hello', imageJpeg: Buffer.from('jpegbytes'), maxTokens: 512, effort: 'low' });
    expect(captured.url).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(captured.init.headers.authorization).toBe('Bearer sk-or-test');
    expect(captured.body.model).toBe('anthropic/claude-sonnet-5.5');
    expect(captured.body.messages[0]).toEqual({ role: 'system', content: 'sys' });
    expect(captured.body.messages[1].content[0].image_url.url.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(captured.body.messages[1].content[1]).toEqual({ type: 'text', text: 'hello' });
    expect(captured.body.usage).toEqual({ include: true });
    expect(captured.body.reasoning).toEqual({ effort: 'low' });
    expect(r).toEqual({ text: '{"ok":true}', model: 'anthropic/claude-sonnet-5.5', inputTokens: 1200, outputTokens: 30, stopReason: 'stop', costUsd: 0.0027 });
  });

  it('maps OpenRouter errors to readable messages', async () => {
    vi.stubGlobal('fetch', async () => jsonRes({ error: { message: 'bad key', code: 401 } }, 401));
    await expect(openrouterComplete({ apiKey: 'x', model: 'm', system: 's', text: 't' })).rejects.toThrow(/rejected the API key/);
    vi.stubGlobal('fetch', async () => jsonRes({ error: { message: 'no credits', code: 402 } }, 402));
    await expect(openrouterComplete({ apiKey: 'x', model: 'm', system: 's', text: 't' })).rejects.toThrow(/insufficient credits/);
    // OpenRouter can answer 200 with an error object
    vi.stubGlobal('fetch', async () => jsonRes({ error: { message: 'model gone', code: 404 } }, 200));
    await expect(openrouterComplete({ apiKey: 'x', model: 'm', system: 's', text: 't' })).rejects.toThrow(/unknown model/);
  });

  it('is a first-class provider: key + model settings, default fallover, provider-reported cost recorded', async () => {
    setSetting(t.ctx, 'openrouter_api_key', 'sk-or-1');
    const r = resolveProvider(t.ctx, null); // default anthropic has no key → falls over to the configured provider
    expect(r.provider).toBe('openrouter');
    expect(r.model).toBe('anthropic/claude-sonnet-5.5');
    setSetting(t.ctx, 'ai_openrouter_model', 'openai/gpt-5');
    expect(resolveProvider(t.ctx, 'openrouter').model).toBe('openai/gpt-5');
    _setProviderImpl('openrouter', async (req) => ({ text: 'OK', model: req.model, inputTokens: 10, outputTokens: 2, stopReason: 'stop', costUsd: 0.000123 }));
    const run = await runCompletion(t.ctx, 'openrouter', { apiKey: 'k', model: 'openai/gpt-5', system: 's', text: 't' }, 'test');
    expect(run.cost_usd).toBe(0.000123);
    const row = all<any>(t.ctx.db, "SELECT provider, model, cost_usd FROM ai_spend WHERE provider = 'openrouter' ORDER BY rowid DESC LIMIT 1")[0];
    expect(row).toMatchObject({ provider: 'openrouter', model: 'openai/gpt-5', cost_usd: 0.000123 });
    const tp = await testProvider(t.ctx, 'openrouter');
    expect(tp.ok).toBe(true);
    const viaRoute = (await t.api('POST', '/api/settings/test/openrouter')).body;
    expect(viaRoute.ok).toBe(true);
    expect((await t.api('GET', '/api/settings')).body.settings.some((s: any) => s.key === 'openrouter_api_key' && s.is_secret)).toBe(true);
  });
});

describe('model catalogue', () => {
  it('lists OpenRouter models with prices per million tokens, dropping batch variants', async () => {
    vi.stubGlobal('fetch', async () => jsonRes({ data: [
      { id: 'anthropic/claude-sonnet-5.5', name: 'Anthropic: Claude Sonnet 5.5', created: 2, context_length: 1000000, architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] }, pricing: { prompt: '0.000002', completion: '0.00001' } },
      { id: 'anthropic/claude-sonnet-5.5:batch', name: 'batch', created: 2, context_length: 1000000, architecture: { input_modalities: ['text'], output_modalities: ['text'] }, pricing: { prompt: '0.000001', completion: '0.000005' } },
      { id: 'some/free-model:free', name: 'Free', created: 1, context_length: 32000, architecture: { input_modalities: ['text'], output_modalities: ['text'] }, pricing: { prompt: '0', completion: '0' } },
    ] }));
    const r = await listModels(t.ctx, 'openrouter', null);
    expect(r.source).toBe('provider');
    expect(r.models.map((m) => m.id)).toEqual(['anthropic/claude-sonnet-5.5', 'some/free-model:free']);
    expect(r.models[0]).toMatchObject({ input_per_m: 2, output_per_m: 10, context_length: 1000000, vision: true });
    expect(r.models[1]).toMatchObject({ input_per_m: 0, output_per_m: 0, vision: false });
    // cached: a second call does not hit the network
    vi.stubGlobal('fetch', async () => { throw new Error('should not fetch'); });
    expect((await listModels(t.ctx, 'openrouter', null)).models).toHaveLength(2);
  });

  it('falls back to the pricing table without a key (Anthropic/Google) or when the provider is unreachable', async () => {
    vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
    const a = await listModels(t.ctx, 'anthropic', null);
    expect(a.source).toBe('pricing-table');
    expect(a.error).toMatch(/no API key/);
    expect(a.models.some((m) => m.id === 'claude-sonnet-5-5' && m.input_per_m === 2 && m.output_per_m === 10)).toBe(true);
    expect(a.models.every((m) => m.id.startsWith('claude-'))).toBe(true);
    const o = await listModels(t.ctx, 'openrouter', null);
    expect(o.source).toBe('pricing-table');
    expect(o.error).toMatch(/offline/);
    const viaRoute = await t.api('GET', '/api/ai/models/google');
    expect(viaRoute.status).toBe(200);
    expect(viaRoute.body.models.every((m: any) => m.id.startsWith('gemini-'))).toBe(true);
    expect((await t.api('GET', '/api/ai/models/nope')).status).toBe(400);
  });

  it('lists Anthropic models from the API with table prices when a key is set', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      expect(url).toContain('api.anthropic.com/v1/models');
      return jsonRes({ data: [{ id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5', created_at: '2026-01-01T00:00:00Z' }, { id: 'claude-mystery-9', display_name: 'Mystery' }] });
    });
    const r = await listModels(t.ctx, 'anthropic', 'sk-ant');
    expect(r.source).toBe('provider');
    expect(r.models[0]).toMatchObject({ id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', input_per_m: 2, output_per_m: 10 });
    expect(r.models[1]).toMatchObject({ id: 'claude-mystery-9', input_per_m: null, output_per_m: null });
  });
});
