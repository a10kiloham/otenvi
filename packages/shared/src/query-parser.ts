/**
 * Natural query parser: "10k 0603 1% x50", "M3x10 socket cap A2", "100n 50V X7R",
 * "schottky 40V 1A", "C14663", "I-7KD3M".
 *
 * Produces canonical parametric keys + category hints + leftover text. Used by search, by
 * "Add manually" in the app and by the guided entry form.
 */
import { parseEngineering, parseFraction } from './units.js';
import { KNOWN_PACKAGES, TAXONOMY_SEED, buildSynonymMap, buildVariantSynonymMap, flattenSeed, type VariantSynonymMap } from './taxonomy.js';
import type { ParsedQuery } from './types.js';
import { normaliseShortCode, shortCodeFromUrl } from './ids.js';

const DEFAULT_SYNONYMS = buildSynonymMap(flattenSeed(TAXONOMY_SEED).map((r) => ({ code: r.seed.code, name: r.seed.name, synonyms: r.seed.synonyms })));

const DEFAULT_VARIANT_SYNONYMS = buildVariantSynonymMap(flattenSeed(TAXONOMY_SEED).map((r) => ({ code: r.seed.code, variants: r.seed.variants })));

export interface ParseOptions {
  synonyms?: Map<string, string[]>;
  /** phrases that also say which kind within a category ("socket cap" → head: socket cap) */
  variantSynonyms?: VariantSynonymMap;
  /** key the bare prefixless numbers should default to (e.g. when a category is already chosen) */
  defaultKey?: string;
}

