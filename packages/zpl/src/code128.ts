/**
 * Code 128 encoder (subsets B and C with automatic switching, modulo-103 checksum). Produces the
 * module pattern the SVG preview draws; the printer uses its own encoder (^BC mode A), which
 * follows the same optimisation rules for digit runs so the widths match in practice.
 *
 * Pattern table: ISO/IEC 15417 symbol characters 0-106 as bar/space widths (sum 11; stop = 13).
 */
export const CODE128_PATTERNS: string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];
export const START_B = 104, START_C = 105, CODE_B = 100, CODE_C = 99, STOP = 106;

/** Symbol values (start ... checksum, stop) for `data`. Throws on non-ASCII input. */
export function code128Values(data: string): number[] {
  if (!data.length) throw new Error('Code 128: empty data');
  for (const ch of data) if (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) > 126) throw new Error(`Code 128: unsupported character ${JSON.stringify(ch)} (subsets B/C only)`);
  const out: number[] = [];
  let i = 0;
  const digitRun = (from: number) => { let n = 0; while (from + n < data.length && data[from + n] >= '0' && data[from + n] <= '9') n++; return n; };
  // choose the start subset
  let sub: 'B' | 'C';
  const r0 = digitRun(0);
  if ((r0 >= 4 && data.length === r0) || r0 >= 4) { sub = 'C'; out.push(START_C); } else { sub = 'B'; out.push(START_B); }
  while (i < data.length) {
    const run = digitRun(i);
    if (sub === 'C') {
      if (run >= 2) { out.push(parseInt(data.slice(i, i + 2), 10)); i += 2; continue; }
      sub = 'B'; out.push(CODE_B); continue;
    }
    // subset B
    const switchToC = run >= 6 || (run >= 4 && i + run === data.length) || (run >= 4 && i === 0);
    if (switchToC) {
      if (run % 2 === 1) { out.push(data.charCodeAt(i) - 32); i++; }
      sub = 'C'; out.push(CODE_C); continue;
    }
    out.push(data.charCodeAt(i) - 32); i++;
  }
  let sum = out[0];
  for (let k = 1; k < out.length; k++) sum += out[k] * k;
  out.push(sum % 103);
  out.push(STOP);
  return out;
}

/** Module string ('1' = bar, '0' = space), no quiet zone. */
export function code128Modules(data: string): string {
  let s = '';
  for (const v of code128Values(data)) {
    const pat = CODE128_PATTERNS[v];
    for (let k = 0; k < pat.length; k++) s += (k % 2 === 0 ? '1' : '0').repeat(parseInt(pat[k], 10));
  }
  return s;
}

/** Width in modules (no quiet zones). */
export function code128Width(data: string): number {
  return code128Modules(data).length;
}
