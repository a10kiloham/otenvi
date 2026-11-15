/**
 * Model catalogues for the Settings → AI autocomplete: id, display name, context window and USD per
 * million tokens. OpenRouter publishes all of that (public endpoint, no key needed); Anthropic and
 * Google list models when a key is configured and prices come from the pricing table. Results are
 * cached in memory for an hour; a failed fetch falls back to the pricing table so the box always has
 * suggestions.
 */
import type { AiModelInfo, AiModelsResponse } from '@inventory/shared';
import type { Ctx } from '../context.js';
import { OPENROUTER_APP_HEADERS, OPENROUTER_BASE } from './providers/openrouter.js';
import { DEFAULT_PRICING, priceFor, pricingTable, type ModelPrice } from './pricing.js';

export type CatalogueProvider = 'anthropic' | 'google' | 'openrouter';
const TTL_MS = 3600_000;
const cache = new Map<string, { at: number; models: AiModelInfo[]; source: AiModelsResponse['source'] }>();
export function _clearModelCache(): void { cache.clear(); }

const perM = (perToken: unknown): number | null => { const n = Number(perToken); return Number.isFinite(n) && String(perToken) !== '' ? Math.round(n * 1e6 * 1e4) / 1e4 : null; };
const tablePrice = (table: Record<string, ModelPrice>, id: string) => { const p = priceFor(table, id); return { input_per_m: p?.input ?? null, output_per_m: p?.output ?? null }; };

async function openrouterModels(apiKey: string | null): Promise<AiModelInfo[]> {
  const headers: Record<string, string> = { ...OPENROUTER_APP_HEADERS };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  const res = await fetch(`${OPENROUTER_BASE}/models`, { headers, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`OpenRouter models ${res.status}`);
  const j: any = await res.json();
  const out: AiModelInfo[] = [];
  for (const m of j?.data ?? []) {
    if (typeof m?.id !== 'string' || m.id.endsWith(':batch')) continue; // batch variants are not chat endpoints
    const mods: string[] = m.architecture?.input_modalities ?? [];
    const outs: string[] = m.architecture?.output_modalities ?? ['text'];
    if (!outs.includes('text')) continue;
    out.push({
      id: m.id, name: m.name ?? m.id, context_length: m.context_length ?? m.top_provider?.context_length ?? null,
      input_per_m: perM(m.pricing?.prompt), output_per_m: perM(m.pricing?.completion), image_per_k: m.pricing?.image ? Math.round(Number(m.pricing.image) * 1e3 * 1e4) / 1e4 || null : null,
      vision: mods.includes('image'), created: typeof m.created === 'number' ? m.created : null,
    });
  }
  return out.sort((a, b) => (b.created ?? 0) - (a.created ?? 0) || a.id.localeCompare(b.id));
}

async function anthropicModels(apiKey: string, table: Record<string, ModelPrice>): Promise<AiModelInfo[]> {
  const res = await fetch('https://api.anthropic.com/v1/models?limit=100', { headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Anthropic models ${res.status}`);
  const j: any = await res.json();
  return (j?.data ?? []).filter((m: any) => typeof m?.id === 'string').map((m: any): AiModelInfo => ({ id: m.id, name: m.display_name ?? m.id, context_length: null, ...tablePrice(table, m.id), image_per_k: null, vision: true, created: m.created_at ? Math.floor(Date.parse(m.created_at) / 1000) : null }));
}

async function googleModels(apiKey: string, table: Record<string, ModelPrice>): Promise<AiModelInfo[]> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${encodeURIComponent(apiKey)}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Google models ${res.status}`);
  const j: any = await res.json();
  return (j?.models ?? [])
    .filter((m: any) => typeof m?.name === 'string' && (m.supportedGenerationMethods ?? []).includes('generateContent'))
    .map((m: any): AiModelInfo => { const id = String(m.name).replace(/^models\//, ''); return { id, name: m.displayName ?? id, context_length: m.inputTokenLimit ?? null, ...tablePrice(table, id), image_per_k: null, vision: /gemini/i.test(id), created: null }; })
    .sort((a: AiModelInfo, b: AiModelInfo) => b.id.localeCompare(a.id));
}

/** Pricing-table fallback: the ids we know prices for, filtered to the provider's family. */
function tableModels(provider: CatalogueProvider, table: Record<string, ModelPrice>): AiModelInfo[] {
  const re = provider === 'anthropic' ? /^claude-/ : provider === 'google' ? /^gemini-/ : /\//;
  return Object.entries(table).filter(([id]) => re.test(id)).map(([id, p]) => ({ id, name: id, context_length: null, input_per_m: p.input, output_per_m: p.output, image_per_k: null, vision: true, created: null }));
}

export async function listModels(ctx: Ctx, provider: CatalogueProvider, apiKey: string | null): Promise<AiModelsResponse> {
  const table = pricingTable(ctx);
  const hit = cache.get(provider);
  if (hit && Date.now() - hit.at < TTL_MS) return { provider, models: hit.models, source: hit.source, fetched_at: new Date(hit.at).toISOString() };
  let models: AiModelInfo[] = []; let source: AiModelsResponse['source'] = 'pricing-table'; let error: string | undefined;
  try {
    if (provider === 'openrouter') { models = await openrouterModels(apiKey); source = 'provider'; }
    else if (!apiKey) error = 'no API key configured — showing the models with known prices';
    else if (provider === 'anthropic') { models = await anthropicModels(apiKey, table); source = 'provider'; }
    else { models = await googleModels(apiKey, table); source = 'provider'; }
  } catch (e) { error = (e as Error).message; }
  if (!models.length) models = tableModels(provider, table);
  if (source === 'provider') cache.set(provider, { at: Date.now(), models, source });
  return { provider, models, source, fetched_at: new Date().toISOString(), error };
}

/** USD per million tokens for an OpenRouter model id from the cached catalogue (null when not loaded). */
export function openrouterPrice(model: string): ModelPrice | null {
  const m = cache.get('openrouter')?.models.find((x) => x.id === model);
  return m && m.input_per_m !== null && m.output_per_m !== null ? { input: m.input_per_m, output: m.output_per_m } : null;
}

void DEFAULT_PRICING;
