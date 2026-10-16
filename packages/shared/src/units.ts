/**
 * Unit parsing and formatting. Forgiving on input ("4k7", "4.7 kΩ", "10R", "2n2", "3V3",
 * "1/4W", "0.1uF", "M3x10", "3/4\"", "#6-32"), canonical on output ("4.7 kΩ", "100 nF").
 *
 * Every parametric key maps to an SI base unit so range / nearest search can compare
 * numbers directly. Unknown keys are still parsed best-effort (number + unit text kept).
 */

export type ParamKey = string;

export interface UnitDef {
  /** canonical symbol used on labels, e.g. Ω */
  symbol: string;
  /** all symbols accepted on input (case-sensitive where it matters, e.g. m vs M) */
  aliases: string[];
  /** allow SI prefixes (k, M, m, µ, n, p, G) */
  prefixes: boolean;
  /** scale factor to SI base when the unit itself is not base (e.g. mm → m is 1e-3) */
  factor?: number;
  /** base symbol if `symbol` is itself a scaled unit */
  base?: string;
}

/** Canonical param keys and their units. Keys not listed are free text/number. */
export const PARAM_UNITS: Record<string, UnitDef> = {
  resistance: { symbol: 'Ω', aliases: ['Ω', 'ohm', 'ohms', 'R', 'Ohm', 'OHM'], prefixes: true },
  capacitance: { symbol: 'F', aliases: ['F', 'f', 'farad'], prefixes: true },
  inductance: { symbol: 'H', aliases: ['H', 'h', 'henry'], prefixes: true },
  power: { symbol: 'W', aliases: ['W', 'w', 'watt', 'watts'], prefixes: true },
  voltage: { symbol: 'V', aliases: ['V', 'v', 'volt', 'volts', 'VDC', 'Vdc', 'VAC', 'Vac'], prefixes: true },
  current: { symbol: 'A', aliases: ['A', 'a', 'amp', 'amps', 'ampere'], prefixes: true },
  frequency: { symbol: 'Hz', aliases: ['Hz', 'hz', 'HZ', 'hertz'], prefixes: true },
  tolerance: { symbol: '%', aliases: ['%', 'pct', 'percent'], prefixes: false },
  length: { symbol: 'm', aliases: ['m', 'metre', 'meter', 'metres', 'meters'], prefixes: true },
  diameter: { symbol: 'm', aliases: ['m'], prefixes: true },
  width: { symbol: 'm', aliases: ['m'], prefixes: true },
  height: { symbol: 'm', aliases: ['m'], prefixes: true },
  thickness: { symbol: 'm', aliases: ['m'], prefixes: true },
  od: { symbol: 'm', aliases: ['m'], prefixes: true },
  id: { symbol: 'm', aliases: ['m'], prefixes: true },
  pitch: { symbol: 'm', aliases: ['m'], prefixes: true },
  mass: { symbol: 'g', aliases: ['g', 'gram', 'grams'], prefixes: true },
  volume: { symbol: 'L', aliases: ['L', 'l', 'litre', 'liter'], prefixes: true },
  temperature: { symbol: '°C', aliases: ['°C', 'C', 'degC'], prefixes: false },
  esr: { symbol: 'Ω', aliases: ['Ω', 'ohm', 'R'], prefixes: true },
  dcr: { symbol: 'Ω', aliases: ['Ω', 'ohm', 'R'], prefixes: true },
  luminous_intensity: { symbol: 'cd', aliases: ['cd', 'mcd'], prefixes: true },
  wavelength: { symbol: 'm', aliases: ['m', 'nm'], prefixes: true },
  speed: { symbol: 'rpm', aliases: ['rpm', 'RPM'], prefixes: false },
  torque: { symbol: 'Nm', aliases: ['Nm', 'N·m', 'kgcm', 'kg·cm'], prefixes: false },
  data_rate: { symbol: 'bps', aliases: ['bps', 'baud'], prefixes: true },
  memory: { symbol: 'B', aliases: ['B', 'byte', 'bytes', 'b'], prefixes: true },
};

/** Keys whose values are lengths typed in mm by default. */
export const MM_DEFAULT_KEYS = new Set(['length', 'diameter', 'width', 'height', 'thickness', 'od', 'id', 'pitch', 'wire_od']);

