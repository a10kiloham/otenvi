/**
 * Advance widths of ZPL font 0 (CG Triumvirate Bold Condensed) as ratios of the ^A0 height
 * (with w = h). Measured empirically on Labelary (12dpmm) on 2026-10-16 with the method
 * "ink width of 12 repeats minus ink width of 6 repeats, divided by 6" so side bearings
 * cancel out; see docs/labels.md "Calibration". Horizontal scaling is linear in the ^A0 width
 * parameter (verified: h=100,w=60 gives 0.602x the advance), vertical in h (50/100/200 verified).
 *
 * Vertical metrics (fraction of h): cap top 0.00, x-height top 0.19 (x) / 0.16 (lowercase bowls),
 * baseline 0.75, descender 0.93. The `-`, `+`, `=`, `<`, `>`, `@`, `%` and `×` glyphs are
 * unusually wide in this font (the hyphen is nearly an em dash); `·` is very narrow.
 */
export const ADVANCE: Record<string, number> = {
  '0': 0.48, '1': 0.48, '2': 0.48, '3': 0.48, '4': 0.48, '5': 0.48, '6': 0.48, '7': 0.48, '8': 0.48, '9': 0.48,
  A: 0.553, B: 0.553, C: 0.533, D: 0.59, E: 0.497, F: 0.497, G: 0.59, H: 0.61, I: 0.277, J: 0.44, K: 0.553, L: 0.48, M: 0.757,
  N: 0.61, O: 0.57, P: 0.553, Q: 0.57, R: 0.59, S: 0.533, T: 0.497, U: 0.61, V: 0.533, W: 0.81, X: 0.553, Y: 0.553, Z: 0.497,
  a: 0.463, b: 0.497, c: 0.44, d: 0.497, e: 0.48, f: 0.277, g: 0.497, h: 0.497, i: 0.257, j: 0.257, k: 0.44, l: 0.257, m: 0.757,
  n: 0.497, o: 0.48, p: 0.497, q: 0.497, r: 0.333, s: 0.423, t: 0.277, u: 0.497, v: 0.44, w: 0.663, x: 0.44, y: 0.44, z: 0.387,
  ' ': 0.296, '.': 0.293, ',': 0.293, ':': 0.293, ';': 0.293, '-': 0.903, '+': 0.903, '/': 0.293, '(': 0.293, ')': 0.293,
  '[': 0.293, ']': 0.293, '#': 0.48, '%': 0.903, '&': 0.61, '*': 0.48, "'": 0.293, '"': 0.48, '!': 0.293, '?': 0.44, '@': 0.903,
  '=': 0.903, _: 0.497, '<': 0.997, '>': 0.997,
  'Ω': 0.57, 'µ': 0.59, 'μ': 0.59, '×': 0.903, '·': 0.093, '°': 0.48,
};
/** fallback for glyphs not in the table (most Latin-1 letters are near this) */
export const DEFAULT_ADVANCE = 0.52;

export const CAP_TOP = 0.0;
export const BASELINE = 0.75;
export const DESCENDER = 0.93;
export const X_HEIGHT_TOP = 0.19;

export function advanceOf(ch: string): number {
  const a = ADVANCE[ch];
  return a === undefined ? DEFAULT_ADVANCE : a;
}
