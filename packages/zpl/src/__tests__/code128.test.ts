import { describe, expect, it } from 'vitest';
import { CODE128_PATTERNS, code128Modules, code128Values, code128Width, START_B, START_C, STOP, CODE_C, CODE_B } from '../code128.js';

describe('Code 128 encoder', () => {
  it('pattern table is the ISO 15417 set (107 unique patterns, widths sum to 11, stop 13)', () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
    CODE128_PATTERNS.forEach((p, i) => expect([...p].reduce((a, c) => a + Number(c), 0)).toBe(i === 106 ? 13 : 11));
  });
  it('encodes the spec example PJJ123C with check character W (55)', () => {
    expect(code128Values('PJJ123C')).toEqual([START_B, 48, 42, 42, 17, 18, 19, 35, 55, STOP]);
  });
  it('uses subset C for digit runs and switches back for letters', () => {
    expect(code128Values('1234567')).toEqual([START_C, 12, 34, 56, CODE_B, 23, 44, STOP]);
    const v = code128Values('AB123456CD');
    expect(v[0]).toBe(START_B);
    expect(v).toContain(CODE_C);
    expect(v[v.length - 1]).toBe(STOP);
  });
  it('checksum is valid for a range of inputs', () => {
    for (const s of ['C-7KD3M', 'I-ABCDE', 'B3-12-0427', 'E-0427', 'x', '00', '0123456789', 'Hello World 42']) {
      const v = code128Values(s);
      const body = v.slice(0, -2);
      let sum = body[0];
      for (let i = 1; i < body.length; i++) sum += body[i] * i;
      expect(v[v.length - 2]).toBe(sum % 103);
      expect(v[v.length - 1]).toBe(STOP);
    }
  });
  it('module string starts with a bar, ends with the stop pattern and has the expected width', () => {
    const m = code128Modules('C-7KD3M');
    expect(m[0]).toBe('1');
    expect(m.endsWith('1100011101011')).toBe(true);
    expect(code128Width('C-7KD3M')).toBe(11 * (1 + 7 + 1) + 13);
  });
  it('rejects non-ASCII', () => {
    expect(() => code128Values('Ω')).toThrow();
  });
});