const SI_PREFIX: Record<string, number> = {
  p: 1e-12, n: 1e-9, u: 1e-6, 'µ': 1e-6, 'μ': 1e-6, m: 1e-3, c: 1e-2, '': 1,
  k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12,
};

export interface ParsedValue {
  /** numeric value in SI base unit (e.g. ohms, farads, metres) */
  value: number;
  /** canonical base unit symbol */
  unit: string;
  /** canonical key if recognised */
  key?: string;
  /** the source text */
  raw: string;
}

/** Parse "4k7", "4.7k", "10R", "0R1", "100n", "2n2", "0.1uF", "3V3", "1/4W", "250mW" style values. */
export function parseEngineering(text: string, hintKey?: string): ParsedValue | null {
  const raw = text.trim();
  if (!raw) return null;

  // fractional like 1/4W or 1/4 W
  const frac = raw.match(/^(\d+)\s*\/\s*(\d+)\s*([a-zA-ZΩµμ°%"']*)$/);
  if (frac) {
    const v = parseInt(frac[1], 10) / parseInt(frac[2], 10);
    return finishWithUnit(v, frac[3], raw, hintKey);
  }

  // "4k7" / "10R" / "2n2" / "3V3" / "0R1" style: digits, letter, digits
  // whole part required so material grades like "A2" / "V2" are not read as 0.2 A / 0.2 V
  const mid = raw.match(/^(\d+)\s*([kKMGRrΩµμunpmVvFfHhAa])\s*(\d+)$/);
  if (mid) {
    const whole = mid[1] === '' ? 0 : parseInt(mid[1], 10);
    const fracPart = mid[3] === '' ? 0 : parseFloat('0.' + mid[3]);
    const v = whole + fracPart;
    const letter = mid[2];
    // letter is a prefix (k, M, n, µ, p, m) or a unit stand-in (R → Ω, V, F, H, A)
    if (/^[Rr]$/.test(letter)) return { value: v, unit: 'Ω', key: hintKey ?? 'resistance', raw };
    if (/^[Ωµμ]$/.test(letter) && letter !== 'µ' && letter !== 'μ') return { value: v, unit: 'Ω', key: hintKey ?? 'resistance', raw };
    if (letter === 'V' || letter === 'v') return { value: v, unit: 'V', key: hintKey ?? 'voltage', raw };
    if (letter === 'F' || letter === 'f') return { value: v, unit: 'F', key: hintKey ?? 'capacitance', raw };
    if (letter === 'H' || letter === 'h') return { value: v, unit: 'H', key: hintKey ?? 'inductance', raw };
    if (letter === 'A' || letter === 'a') return { value: v, unit: 'A', key: hintKey ?? 'current', raw };
    const scale = SI_PREFIX[letter];
    if (scale === undefined) return null;
    const unitForPrefix = unitFromHint(hintKey, letter);
    return { value: v * scale, unit: unitForPrefix.unit, key: unitForPrefix.key, raw };
  }

  // standard: number [prefix][unit]
  const std = raw.match(/^([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s*([a-zA-ZΩµμ°%"'·\/]*)$/);
  if (std) {
    const v = parseFloat(std[1]);
    return finishWithUnit(v, std[2], raw, hintKey);
  }
  return null;
}

function unitFromHint(hintKey: string | undefined, prefix: string): { unit: string; key?: string } {
  if (hintKey && PARAM_UNITS[hintKey]) return { unit: PARAM_UNITS[hintKey].symbol, key: hintKey };
  // bare prefix without unit: guess by prefix conventions
  if (prefix === 'k' || prefix === 'K' || prefix === 'M' || prefix === 'G') return { unit: 'Ω', key: 'resistance' };
  if (prefix === 'n' || prefix === 'p' || prefix === 'u' || prefix === 'µ' || prefix === 'μ') return { unit: 'F', key: 'capacitance' };
  return { unit: '', key: hintKey };
}

function finishWithUnit(v: number, unitText: string, raw: string, hintKey?: string): ParsedValue | null {
  let u = unitText.trim();
  if (u === '') {
    if (hintKey && PARAM_UNITS[hintKey]) {
      const def = PARAM_UNITS[hintKey];
      const factor = MM_DEFAULT_KEYS.has(hintKey) ? 1e-3 : 1;
      return { value: v * factor, unit: def.symbol, key: hintKey, raw };
    }
    return { value: v, unit: '', key: hintKey, raw };
  }
  // special non-SI units
  const lower = u.toLowerCase();
  if (u === '"' || lower === 'in' || lower === 'inch' || lower === 'inches') return { value: v * 0.0254, unit: 'm', key: hintKey ?? 'length', raw };
  if (lower === 'ft' || u === "'") return { value: v * 0.3048, unit: 'm', key: hintKey ?? 'length', raw };
  if (lower === 'mil') return { value: v * 0.0000254, unit: 'm', key: hintKey ?? 'length', raw };
  if (lower === 'mm') return { value: v * 1e-3, unit: 'm', key: hintKey ?? 'length', raw };
  if (lower === 'cm') return { value: v * 1e-2, unit: 'm', key: hintKey ?? 'length', raw };
  if (lower === 'um' || u === 'µm' || u === 'μm') return { value: v * 1e-6, unit: 'm', key: hintKey ?? 'length', raw };
  if (lower === 'nm') return { value: v * 1e-9, unit: 'm', key: hintKey ?? 'wavelength', raw };
  if (lower === 'km') return { value: v * 1e3, unit: 'm', key: hintKey ?? 'length', raw };
  if (lower === 'mcd') return { value: v * 1e-3, unit: 'cd', key: hintKey ?? 'luminous_intensity', raw };
  if (lower === 'mah') return { value: v * 1e-3, unit: 'Ah', key: hintKey ?? 'capacity', raw };
  if (lower === 'ah') return { value: v, unit: 'Ah', key: hintKey ?? 'capacity', raw };
  if (lower === 'wh') return { value: v, unit: 'Wh', key: hintKey ?? 'energy', raw };
  if (lower === 'ppm') return { value: v, unit: 'ppm', key: hintKey ?? 'temp_coefficient', raw };
  if (lower === 'awg') return { value: v, unit: 'AWG', key: hintKey ?? 'gauge', raw };
  if (lower === 'rpm') return { value: v, unit: 'rpm', key: hintKey ?? 'speed', raw };
  if (lower === 'kg') return { value: v * 1e3, unit: 'g', key: hintKey ?? 'mass', raw };
  if (lower === 'lb' || lower === 'lbs') return { value: v * 453.592, unit: 'g', key: hintKey ?? 'mass', raw };
  if (lower === 'oz') return { value: v * 28.3495, unit: 'g', key: hintKey ?? 'mass', raw };
  if (lower === 'ml') return { value: v * 1e-3, unit: 'L', key: hintKey ?? 'volume', raw };
  if (u === '%') return { value: v, unit: '%', key: hintKey ?? 'tolerance', raw };
  if (u === '°C' || lower === 'degc' || u === 'C' && hintKey === 'temperature') return { value: v, unit: '°C', key: hintKey ?? 'temperature', raw };

  // bare SI prefix used as the unit: "10k" → Ω, "100n" → F, "1M" → Ω
  if (/^[kKMG]$/.test(u)) return { value: v * SI_PREFIX[u], unit: hintKey && PARAM_UNITS[hintKey] ? PARAM_UNITS[hintKey].symbol : 'Ω', key: hintKey ?? 'resistance', raw };
  if (/^[npuµμ]$/.test(u)) return { value: v * SI_PREFIX[u], unit: hintKey && PARAM_UNITS[hintKey] ? PARAM_UNITS[hintKey].symbol : 'F', key: hintKey ?? 'capacitance', raw };

  // generic: optional SI prefix + unit alias
  for (const [key, def] of Object.entries(PARAM_UNITS)) {
    if (hintKey && key !== hintKey) continue;
    for (const alias of def.aliases) {
      if (u === alias) return { value: v * (def.factor ?? 1), unit: def.base ?? def.symbol, key, raw };
      if (def.prefixes && u.length === alias.length + 1 && u.endsWith(alias)) {
        const p = u[0];
        const scale = SI_PREFIX[p];
        if (scale !== undefined && !(p === 'm' && alias === 'm')) {
          return { value: v * scale * (def.factor ?? 1), unit: def.base ?? def.symbol, key, raw };
        }
      }
    }
  }
  // ohm spelled out with prefix: "kohm", "Kohm", "Mohm"
  const ohm = u.match(/^([kKMG]?)(?:ohm|ohms|Ω)$/);
  if (ohm) return { value: v * (SI_PREFIX[ohm[1]] ?? 1), unit: 'Ω', key: hintKey ?? 'resistance', raw };
  if (hintKey) {
    const def = PARAM_UNITS[hintKey];
    const factor = def && MM_DEFAULT_KEYS.has(hintKey) ? 1e-3 : 1;
    return { value: v * factor, unit: def?.symbol ?? u, key: hintKey, raw };
  }
  return { value: v, unit: u, raw };
}

const PREFIXES_UP: Array<[number, string]> = [[1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];

function trimNumber(n: number, sig = 4): string {
  if (!isFinite(n)) return String(n);
  const s = parseFloat(n.toPrecision(sig)).toString();
  return s;
}

/**
 * Format a value in SI base units with a proper prefix: formatSI(4700,'Ω') → "4.7 kΩ".
 * Lengths default to mm when < 1 m. Percent and other non-prefixable units pass through.
 */
export function formatSI(value: number, unit: string, opts: { space?: boolean; key?: string } = {}): string {
  const space = opts.space ?? true;
  const sep = space ? ' ' : '';
  if (unit === '' || unit === undefined) return trimNumber(value);
  if (unit === '%' || unit === '°C' || unit === 'rpm' || unit === 'AWG' || unit === 'ppm') return `${trimNumber(value)}${unit === '%' ? '' : sep}${unit}`;
  if (unit === 'm') {
    const abs = Math.abs(value);
    if (abs === 0) return `0${sep}mm`;
    if (abs < 1e-3) return `${trimNumber(value * 1e6)}${sep}µm`;
    if (abs < 1) return `${trimNumber(value * 1e3)}${sep}mm`;
    return `${trimNumber(value)}${sep}m`;
  }
  if (unit === 'g') {
    if (Math.abs(value) >= 1000) return `${trimNumber(value / 1000)}${sep}kg`;
    return `${trimNumber(value)}${sep}g`;
  }
  if (unit === 'L') {
    if (Math.abs(value) < 1) return `${trimNumber(value * 1000)}${sep}ml`;
    return `${trimNumber(value)}${sep}L`;
  }
  if (unit === 'Ah') {
    if (Math.abs(value) < 1) return `${trimNumber(value * 1000)}${sep}mAh`;
    return `${trimNumber(value)}${sep}Ah`;
  }
  if (unit === 'cd') {
    if (Math.abs(value) < 1) return `${trimNumber(value * 1000)}${sep}mcd`;
    return `${trimNumber(value)}${sep}cd`;
  }
  const abs = Math.abs(value);
  if (abs === 0) return `0${sep}${unit}`;
  for (const [scale, p] of PREFIXES_UP) {
    if (abs >= scale * 0.9999) {
      return `${trimNumber(value / scale)}${sep}${p}${unit}`;
    }
  }
  return `${trimNumber(value / 1e-12)}${sep}p${unit}`;
}

/** Format a stored param (numeric SI value or text) for display using its key. */
export function formatParam(key: string, value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    const def = PARAM_UNITS[key];
    if (def) return formatSI(value, def.base ?? def.symbol, { key });
    return trimNumber(value);
  }
  if (typeof value === 'string') return value;
  return String(value);
}

/** ASCII-safe substitutions for printers lacking glyphs. */
export function asciiSafe(s: string): string {
  return s
    .replace(/Ω/g, 'R')
    .replace(/[µμ]/g, 'u')
    .replace(/×/g, 'x')
    .replace(/°/g, 'deg')
    .replace(/[–—]/g, '-')
    .replace(/[‹›▸▶]/g, '>')
    .replace(/·/g, '.');
}

/** Glyphs known to be missing from ZPL font 0 even with ^CI28; always substitute these. */
export function labelSafe(s: string): string {
  return s.replace(/[–—]/g, '-').replace(/[‹›▸▶►]/g, '>').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/…/g, '...');
}

/** Imperial fraction helper: "3/4" → 0.75; "1 1/2" → 1.5. Returns null if not a fraction. */
export function parseFraction(s: string): number | null {
  const m = s.trim().match(/^(\d+)?\s*(?:(\d+)\/(\d+))?$/);
  if (!m || (!m[1] && !m[2])) return null;
  let v = m[1] ? parseInt(m[1], 10) : 0;
  if (m[2]) v += parseInt(m[2], 10) / parseInt(m[3], 10);
  return v;
}