const UNIT_WORDS = new Set(['ohm', 'ohms', 'mhz', 'khz', 'awg', 'volt', 'volts', 'amp', 'amps', 'watt', 'watts', 'mm', 'cm', 'm', 'g', 'kg']);
const THREAD_RE = /^(M\d+(?:\.\d+)?)(?:[x×*](\d+(?:\.\d+)?))?(?:[x×*](\d+(?:\.\d+)?))?$/i; // M3, M3x10, M3x0.5x10
const IMPERIAL_THREAD_RE = /^(#\d{1,2}|\d\/\d{1,2}|\d{1,2}\/\d{1,2}"?)-(\d{2})(?:[x×*](\d+(?:\.\d+)?|\d\/\d))?$/; // #6-32, 1/4-20, 1/4-20x1
const QTY_RE = /^(?:x|×|qty|q)(\d+)$/i;
const DIM_RE = /^(\d+(?:\.\d+)?)[x×*](\d+(?:\.\d+)?)(?:[x×*](\d+(?:\.\d+)?))?(mm)?$/i; // 8x22x7, 10x3, 6x6x4.3mm
const PERCENT_RE = /^(\d+(?:\.\d+)?)%$/;
const CODE_RE = /^(?:I|C)-[0-9A-Z]{5,6}$/i;
const LCSC_RE = /^C\d{3,8}$/i;
const DIGIKEY_RE = /^[\w.\-\/]+-(?:ND|CT|TR|DKR)$/i;
const RS_RE = /^\d{3}-?\d{3,4}$/;

export function parseQuery(input: string, opts: ParseOptions = {}): ParsedQuery {
  const synonyms = opts.synonyms ?? DEFAULT_SYNONYMS;
  const variantSynonyms = opts.variantSynonyms ?? (opts.synonyms ? new Map() : DEFAULT_VARIANT_SYNONYMS);
  const out: ParsedQuery = { original: input, params: {}, textParams: {}, packages: [], categoryCodes: [], categoryWords: [], quantity: null, text: [], codeHints: [] };
  const raw = input.trim();
  if (!raw) return out;

  const url = shortCodeFromUrl(raw);
  if (url) { out.codeHints.push(url); return out; }

  // normalise: unify multiplication signs, collapse whitespace, keep quotes for inches
  const tokens = raw.replace(/\s+/g, ' ').split(' ').filter(Boolean);

  // multi-word synonym detection (up to 3 words)
  const lower = tokens.map((t) => t.toLowerCase().replace(/[,;]+$/, ''));
  const consumed = new Array<boolean>(tokens.length).fill(false);
  for (let n = 3; n >= 1; n--) {
    for (let i = 0; i + n <= tokens.length; i++) {
      if (consumed.slice(i, i + n).some(Boolean)) continue;
      const phrase = lower.slice(i, i + n).join(' ');
      const codes = synonyms.get(phrase) ?? synonyms.get(singular(phrase));
      if (codes && n === 1 && UNIT_WORDS.has(phrase) && i > 0 && looksNumeric(tokens[i - 1])) continue;
      if (codes && (n > 1 || !looksNumeric(tokens[i]))) {
        for (const c of codes) if (!out.categoryCodes.includes(c)) out.categoryCodes.push(c);
        const variant = variantSynonyms.get(phrase) ?? variantSynonyms.get(singular(phrase));
        if (variant && codes.includes(variant.code) && !(variant.param in out.textParams)) out.textParams[variant.param] = variant.value;
        for (let k = i; k < i + n; k++) { consumed[k] = true; out.categoryWords.push(tokens[k].replace(/[,;]+$/, '')); }
      }
    }
  }

  for (let i = 0; i < tokens.length; i++) {
    if (consumed[i]) continue;
    const t = tokens[i].replace(/[,;]+$/, '');
    if (!t) continue;
    const up = t.toUpperCase();

    if (CODE_RE.test(t)) {
      out.codeHints.push(normaliseShortCode(t));
      continue;
    }
    if (LCSC_RE.test(t) || DIGIKEY_RE.test(t) || RS_RE.test(t)) { out.codeHints.push(t); out.text.push(t); continue; }

    const q = t.match(QTY_RE);
    if (q) { out.quantity = parseInt(q[1], 10); continue; }

    if (KNOWN_PACKAGES.has(up) || /^(SOT|SOD|TO|DIP|SOIC|TSSOP|QFN|QFP|LQFP|DO|SMA|SMB|SMC|DPAK|D2PAK|PLCC)-?\d*[A-Z]?$/i.test(t) || /^\d{4}$/.test(t) && KNOWN_PACKAGES.has(up)) {
      out.packages.push(canonicalPackage(t));
      continue;
    }

    const th = t.match(THREAD_RE);
    if (th) {
      out.textParams.thread = th[1].toUpperCase();
      if (th[2] && th[3]) {
        out.textParams.thread_pitch = th[2];
        out.params.length = { value: parseFloat(th[3]) / 1000, unit: 'm', raw: th[3] };
      } else if (th[2]) {
        out.params.length = { value: parseFloat(th[2]) / 1000, unit: 'm', raw: th[2] };
      }
      continue;
    }
    const ith = t.match(IMPERIAL_THREAD_RE);
    if (ith) {
      out.textParams.thread = `${ith[1]}-${ith[2]}`;
      out.textParams.thread_type = 'imperial';
      if (ith[3]) {
        const f = parseFraction(ith[3]) ?? parseFloat(ith[3]);
        out.params.length = { value: f * 0.0254, unit: 'm', raw: ith[3] };
      }
      continue;
    }

    const pc = t.match(PERCENT_RE);
    if (pc) { out.params.tolerance = { value: parseFloat(pc[1]), unit: '%', raw: t }; continue; }

    const dim = t.match(DIM_RE);
    if (dim) {
      out.textParams.dims = t.replace(/[x*]/gi, '×').replace(/mm$/i, '');
      out.params.diameter = out.params.diameter ?? { value: parseFloat(dim[1]) / 1000, unit: 'm', raw: dim[1] };
      if (dim[3]) {
        out.params.od = { value: parseFloat(dim[2]) / 1000, unit: 'm', raw: dim[2] };
        out.params.width = { value: parseFloat(dim[3]) / 1000, unit: 'm', raw: dim[3] };
        out.textParams.bearing_size = `${dim[1]}×${dim[2]}×${dim[3]}`;
      } else {
        out.params.length = { value: parseFloat(dim[2]) / 1000, unit: 'm', raw: dim[2] };
      }
      continue;
    }

    // "1/4 W" style split tokens: join number with following unit token
    let candidate = t;
    if (i + 1 < tokens.length && !consumed[i + 1] && /^[-+]?\d*\.?\d+(?:\/\d+)?$/.test(t) && /^(?:[kKMGmunpµμ]?(?:Ω|ohm|ohms|F|H|W|V|A|Hz|mm|cm|m|g|kg|AWG|awg|ppm|mAh|Ah|°C|rpm|cd|mcd|in|"|ft|%)|k|M)$/i.test(tokens[i + 1].replace(/[,;]+$/, ''))) {
      candidate = t + tokens[i + 1].replace(/[,;]+$/, '');
      consumed[i + 1] = true;
    }
    const pv = parseEngineering(candidate, undefined);
    if (pv && pv.key && pv.unit) {
      if (pv.key === 'length' && out.params.length) { out.text.push(t); continue; }
      out.params[pv.key] = { value: pv.value, unit: pv.unit, raw: candidate };
      continue;
    }
    if (pv && !pv.unit && opts.defaultKey && !out.params[opts.defaultKey]) {
      out.params[opts.defaultKey] = { value: pv.value, unit: '', raw: candidate };
      continue;
    }
    if (/^\d+(?:\.\d+)?$/.test(t)) {
      // bare number: keep as text (FTS) and as a loose numeric hint
      out.text.push(t);
      continue;
    }
    out.text.push(t);
  }
  return out;
}

function looksNumeric(t: string): boolean {
  return /^\d/.test(t);
}

function singular(s: string): string {
  if (s.endsWith('ies')) return s.slice(0, -3) + 'y';
  if (s.endsWith('es') && /(ch|sh|x|s)es$/.test(s)) return s.slice(0, -2);
  if (s.endsWith('s') && !s.endsWith('ss')) return s.slice(0, -1);
  return s;
}

export function canonicalPackage(t: string): string {
  const up = t.toUpperCase();
  const m = up.match(/^(SOT|SOD|TO|DIP|SOIC|TSSOP|QFN|QFP|LQFP|DO|DPAK|D2PAK|PLCC|SMA|SMB|SMC)-?(\d*[A-Z]?)$/);
  if (m) return m[2] ? `${m[1]}-${m[2]}` : m[1];
  return up;
}
