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
import { categoryLines, classifySystemPrompt, classifyUserText, detectSystemPrompt, detectUserText, identifySystemPrompt, identifyUserText, suggestNameSystemPrompt, suggestNameUserText } from './prompt.js';
import { asRecord, asString, asStringArray, clamp01, extractJsonObject } from './json.js';
import { anthropicComplete } from './providers/anthropic.js';
import { googleComplete } from './providers/google.js';
import { openrouterComplete } from './providers/openrouter.js';
import { openrouterPrice } from './models.js';
import type { CompleteFn, CompletionRequest, CompletionResult } from './providers/types.js';

export type ProviderId = 'anthropic' | 'google' | 'openrouter';
export const PROVIDERS: ProviderId[] = ['anthropic', 'google', 'openrouter'];
export const isProviderId = (p: unknown): p is ProviderId => typeof p === 'string' && (PROVIDERS as string[]).includes(p);
const DEFAULT_IMPLS: Record<ProviderId, CompleteFn> = { anthropic: anthropicComplete, google: googleComplete, openrouter: openrouterComplete };
const KEY_SETTING: Record<ProviderId, string> = { anthropic: 'anthropic_api_key', google: 'google_ai_api_key', openrouter: 'openrouter_api_key' };
const MODEL_SETTING: Record<ProviderId, string> = { anthropic: 'ai_anthropic_model', google: 'ai_google_model', openrouter: 'ai_openrouter_model' };
export const DEFAULT_MODEL: Record<ProviderId, string> = { anthropic: 'claude-sonnet-5-5', google: 'gemini-2.5-flash', openrouter: 'anthropic/claude-sonnet-5.5' };

const impls: Record<ProviderId, CompleteFn> = { ...DEFAULT_IMPLS };
/** test hook: swap a provider implementation */
export function _setProviderImpl(p: ProviderId, fn: CompleteFn | null): void { impls[p] = fn ?? DEFAULT_IMPLS[p]; }

export class NoApiKeyError extends HttpError {
  constructor(provider: ProviderId, alternative: ProviderId | null) {
    super(409, `No API key configured for ${provider}${alternative ? `; ${alternative} is configured — pass provider=${alternative}` : ''}`, 'no_api_key', { provider, alternative });
  }
}

export function providerKey(ctx: Ctx, p: ProviderId): string | null {
  return getSetting(ctx, KEY_SETTING[p]);
}
export function providerModel(ctx: Ctx, p: ProviderId): string {
  return getSetting(ctx, MODEL_SETTING[p]) || DEFAULT_MODEL[p];
}
export function configuredProviders(ctx: Ctx): ProviderId[] { return PROVIDERS.filter((p) => !!providerKey(ctx, p)); }
export function hasAnyAiKey(ctx: Ctx): boolean { return configuredProviders(ctx).length > 0; }

