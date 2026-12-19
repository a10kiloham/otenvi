/**
 * Deterministic display names and primary values from category + params.
 *   Resistor 10 kΩ 1 W 1% 0603 thick film
 *   Socket head cap screw M3 × 10 mm A2 stainless (DIN 912)
 */
import { displayParam } from './params.js';
import { formatSI } from './units.js';
import { matchVariant, unionSchema } from './taxonomy.js';
import type { CategoryVariant, ParamDef } from './types.js';

export interface NameContext {
  categoryName?: string | null;
  noun?: string | null;
  nameTemplate?: string | null;
  schema?: ParamDef[] | null;
  params: Record<string, unknown>;
  manufacturer?: string | null;
  mpn?: string | null;
  package?: string | null;
  /** categories where the MPN is the real identity (semis, ICs, modules) */
  includeMpn?: boolean;
}

const LENGTH_KEYS = new Set(['length']);

/**
 * The name context for an item of a category that tells kinds apart: when the params make it one of
 * the category's variants (an LED in "Diodes & LEDs", a countersunk screw), that kind's noun and field
 * order apply. Use before `composeName` / `primaryValue` wherever a name is previewed.
 */
export function applyVariant<T extends NameContext>(ctx: T, variants: CategoryVariant[] | null | undefined): T {
  const v = matchVariant(variants, ctx.params);
  if (!v) return ctx;
  return { ...ctx, noun: v.noun ?? ctx.noun, includeMpn: v.mpnInName ?? ctx.includeMpn, schema: v.schema?.length ? unionSchema(v.schema, ctx.schema ?? []) : ctx.schema };
}

function val(key: string, ctx: NameContext, def?: ParamDef): string {
  return displayParam(key, ctx.params[key], def);
}

/** The ★ parameter: first schema entry with showOnLabel === 1 that has a value. */
export function primaryValue(ctx: NameContext): string | null {
  const schema = ctx.schema ?? [];
  const primaries = schema.filter((d) => d.showOnLabel === 1);
  // Fastener style: thread + length → "M3×10"
  const thread = ctx.params.thread;
  if (thread && primaries.some((d) => d.key === 'thread')) {
    const len = ctx.params.length;
    const lenDef = schema.find((d) => d.key === 'length');
    if (len !== undefined && len !== null && len !== '') {
      const l = displayParam('length', len, lenDef).replace(/\s*mm$/, '');
      return `${String(thread).toUpperCase()}×${l}`;
    }
    return String(thread).toUpperCase();
  }
  const parts: string[] = [];
  for (const d of primaries) {
    const v = val(d.key, ctx, d);
    if (v) parts.push(v);
    if (parts.length >= 2) break;
  }
  if (parts.length) return parts.join(' ');
  // fallbacks: first param with a value, mpn, package
  for (const d of schema) {
    const v = val(d.key, ctx, d);
    if (v) return v;
  }
  for (const [k, v] of Object.entries(ctx.params)) {
    if (v !== null && v !== undefined && v !== '') return displayParam(k, v);
  }
  return ctx.mpn ?? null;
}

/** Secondary label lines, ordered by showOnLabel 2 then 3. */
export function secondaryValues(ctx: NameContext, level: 2 | 3): string[] {
  const schema = ctx.schema ?? [];
  const out: string[] = [];
  for (const d of schema.filter((d) => d.showOnLabel === level)) {
    const v = val(d.key, ctx, d);
    if (v) out.push(v);
  }
  return out;
}

export function composeName(ctx: NameContext): string {
  const schema = ctx.schema ?? [];
  const noun = ctx.noun || ctx.categoryName || 'Item';
  if (ctx.nameTemplate) {
    const s = ctx.nameTemplate.replace(/\{(\w+)\}/g, (_m, k: string) => {
      if (k === 'noun') return noun;
      if (k === 'mpn') return ctx.mpn ?? '';
      if (k === 'manufacturer') return ctx.manufacturer ?? '';
      if (k === 'package') return ctx.package ?? '';
      return val(k, ctx, schema.find((d) => d.key === k));
    });
    return s.replace(/\s+/g, ' ').trim();
  }
  const parts: string[] = [noun];
  const used = new Set<string>();
  // fastener "M3 × 10 mm" grouping
  if (ctx.params.thread && schema.some((d) => d.key === 'thread' && d.inName)) {
    const lenDef = schema.find((d) => d.key === 'length');
    const l = ctx.params.length !== undefined && ctx.params.length !== null && ctx.params.length !== '' ? displayParam('length', ctx.params.length, lenDef) : '';
    parts.push(l ? `${String(ctx.params.thread).toUpperCase()} × ${l}` : String(ctx.params.thread).toUpperCase());
    used.add('thread'); used.add('length');
  }
  for (const d of schema) {
    if (!d.inName || used.has(d.key)) continue;
    const v = val(d.key, ctx, d);
    if (!v) continue;
    used.add(d.key);
    if (d.key === 'standard') parts.push(`(${v})`);
    else parts.push(v);
  }
  if (ctx.package && !used.has('package') && !parts.includes(ctx.package)) parts.push(ctx.package);
  if (schema.length === 0) {
    // no schema: use mpn/manufacturer and any params
    for (const [k, v] of Object.entries(ctx.params)) {
      const s = displayParam(k, v);
      if (s && !LENGTH_KEYS.has(k)) parts.push(s);
      if (parts.length > 6) break;
    }
  }
  if (ctx.mpn && !parts.includes(ctx.mpn) && (schema.length === 0 || parts.length <= 2 || ctx.includeMpn)) parts.push(ctx.mpn);
  return dropRepeatedNoun(parts).join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * The part after the noun often says the noun again ("Solder" + "solder wire", "Cable" + "USB cable").
 * Then the noun is left out and that part leads, with a capital: "Solder wire Sn63Pb37", not
 * "Solder solder wire Sn63Pb37".
 */
function dropRepeatedNoun(parts: string[]): string[] {
  const [noun, next, ...rest] = parts;
  if (!noun || !next) return parts;
  const esc = noun.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (!esc || !new RegExp(`(^|[^\\p{L}\\p{N}])${esc}([^\\p{L}\\p{N}]|$)`, 'iu').test(next)) return parts;
  return [next.charAt(0).toUpperCase() + next.slice(1), ...rest];
}

export { formatSI };
