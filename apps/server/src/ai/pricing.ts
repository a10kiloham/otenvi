/**
 * USD per million tokens. Anthropic prices from the claude-api skill table (cached 2026-10-06);
 * Google prices from ai.google.dev/pricing (standard tier, ≤200k prompt). Override or extend via the
 * `ai_pricing` setting: JSON `{ "<model-id>": {"input": 2, "output": 10}, ... }`.
 * Lookup is exact-id first, then longest prefix match (so `gemini-2.5-flash-preview-xx` resolves).
 */
import type { Ctx } from '../context.js';
import { getSetting } from '../services/settings.js';

export interface ModelPrice { input: number; output: number }
export type PricingTable = Record<string, ModelPrice>;

export const DEFAULT_PRICING: PricingTable = {
  // Anthropic
  'claude-fable-5-1': { input: 10, output: 50 },
  'claude-fable-5': { input: 10, output: 50 },
  'claude-opus-5-5': { input: 4, output: 20 },
  'claude-opus-5': { input: 5, output: 25 },
  'claude-opus-4-8': { input: 5, output: 25 },
  'claude-opus-4-7': { input: 5, output: 25 },
  'claude-opus-4-6': { input: 5, output: 25 },
  'claude-sonnet-5-5': { input: 2, output: 10 },
  'claude-sonnet-5': { input: 2, output: 10 },
  'claude-sonnet-4-6': { input: 3, output: 15 },
  'claude-sonnet-4-5': { input: 3, output: 15 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5 },
  'claude-haiku-4-5': { input: 1, output: 5 },
  // Google
  'gemini-2.5-pro': { input: 1.25, output: 10 },
  'gemini-2.5-flash': { input: 0.3, output: 2.5 },
  'gemini-2.5-flash-lite': { input: 0.1, output: 0.4 },
  'gemini-2.0-flash': { input: 0.1, output: 0.4 },
  'gemini-2.0-flash-lite': { input: 0.075, output: 0.3 },
  'gemini-1.5-pro': { input: 1.25, output: 5 },
  'gemini-1.5-flash': { input: 0.075, output: 0.3 },
};

export function pricingTable(ctx: Ctx): PricingTable {
  const raw = getSetting(ctx, 'ai_pricing');
  if (!raw) return DEFAULT_PRICING;
  try {
    const over = JSON.parse(raw);
    const out: PricingTable = { ...DEFAULT_PRICING };
    for (const [k, v] of Object.entries(over ?? {})) {
      const o = v as any;
      if (o && typeof o.input === 'number' && typeof o.output === 'number') out[k] = { input: o.input, output: o.output };
    }
    return out;
  } catch { return DEFAULT_PRICING; }
}

export function priceFor(table: PricingTable, model: string): ModelPrice | null {
  if (table[model]) return table[model];
  let best: string | null = null;
  for (const k of Object.keys(table)) if (model.startsWith(k) && (!best || k.length > best.length)) best = k;
  return best ? table[best] : null;
}

/** Returns USD, rounded to 1e-6. Unknown models cost 0 (and the caller logs it). */
export function estimateCost(table: PricingTable, model: string, inputTokens: number, outputTokens: number): { cost: number; known: boolean } {
  const p = priceFor(table, model);
  if (!p) return { cost: 0, known: false };
  const cost = (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
  return { cost: Math.round(cost * 1_000_000) / 1_000_000, known: true };
}
