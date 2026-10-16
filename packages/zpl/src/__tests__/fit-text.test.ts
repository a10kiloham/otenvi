import { describe, expect, it } from 'vitest';
import { fitText, measureText, truncate, wrapText } from '../fit-text.js';

describe('measureText', () => {
  it.each([
    ['HHHHHH', 100, 366], // 6 × 0.61 × 100
    ['HHHHHH', 50, 183],
    ['0123456789', 100, 480],
    ['10 kΩ', 100, Math.ceil((0.48 + 0.48 + 0.296 + 0.44 + 0.57) * 100)],
    ['', 40, 0],
  ])('%s at h=%i → %i dots', (s, h, w) => {
    expect(measureText(s, h)).toBe(w);
  });
  it('scales linearly with the width parameter', () => {
    expect(measureText('HHHHHH', 100, 60)).toBe(Math.ceil(6 * 0.61 * 60));
  });
});

describe('fitText', () => {
  it.each([
    ['10 kΩ', 276, 96, 32, 96, true],
    ['M3×10', 276, 96, 32, 88, true],
    ['Extremely long primary value text', 276, 96, 32, 32, false],
    ['100 nF', 248, 120, 36, 90, true],
  ])('%s in %i dots (max %i, min %i) → h=%i fits=%s', (s, w, maxH, minH, h, fits) => {
    const r = fitText(s, w, maxH, minH);
    expect(r.h).toBe(h);
    expect(r.fits).toBe(fits);
    expect(measureText(r.text, r.h, r.w)).toBeLessThanOrEqual(w);
  });
  it('condenses before ellipsising and ellipsises with ... (no … glyph)', () => {
    const r = fitText('Manufacturer With A Long Name', 200, 40, 24, { minCondense: 0.8 });
    expect(r.h).toBe(24);
    expect(r.w).toBeLessThan(24);
    expect(r.text.endsWith('...')).toBe(true);
    expect(r.text).not.toContain('…');
  });
  it('never returns an odd height', () => {
    for (const s of ['a', 'abc def', 'WWWWWWWWWW']) { const r = fitText(s, 150, 71, 23); expect(r.h % 2).toBe(0); }
  });
});

describe('truncate / wrapText', () => {
  it('truncate keeps text that fits', () => { expect(truncate('abc', 1000, 30)).toBe('abc'); });
  it('truncate shortens with an ellipsis', () => {
    const t = truncate('Capacitors 0603/0805 X7R 100 nF 50 V', 200, 30);
    expect(t.endsWith('...')).toBe(true);
    expect(measureText(t, 30)).toBeLessThanOrEqual(200);
  });
  it('wrapText wraps on words and ellipsises the last line', () => {
    const ls = wrapText('secondary line that is also rather long and detailed indeed', 150, 22, 22, 2);
    expect(ls).toHaveLength(2);
    expect(ls[1].endsWith('...')).toBe(true);
    for (const l of ls) expect(measureText(l, 22)).toBeLessThanOrEqual(150);
  });
  it('wrapText hard-breaks words longer than the line', () => {
    const ls = wrapText('ABCDEFGHIJKLMNOPQRSTUVWXYZ', 100, 22, 22, 3);
    expect(ls.length).toBeGreaterThan(1);
    for (const l of ls) expect(measureText(l, 22)).toBeLessThanOrEqual(100);
  });
});
