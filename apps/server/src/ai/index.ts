/**
 * AI entry points: photo identification, LLM classification fallback and provider tests. Every call
 * is costed with the pricing table and recorded via `recordSpend`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import type { Category, ClassifyResult, IdentifyCandidate, IdentifyResponse, NormalizedPart } from '@inventory/shared';
import type { Ctx } from '../context.js';
import { HttpError } from '../lib/errors.js';
import { getSetting } from '../services/settings.js';
import { recordSpend } from '../services/spend.js';
import { downscaleForAi } from '../services/images.js';
import { listCategories } from '../services/categories.js';
import { cached } from '../suppliers/cache.js';
import { estimateCost, pricingTable } from './pricing.js';
import { categoryLines, classifySystemPrompt, classifyUserText, identifySystemPrompt, identifyUserText } from './prompt.js';
import { asRecord, asString, asStringArray, clamp01, extractJsonObject } from './json.js';
import { anthropicComplete } from './providers/anthropic.js';
import { googleComplete } from './providers/google.js';
import type { CompleteFn, CompletionRequest, CompletionResult } from './providers/types.js';

export type ProviderId = 'anthropic' | 'google';
export const PROVIDERS: ProviderId[] = ['anthropic', 'google'];

const impls: Record<ProviderId, CompleteFn> = { anthropic: anthropicComplete, google: googleComplete };
/** test hook: swap a provider implementation */
export function _setProviderImpl(p: ProviderId, fn: CompleteFn | null): void { impls[p] = fn ?? (p === 'anthropic' ? anthropicComplete : googleComplete); }

export class NoApiKeyError extends HttpError {
  constructor(provider: ProviderId, alternative: ProviderId | null) {
    super(409, `No API key configured for ${provider}${alternative ? `; ${alternative} is configured — pass provider=${alternative}` : ''}`, 'no_api_key', { provider, alternative });
  }
}

export function providerKey(ctx: Ctx, p: ProviderId): string | null {
  return getSetting(ctx, p === 'anthropic' ? 'anthropic_api_key' : 'google_ai_api_key');
}
export function providerModel(ctx: Ctx, p: ProviderId): string {
  return getSetting(ctx, p === 'anthropic' ? 'ai_anthropic_model' : 'ai_google_model') || (p === 'anthropic' ? 'claude-sonnet-5-5' : 'gemini-2.5-flash');
}
export function configuredProviders(ctx: Ctx): ProviderId[] { return PROVIDERS.filter((p) => !!providerKey(ctx, p)); }
export function hasAnyAiKey(ctx: Ctx): boolean { return configuredProviders(ctx).length > 0; }

export function resolveProvider(ctx: Ctx, requested?: string | null): { provider: ProviderId; apiKey: string; model: string } {
  const def = (getSetting(ctx, 'ai_default_provider') as ProviderId) || 'anthropic';
  const want: ProviderId = requested === 'anthropic' || requested === 'google' ? requested : PROVIDERS.includes(def) ? def : 'anthropic';
  const key = providerKey(ctx, want);
  if (!key) {
    const alt = PROVIDERS.find((p) => p !== want && providerKey(ctx, p)) ?? null;
    // a default-provider request silently falls over to whichever provider has a key
    if (!requested && alt) return { provider: alt, apiKey: providerKey(ctx, alt)!, model: providerModel(ctx, alt) };
    throw new NoApiKeyError(want, alt);
  }
  return { provider: want, apiKey: key, model: providerModel(ctx, want) };
}

export interface RunResult { result: CompletionResult; cost_usd: number; provider: ProviderId; model: string }

export async function runCompletion(ctx: Ctx, provider: ProviderId, req: CompletionRequest, purpose: 'identify' | 'classify' | 'test'): Promise<RunResult> {
  const result = await impls[provider](req);
  const { cost, known } = estimateCost(pricingTable(ctx), result.model || req.model, result.inputTokens, result.outputTokens);
  if (!known) ctx.log.warn({ model: result.model }, 'no pricing entry for model; spend recorded as 0 (set the ai_pricing setting)');
  recordSpend(ctx.db, { provider, model: result.model || req.model, purpose, input_tokens: result.inputTokens, output_tokens: result.outputTokens, cost_usd: cost });
  return { result, cost_usd: cost, provider, model: result.model || req.model };
}

/* ---------- identify ---------- */

export const IDENTIFY_TOKEN_TTL_MS = 24 * 3600 * 1000;

export function newImageToken(): string { return randomBytes(18).toString('base64url').slice(0, 24); }

export function pruneIdentifyImages(ctx: Ctx, ttlMs = IDENTIFY_TOKEN_TTL_MS): number {
  const dir = path.join(ctx.config.dataDir, 'identify');
  let n = 0;
  try {
    for (const f of fs.readdirSync(dir)) {
      const full = path.join(dir, f);
      try { if (Date.now() - fs.statSync(full).mtimeMs > ttlMs) { fs.rmSync(full, { force: true }); n++; } } catch { /* ignore */ }
    }
  } catch { /* dir missing */ }
  return n;
}

function matchCategoryPath(guess: string | null, cats: Category[]): string {
  if (!guess) return '';
  const g = guess.trim().toLowerCase();
  const exact = cats.find((c) => c.path.toLowerCase() === g || c.code.toLowerCase() === g);
  if (exact) return exact.path;
  const tail = g.split(/\s*[>/›]\s*/).pop() ?? g;
  const byName = cats.find((c) => c.name.toLowerCase() === tail) ?? cats.find((c) => c.path.toLowerCase().endsWith(tail));
  return byName ? byName.path : guess;
}

