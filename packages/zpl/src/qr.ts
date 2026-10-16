/** QR module matrix via qrcode-generator (same ISO 18004 version selection as the printer's ^BQ automatic mode). */
import qrcode from 'qrcode-generator';

export type Ecc = 'L' | 'M' | 'Q' | 'H';

const cache = new Map<string, boolean[][]>();

export function qrMatrix(data: string, ecc: Ecc = 'Q'): boolean[][] {
  const key = ecc + '|' + data;
  const hit = cache.get(key);
  if (hit) return hit;
  const q = qrcode(0, ecc);
  q.addData(data, 'Byte');
  q.make();
  const n = q.getModuleCount();
  const m: boolean[][] = [];
  for (let r = 0; r < n; r++) { const row: boolean[] = []; for (let c = 0; c < n; c++) row.push(q.isDark(r, c)); m.push(row); }
  if (cache.size > 500) cache.clear();
  cache.set(key, m);
  return m;
}

/** Number of modules per side for `data` at `ecc` (21, 25, 29, 33, ...). */
export function qrModules(data: string, ecc: Ecc = 'Q'): number {
  return qrMatrix(data, ecc).length;
}

/** Largest magnification (4..10) whose symbol fits in `side` dots, or null when even mag 4 doesn't fit. */
export function qrMagFor(data: string, side: number, ecc: Ecc = 'Q', max = 10, min = 4): number | null {
  const n = qrModules(data, ecc);
  const mag = Math.min(max, Math.floor(side / n));
  return mag >= min ? mag : null;
}

/**
 * Data Matrix placeholder geometry (the SVG preview does not encode Data Matrix; the printer's ^BX does).
 * Square ECC200 symbol sizes vs. byte capacity (ISO 16022 table 7).
 */
const DM_SIZES: Array<[number, number]> = [[10, 3], [12, 5], [14, 8], [16, 12], [18, 18], [20, 22], [22, 30], [24, 36], [26, 44], [32, 62], [36, 86], [40, 114], [44, 144], [48, 174], [52, 204], [64, 280]];
export function dataMatrixModules(data: string): number {
  const bytes = new TextEncoder().encode(data).length;
  for (const [n, cap] of DM_SIZES) if (bytes <= cap) return n;
  return 64;
}