export function resolveProvider(ctx: Ctx, requested?: string | null): { provider: ProviderId; apiKey: string; model: string } {
  const def = (getSetting(ctx, 'ai_default_provider') as ProviderId) || 'anthropic';
  const want: ProviderId = isProviderId(requested) ? requested : PROVIDERS.includes(def) ? def : 'anthropic';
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
  const modelId = result.model || req.model;
  // provider-reported charge first (OpenRouter), then the OpenRouter catalogue, then the pricing table
  let cost: number; let known: boolean;
  const orPrice = provider === 'openrouter' ? openrouterPrice(modelId) ?? openrouterPrice(req.model) : null;
  if (typeof result.costUsd === 'number') { cost = Math.round(result.costUsd * 1e6) / 1e6; known = true; }
  else if (orPrice) { cost = Math.round((result.inputTokens * orPrice.input + result.outputTokens * orPrice.output)) / 1e6; known = true; }
  else ({ cost, known } = estimateCost(pricingTable(ctx), modelId, result.inputTokens, result.outputTokens));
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

/* ---------- everything in a container photo ---------- */

export interface DetectedCandidate { name: string; category: Category | null; params: Record<string, unknown>; manufacturer: string | null; mpn: string | null; quantity: number; confidence: number; notes: string }
export interface DetectResult { candidates: DetectedCandidate[]; provider: ProviderId; model: string; usage: { input_tokens: number; output_tokens: number; cost_usd: number } }

function categoryFor(guess: string | null, cats: Category[]): Category | null {
  if (!guess) return null;
  const pathStr = matchCategoryPath(guess, cats).toLowerCase();
  return cats.find((c) => c.path.toLowerCase() === pathStr) ?? null;
}

/** What every labelled zipper bag's name starts with. */
export const BAG_PREFIX = 'Zipper bag of ';

/**
 * A zipper bag with a label is a container in its own right, listed as one thing and named after the
 * label: "Hue" → "Zipper bag of Hue" (the user's naming rule). The label may arrive already dressed up
 * ("Zipper bag of Hue", "Hue Zip Bag"); only its own words are kept.
 */
export function bagName(label: string): string | null {
  let words = label.replace(/\s+/g, ' ').trim();
  words = words.replace(/^(?:a\s+)?(?:mesh\s+|clear\s+|plastic\s+)?(?:zip(?:per|ped)?(?:[- ]?(?:lock|loc))?|grip[- ]?seal)[- ]?(?:bag|pouch)\s+(?:of|labell?ed|marked|for|with|:)\s*/i, '').replace(/^['"“‘]+|['"”’]+$/g, '');
  if (/^(?:un-?labell?ed|unknown|unidentified|illegible|unreadable|no label|none|null|n\/a)\b/i.test(words)) return null; // not a label
  // "M3 nuts zip-lock bag" → "M3 nuts"; a label that simply ends in "bags" ("Vacuum bags") keeps its words
  words = words.replace(/[\s,;:.-]*\b(?:(?:mesh|clear)\s+)?(?:zip(?:per|ped)?(?:[- ]?(?:lock|loc))?|grip[- ]?seal|mesh)[- ]?(?:bags?|pouch(?:es)?)$/i, '').trim();
  return words ? `${BAG_PREFIX}${words}`.slice(0, 120) : null;
}

/** Clutter the model is told to leave out; dropped here too in case it lists it anyway: empty packaging
 *  ("Empty zip bag", "Antistatic bags (empty/used)") and a bag that is named only as unlabelled. */
function isClutter(name: string): boolean {
  if (/\bempty\b/i.test(name) && /\b(?:bags?|packets?|wrappers?|packaging)\b/i.test(name)) return true;
  return /^(?:un-?labell?ed|unidentified|unknown|unmarked)\b[^,()]*\bbags?$/i.test(name.trim());
}

/** The label when the model wrote it into the name instead of `bag_label`: "Mesh zip bag labeled 'POE Splitters'". */
function labelInName(name: string): string | null {
  const quoted = /\b(?:bag|pouch)\b[^'"“‘]*['"“‘]([A-Za-z0-9][^'"”’]{1,60})['"”’]\s*$/i.exec(name);
  if (quoted) return quoted[1]!;
  if (/^zip(?:per|ped)?[- ]?(?:bag|pouch) of \S/i.test(name)) return name; // already "Zipper bag of M3 nuts"
  return /\bzip(?:per)?[- ]?(?:lock |loc )?bag$/i.test(name) ? name : null; // "M3 nuts zip-lock bag", "Hue Zip Bag"
}

export function normaliseDetected(parsed: any, cats: Category[]): DetectedCandidate[] {
  const list = Array.isArray(parsed?.items) ? parsed.items : Array.isArray(parsed?.candidates) ? parsed.candidates : Array.isArray(parsed) ? parsed : [];
  const out: DetectedCandidate[] = [];
  const seen = new Set<string>();
  for (const c of list.slice(0, 60)) {
    if (!c || typeof c !== 'object') continue;
    const category = categoryFor(asString(c.category_path_guess ?? c.category ?? c.category_path), cats);
    // "use a category or best guess": an entry without a usable name falls back to its category name
    let name = asString(c.name) ?? asString(c.title) ?? category?.name ?? null;
    if (!name) continue;
    if (isClutter(name)) continue;
    const label = asString(c.bag_label) ?? labelInName(name.trim());
    if (label) name = bagName(label) ?? name;
    const key = name.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const q = Number(c.quantity);
    out.push({
      name: name.trim().slice(0, 120), category, params: asRecord(c.params_guess ?? c.params),
      manufacturer: asString(c.manufacturer_guess ?? c.manufacturer), mpn: asString(c.mpn_guess ?? c.mpn),
      quantity: Number.isFinite(q) && q > 0 ? Math.min(Math.round(q), 100000) : 1, confidence: clamp01(c.confidence, 0.5), notes: asString(c.notes) ?? '',
    });
  }
  return out;
}

/** List every distinct thing visible in a photo of a container. `existing` names are told to the model so repeat photos add only new things. */
export async function detectItems(ctx: Ctx, image: Buffer, opts: { provider?: string | null; hint?: string | null; containerName?: string | null; existing?: string[] } = {}): Promise<DetectResult> {
  if (!image?.length) throw new HttpError(400, 'no image provided', 'bad_request');
  const { provider, apiKey, model } = resolveProvider(ctx, opts.provider);
  const jpeg = await downscaleForAi(image, 2000);
  const cats = listCategories(ctx.db);
  const run = await runCompletion(ctx, provider, { apiKey, model, system: detectSystemPrompt(categoryLines(cats)), text: detectUserText(opts), imageJpeg: jpeg, maxTokens: 8192, effort: 'medium', timeoutMs: 120_000 }, 'identify');
  const candidates = normaliseDetected(extractJsonObject(run.result.text), cats);
  if (!candidates.length) ctx.log.warn({ provider, text: run.result.text.slice(0, 300) }, 'detect: no items parsed');
  return { candidates, provider, model: run.model, usage: { input_tokens: run.result.inputTokens, output_tokens: run.result.outputTokens, cost_usd: run.cost_usd } };
}

/* ---------- name suggestion from all photos of one item ---------- */

export async function suggestNameFromPhotos(ctx: Ctx, item: { name: string; category_path?: string | null; manufacturer?: string | null; mpn?: string | null; notes?: string | null }, images: Buffer[], opts: { provider?: string | null } = {}): Promise<{ suggested_name: string | null; reason: string; confidence: number; category_path_guess: string | null; provider: ProviderId; model: string; usage: { input_tokens: number; output_tokens: number; cost_usd: number } }> {
  if (!images.length) throw new HttpError(400, 'this item has no photos yet', 'no_photos');
  const { provider, apiKey, model } = resolveProvider(ctx, opts.provider);
  const cats = listCategories(ctx.db);
  const run = await runCompletion(ctx, provider, { apiKey, model, system: suggestNameSystemPrompt(categoryLines(cats)), text: suggestNameUserText(item, images.length), images, maxTokens: 1024, effort: 'low' }, 'identify');
  const j = extractJsonObject(run.result.text) ?? {};
  const name = asString(j.suggested_name ?? j.name)?.trim().slice(0, 160) || null;
  const guess = asString(j.category_path_guess ?? j.category);
  return {
    suggested_name: name, reason: asString(j.reason) ?? '', confidence: clamp01(j.confidence, name ? 0.5 : 0),
    category_path_guess: guess ? categoryFor(guess, cats)?.path ?? null : null,
    provider, model: run.model, usage: { input_tokens: run.result.inputTokens, output_tokens: run.result.outputTokens, cost_usd: run.cost_usd },
  };
}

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
export async function testProvider(ctx: Ctx, provider: ProviderId): Promise<{ model: string; ok?: boolean; cost_usd: number; reply?: string; error?: string }> {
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