export function normaliseCandidates(parsed: any, cats: Category[]): IdentifyCandidate[] {
  const list = Array.isArray(parsed?.candidates) ? parsed.candidates : Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' && ('name' in parsed) ? [parsed] : [];
  const out: IdentifyCandidate[] = [];
  for (const c of list.slice(0, 5)) {
    if (!c || typeof c !== 'object') continue;
    const name = asString(c.name) ?? asString(c.title);
    if (!name) continue;
    out.push({
      name,
      category_path_guess: matchCategoryPath(asString(c.category_path_guess ?? c.category ?? c.category_path), cats),
      params_guess: asRecord(c.params_guess ?? c.params),
      manufacturer_guess: asString(c.manufacturer_guess ?? c.manufacturer),
      mpn_guess: asString(c.mpn_guess ?? c.mpn),
      confidence: clamp01(c.confidence),
      search_terms: asStringArray(c.search_terms ?? c.searchTerms),
      notes: asString(c.notes) ?? '',
    });
  }
  return out.sort((a, b) => b.confidence - a.confidence);
}

export async function identifyImage(ctx: Ctx, image: Buffer, opts: { provider?: string | null; hint?: string | null } = {}): Promise<IdentifyResponse> {
  if (!image?.length) throw new HttpError(400, 'no image provided', 'bad_request');
  const { provider, apiKey, model } = resolveProvider(ctx, opts.provider);
  const jpeg = await downscaleForAi(image, 1600);
  pruneIdentifyImages(ctx);
  const token = newImageToken();
  const dir = path.join(ctx.config.dataDir, 'identify');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${token}.jpg`), jpeg);
  const cats = listCategories(ctx.db);
  const run = await runCompletion(ctx, provider, { apiKey, model, system: identifySystemPrompt(categoryLines(cats)), text: identifyUserText(opts.hint), imageJpeg: jpeg, maxTokens: 4096, effort: 'medium' }, 'identify');
  const parsed = extractJsonObject(run.result.text);
  const candidates = normaliseCandidates(parsed, cats);
  if (!candidates.length) ctx.log.warn({ provider, text: run.result.text.slice(0, 300) }, 'identify: no candidates parsed');
  return { provider, model: run.model, candidates, image_token: token, usage: { input_tokens: run.result.inputTokens, output_tokens: run.result.outputTokens, cost_usd: run.cost_usd } };
}

/* ---------- classify fallback ---------- */

export function classifyCacheKey(part: Pick<NormalizedPart, 'description' | 'categoryHints'>): string {
  return createHash('sha1').update([part.description ?? '', ...(part.categoryHints ?? [])].join('|').toLowerCase()).digest('hex');
}

/** LLM classification constrained to our category codes; cached 30 days by description+hints. Null when no key. */
export async function classifyWithLlm(ctx: Ctx, part: Pick<NormalizedPart, 'description' | 'categoryHints' | 'parameters' | 'mpn' | 'manufacturer'>, cats?: Category[]): Promise<ClassifyResult | null> {
  if (!hasAnyAiKey(ctx)) return null;
  const categories = cats ?? listCategories(ctx.db);
  const key = classifyCacheKey(part);
  const codes = new Set(categories.map((c) => c.code.toUpperCase()));
  const value = await cached(ctx.db, 'llm', 'classify', key, async () => {
    const { provider, apiKey, model } = resolveProvider(ctx, null);
    const run = await runCompletion(ctx, provider, { apiKey, model, system: classifySystemPrompt(categoryLines(categories)), text: classifyUserText(part), maxTokens: 1024, effort: 'low' }, 'classify');
    const j = extractJsonObject(run.result.text);
    if (!j) return null;
    let code = asString(j.categoryCode ?? j.category_code ?? j.category)?.toUpperCase() ?? null;
    if (code && !codes.has(code)) {
      const byPath = categories.find((c) => c.path.toLowerCase() === code!.toLowerCase() || c.name.toLowerCase() === code!.toLowerCase());
      code = byPath ? byPath.code : null;
    }
    return { categoryCode: code, params: asRecord(j.params), package: asString(j.package), confidence: clamp01(j.confidence, 0.6), via: 'llm' as const };
  });
  if (!value) return null;
  const cat = value.categoryCode ? categories.find((c) => c.code.toUpperCase() === value.categoryCode!.toUpperCase()) : undefined;
  return { ...value, categoryId: cat?.id ?? null, categoryPath: cat?.path ?? null };
}

/* ---------- settings test ---------- */

/** `ok` is typed optional only so callers may spread it after their own `ok`; it is always set. */
export async function testProvider(ctx: Ctx, provider: 'anthropic' | 'google'): Promise<{ model: string; ok?: boolean; cost_usd: number; reply?: string; error?: string }> {
  const key = providerKey(ctx, provider);
  const model = providerModel(ctx, provider);
  if (!key) return { model, ok: false, cost_usd: 0, error: `no ${provider} API key configured` };
  try {
    const run = await runCompletion(ctx, provider, { apiKey: key, model, system: 'You are a connectivity check.', text: 'Reply with OK', maxTokens: 16, effort: 'low', json: false, timeoutMs: 20_000 }, 'test');
    return { model: run.model, ok: /ok/i.test(run.result.text), cost_usd: run.cost_usd, reply: run.result.text.trim().slice(0, 40) };
  } catch (e) {
    return { model, ok: false, cost_usd: 0, error: (e as Error).message };
  }
}
