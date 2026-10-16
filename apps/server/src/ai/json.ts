/**
 * Robust JSON extraction from model output: strips code fences and prose, finds the first balanced
 * object, and tolerates trailing commas / smart quotes.
 */
export function extractJsonObject(text: string): any | null {
  if (!text) return null;
  let s = text.trim();
  s = s.replace(/^```(?:json|JSON)?\s*/m, '').replace(/```\s*$/m, '');
  const direct = tryParse(s);
  if (direct && typeof direct === 'object') return direct;
  const start = s.indexOf('{');
  if (start < 0) return null;
  const bal = balanced(s, start);
  if (bal) { const v = tryParse(bal) ?? tryParse(repair(bal)); if (v && typeof v === 'object') return v; }
  // last resort: from first '{' to last '}'
  const end = s.lastIndexOf('}');
  if (end > start) { const chunk = s.slice(start, end + 1); const v = tryParse(chunk) ?? tryParse(repair(chunk)); if (v && typeof v === 'object') return v; }
  return null;
}

function tryParse(s: string): any | null { try { return JSON.parse(s); } catch { return null; } }

function repair(s: string): string {
  return s
    .replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
    .replace(/,\s*([}\]])/g, '$1')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/:\s*NaN\b/g, ': null');
}

function balanced(s: string, start: number): string | null {
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') { depth--; if (depth === 0) return s.slice(start, i + 1); }
  }
  return null;
}

export function clamp01(v: unknown, fallback = 0.5): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN;
  if (!isFinite(n)) return fallback;
  // 0..1 expected; 1.x is an over-confident unit scale, >2 is a percentage
  if (n > 2 && n <= 100) return n / 100;
  return Math.max(0, Math.min(1, n));
}

export function asString(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') return v.trim() || null;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return null;
}

export function asStringArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(asString).filter((x): x is string => !!x);
  const s = asString(v);
  return s ? s.split(/[,;]\s*/).filter(Boolean) : [];
}

export function asRecord(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (val === null || val === undefined || val === '') continue;
    out[k.trim().replace(/\s+/g, '_').toLowerCase()] = typeof val === 'object' ? JSON.stringify(val) : val;
  }
  return out;
}
