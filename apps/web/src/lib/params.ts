import { MM_DEFAULT_KEYS, PARAM_UNITS, displayParam, formatSI, labelFromKey, normaliseParam, parseEngineering, type ParamDef } from '@inventory/shared';

/** Human display of any param value, schema-aware; falls back to the raw text. */
export function showParam(key: string, value: unknown, def?: ParamDef): string {
  try { return displayParam(key, value, def) || String(value ?? ''); } catch { return String(value ?? ''); }
}

/** Display for a suggestion chip value (always a string from the API). */
export function showSuggestion(key: string, value: string, def?: ParamDef): string {
  if (def?.type === 'number') {
    const n = Number(value);
    if (Number.isFinite(n) && value.trim() !== '') return showParam(key, n, def);
    const p = parseEngineering(value, key);
    if (p) return formatSI(p.value, def.unit ?? p.unit, { key });
  }
  return value;
}

/**
 * Normalise what the user typed for a number field into the value to store plus a preview like "4.7 kΩ".
 * Follows the server convention (`normaliseParam`): numbers for mm-default keys (length, diameter, …) are
 * millimetres as typed; other numbers are SI base units ("4k7" → 4700); text with its own unit ("3/4\"", "1.5 m")
 * is kept as text and parsed by the server.
 */
export function normaliseNumberInput(key: string, text: string, def?: ParamDef): { value: unknown; preview: string | null } {
  const t = text.trim();
  if (!t) return { value: undefined, preview: null };
  const unit = def?.unit ?? PARAM_UNITS[key]?.symbol ?? '';
  const isMm = unit === 'm' && MM_DEFAULT_KEYS.has(key);
  let value: unknown = t;
  if (/^-?\d*\.?\d+(e-?\d+)?$/i.test(t)) value = Number(t);
  else if (!isMm) { const p = parseEngineering(t, key); if (p && (!unit || !p.unit || p.unit === unit)) value = p.value; }
  return { value, preview: previewValue(key, value, def) };
}

/** Human preview of a stored value, or null when it is not understood as a number. */
export function previewValue(key: string, value: unknown, def?: ParamDef): string | null {
  try {
    const row = normaliseParam(key, value, def);
    if (row && row.numeric_value !== null && (row.unit || def?.unit)) return formatSI(row.numeric_value, row.unit ?? def?.unit ?? '', { key });
    if (row && row.numeric_value !== null && typeof value === 'number') return String(value);
  } catch { /* ignore */ }
  return null;
}

/** Convert a parsed-query number (SI base) into the stored convention (mm for length-like keys). */
export function fromParsedValue(key: string, value: number, unit: string): unknown {
  if (unit === 'm' && MM_DEFAULT_KEYS.has(key)) return Math.round(value * 1e6) / 1e3;
  return value;
}

/** Are two param values "the same choice" (for chip highlighting)? */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || a === undefined || b === null || b === undefined) return false;
  const na = typeof a === 'number' ? a : Number(a), nb = typeof b === 'number' ? b : Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && String(a).trim() !== '' && String(b).trim() !== '') return Math.abs(na - nb) <= Math.abs(na) * 1e-9;
  return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
}

export { labelFromKey };
