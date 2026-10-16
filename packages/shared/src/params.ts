/**
 * Param normalisation: turns the free-form `params` object on an item into rows for the
 * `item_params` table (text + numeric SI + unit), infers types for the field registry, and
 * computes `primary_value`.
 */
import { MM_DEFAULT_KEYS, PARAM_UNITS, formatParam, formatSI, parseEngineering, parseFraction } from './units.js';
import type { ParamDef, ParamType } from './types.js';

export interface ParamRow {
  key: string;
  text_value: string;
  numeric_value: number | null;
  unit: string | null;
}

/** Keys that are numeric lengths where humans type millimetres (or inches with a quote). */
function parseLengthLike(key: string, raw: string): { value: number; unit: string } | null {
  const s = raw.trim();
  // 3/4" or 3/4 in or 1 1/2"
  const inch = s.match(/^(\d+(?:\s+\d+\/\d+)?|\d+\/\d+)\s*(?:"|''|in|inch|inches)$/i);
  if (inch) {
    const f = parseFraction(inch[1]);
    if (f !== null) return { value: f * 0.0254, unit: 'm' };
  }
  const pv = parseEngineering(s, key);
  if (pv) return { value: pv.value, unit: pv.unit || 'm' };
  return null;
}

/** Normalise one value for a key. `def` is advisory. */
export function normaliseParam(key: string, value: unknown, def?: ParamDef): ParamRow | null {
  if (value === null || value === undefined || value === '') return null;
  if (Array.isArray(value)) {
    return { key, text_value: value.map((v) => String(v)).join(', '), numeric_value: null, unit: null };
  }
  if (typeof value === 'boolean') return { key, text_value: value ? 'yes' : 'no', numeric_value: value ? 1 : 0, unit: null };
  if (typeof value === 'object') return { key, text_value: JSON.stringify(value), numeric_value: null, unit: null };

  const unitDef = PARAM_UNITS[key];
  const wantsNumber = def?.type === 'number' || (!def && unitDef !== undefined);

  if (typeof value === 'number') {
    if (unitDef || def?.unit) {
      const unit = def?.unit ?? unitDef?.symbol ?? null;
      // Convention: numeric params for mm-default keys are in millimetres (what a human
      // types). Strings carry their own unit ("3/4\"", "1.5 m").
      let v = value;
      if (unit === 'm' && MM_DEFAULT_KEYS.has(key)) v = value / 1000;
      return { key, text_value: formatSI(v, unit ?? ''), numeric_value: v, unit };
    }
    return { key, text_value: String(value), numeric_value: value, unit: def?.unit ?? null };
  }

  const text = String(value).trim();
  if (wantsNumber || unitDef) {
    const unitSym = def?.unit ?? unitDef?.symbol;
    if (unitSym === 'm') {
      const p = parseLengthLike(key, text);
      if (p) return { key, text_value: text, numeric_value: p.value, unit: 'm' };
    } else {
      const pv = parseEngineering(text, key);
      if (pv) return { key, text_value: text, numeric_value: pv.value, unit: pv.unit || unitSym || null };
    }
    const n = parseFloat(text);
    if (!isNaN(n) && /^[-+]?\d*\.?\d+$/.test(text)) {
      const factor = unitSym === 'm' && MM_DEFAULT_KEYS.has(key) ? 1e-3 : 1;
      return { key, text_value: text, numeric_value: n * factor, unit: unitSym ?? null };
    }
    return { key, text_value: text, numeric_value: null, unit: null };
  }
  // text/enum: still try to pull a number out for sorting (e.g. "T25", "0.4 mm", "18 AWG")
  const pv = parseEngineering(text, undefined);
  if (pv && pv.unit) return { key, text_value: text, numeric_value: pv.value, unit: pv.unit };
  const n = text.match(/^[-+]?\d*\.?\d+$/);
  return { key, text_value: text, numeric_value: n ? parseFloat(text) : null, unit: null };
}

export function normaliseParams(params: Record<string, unknown>, schema: ParamDef[] = []): ParamRow[] {
  const defs = new Map(schema.map((d) => [d.key, d]));
  const rows: ParamRow[] = [];
  for (const [key, value] of Object.entries(params ?? {})) {
    const r = normaliseParam(key, value, defs.get(key));
    if (r) rows.push(r);
  }
  return rows;
}

/** Infer a field type for the registry from a value. */
export function inferParamType(value: unknown): ParamType {
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'number') return 'number';
  const s = String(value ?? '').trim();
  if (/^https?:\/\//i.test(s)) return 'url';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return 'date';
  if (parseEngineering(s)) return 'number';
  return 'text';
}

/** Human label from a key: "rds_on" → "Rds on", "length_mm" → "Length mm". */
export function labelFromKey(key: string): string {
  const s = key.replace(/[_\-]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Display string for a param using schema knowledge when available. */
export function displayParam(key: string, value: unknown, def?: ParamDef): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  const unit = def?.unit ?? PARAM_UNITS[key]?.symbol;
  if (typeof value === 'number' && unit) {
    const row = normaliseParam(key, value, def);
    if (row && row.numeric_value !== null) return formatSI(row.numeric_value, row.unit ?? unit);
    return formatSI(value, unit);
  }
  if (typeof value === 'number') return formatParam(key, value);
  const text = String(value);
  // if the text parses to a number with a unit for this key, re-format canonically
  if (unit && def?.type === 'number') {
    const row = normaliseParam(key, text, def);
    if (row && row.numeric_value !== null && row.unit) return formatSI(row.numeric_value, row.unit);
  }
  return text;
}
