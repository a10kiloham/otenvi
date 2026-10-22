import { describe, expect, it } from 'vitest';
import { emitZpl, fieldData } from '../emit-zpl.js';
import { lintZpl } from '../lint.js';
import { testSheet } from '../test-sheet.js';
import { bounds, rotatePrimitives, validatePrimitives, type Primitive } from '../primitives.js';
import { renderSvg } from '../render-svg.js';
import { measureTextPrim } from '../index.js';

describe('lintZpl', () => {
  it('flags bitmaps, missing ^CI28, size mismatch, unclosed ^FD, small barcodes and fonts', () => {
    const bad = '^XA^PW300^LL300^FO10,10^GFA,1,1,1,00^FS^FO10,10^A0N,16,16^FDabc^FO10,50^BQN,2,3,M^FDMA,x^FS^BY2,3,50^BCN,50,N,N,N,A^FD1^FS^XZ';
    const r = lintZpl(bad, { size: { w: 200, h: 300 } });
    expect(r.ok).toBe(false);
    expect(r.errors.join('\n')).toMatch(/bitmap/);
    expect(r.errors.join('\n')).toMatch(/CI28/);
    expect(r.errors.join('\n')).toMatch(/PW300 != 200/);
    expect(r.errors.join('\n')).toMatch(/not closed/);
    expect(r.errors.join('\n')).toMatch(/magnification 3/);
    expect(r.errors.join('\n')).toMatch(/bar module 2/);
    expect(r.errors.join('\n')).toMatch(/font height 16/);
  });
  it('accepts a clean label and counts labels in a batch', () => {
    const zpl = emitZpl([{ t: 'text', x: 20, y: 20, h: 30, s: 'ok' }], { w: 300, h: 300 });
    expect(lintZpl(zpl, { size: { w: 300, h: 300 } }).ok).toBe(true);
    expect(lintZpl(zpl + zpl).labels).toBe(2);
  });
});

describe('emitZpl', () => {
  it('standard prologue carries ^CI28 ^PW ^LL ^LH0,0 ^PON ^MNY ^MTT ^MMT ^PR ~SD and ^PQ', () => {
    const zpl = emitZpl([], { w: 300, h: 150 }, { darkness: 7, speed: 4, copies: 3 });
    expect(zpl.split('\n').slice(0, 11)).toEqual(['^XA', '^CI28', '^PW300', '^LL150', '^LH0,0', '^PON', '^MNY', '^MTT', '^MMT', '^PR4', '~SD07']);
    expect(zpl).toContain('^PQ3\n^XZ');
  });
  it('resets ^BY height before every QR so the symbol sits at ^FO', () => {
    const zpl = emitZpl([{ t: 'qr', x: 10, y: 10, mag: 4, data: 'x', ecc: 'M' }], { w: 300, h: 300 });
    expect(zpl).toContain('^BY2,3,1^FO10,10^BQN,2,4,M^FDMA,x^FS');
  });
  it('escapes field data', () => {
    expect(fieldData('plain')).toBe('^FDplain');
    expect(fieldData('a^b')).toBe('^FH\\^FDa_5Eb');
    expect(fieldData('a~b_c\\d')).toBe('^FH\\^FDa_7Eb_5Fc_5Cd');
    expect(fieldData('Ω')).toBe('^FDΩ');
    expect(fieldData('tab\there')).toBe('^FH\\^FDtabhere');
  });
  it('emits every primitive kind with the documented syntax', () => {
    const prims: Primitive[] = [
      { t: 'box', x: 1, y: 2, w: 30, h: 40, th: 3, r: 2 }, { t: 'line', x: 1, y: 2, len: 50, th: 4, dir: 'h' }, { t: 'line', x: 1, y: 2, len: 50, th: 4, dir: 'v', rev: true },
      { t: 'circle', x: 1, y: 2, d: 30, th: 4 }, { t: 'ellipse', x: 1, y: 2, w: 30, h: 20, th: 4 }, { t: 'diagonal', x: 1, y: 2, w: 30, h: 20, th: 4, dir: 'R' },
      { t: 'code128', x: 1, y: 2, height: 60, module: 3, data: 'AB' }, { t: 'datamatrix', x: 1, y: 2, module: 5, data: 'dm' },
      { t: 'text', x: 1, y: 2, h: 30, w: 28, s: 'c', align: 'C', width: 100, maxLines: 2, lineSpacing: 4, rev: true },
    ];
    const zpl = emitZpl(prims, { w: 300, h: 300 });
    expect(zpl).toContain('^FO1,2^GB30,40,3,B,2^FS');
    expect(zpl).toContain('^FO1,2^GB50,4,4,B,0^FS');
    expect(zpl).toContain('^FO1,2^FR^GB4,50,4,B,0^FS');
    expect(zpl).toContain('^FO1,2^GC30,4,B^FS');
    expect(zpl).toContain('^FO1,2^GE30,20,4,B^FS');
    expect(zpl).toContain('^FO1,2^GD30,20,4,B,R^FS');
    expect(zpl).toContain('^FO1,2^BY3,3,60^BCN,60,N,N,N,A^FDAB^FS');
    expect(zpl).toContain('^BY2,3,1^FO1,2^BXN,5,200,0,0,6,~,1^FDdm^FS');
    expect(zpl).toContain('^FO1,2^FR^A0N,30,28^FB100,2,4,C,0^FDc^FS');
  });
});

describe('test sheet', () => {
  for (const size of [{ w: 300, h: 300 }, { w: 600, h: 300 }, { w: 300, h: 150 }, { w: 1200, h: 600 }, { w: 900, h: 900 }, { w: 1200, h: 1800 }, { w: 1200, h: 300 }]) {
    it(`${size.w}x${size.h} validates (QR mag 3 allowed) and lints`, () => {
      const prims = testSheet(size, { name: 't' });
      expect(validatePrimitives(prims, size, { measure: measureTextPrim, minQrMag: 3 })).toEqual([]);
      const zpl = emitZpl(prims, size, { darkness: 20 });
      expect(lintZpl(zpl, { size, minQrMag: 3 }).errors).toEqual([]);
      expect(zpl).toContain('Ω µ ×');
    });
  }
});

describe('rotatePrimitives (landscape → physical label, 90° clockwise)', () => {
  const layout = { w: 600, h: 300 };
  it('maps bounds (x, y, w, h) → (H - y - h, x, h, w) for every primitive kind', () => {
    const prims: Primitive[] = [
      { t: 'box', x: 10, y: 20, w: 100, h: 40, th: 3 }, { t: 'line', x: 10, y: 20, len: 100, th: 4, dir: 'h' }, { t: 'line', x: 10, y: 20, len: 100, th: 4, dir: 'v' },
      { t: 'circle', x: 10, y: 20, d: 30, th: 4 }, { t: 'ellipse', x: 10, y: 20, w: 50, h: 20, th: 4 }, { t: 'diagonal', x: 10, y: 20, w: 50, h: 20, th: 4, dir: 'R' },
      { t: 'qr', x: 10, y: 20, mag: 4, data: 'https://otenvi.example.com/q/ABCDE', ecc: 'M' }, { t: 'code128', x: 10, y: 20, height: 60, module: 3, data: 'AB' },
      { t: 'text', x: 10, y: 20, h: 30, s: 'Hello' },
    ];
    const rot = rotatePrimitives(prims, layout, measureTextPrim);
    prims.forEach((p, i) => {
      const b = bounds(p, measureTextPrim), r = bounds(rot[i], measureTextPrim);
      const expectH = p.t === 'qr' ? b.h - 2 : b.h; // QR slack stays in the physical y direction
      expect([r.x, r.y, r.w, r.h], p.t).toEqual([layout.h - p.y - expectH, p.x, expectH, b.w + (p.t === 'qr' ? 2 : 0)]);
    });
    expect((rot[5] as Extract<Primitive, { t: 'diagonal' }>).dir).toBe('L');
    expect((rot[1] as Extract<Primitive, { t: 'line' }>).dir).toBe('v');
    expect((rot[8] as Extract<Primitive, { t: 'text' }>).rot).toBe('R');
  });
  it('emits ^A0R / ^BCR for rotated fields and the SVG draws them rotated', () => {
    const rot = rotatePrimitives([{ t: 'text', x: 10, y: 20, h: 30, s: 'Hi' }, { t: 'code128', x: 10, y: 60, height: 60, module: 3, data: 'AB' }], layout, measureTextPrim);
    const zpl = emitZpl(rot, { w: 300, h: 600 });
    expect(zpl).toContain('^A0R,30,30^FDHi^FS');
    expect(zpl).toMatch(/\^BCR,60,N,N,N,A\^FDAB\^FS/);
    expect(lintZpl(zpl, { size: { w: 300, h: 600 } }).errors).toEqual([]);
    const svg = renderSvg(rot, { w: 300, h: 600 });
    expect(svg).toContain(`translate(${layout.h - 20 - 30 + 30},10) rotate(90)`);
  });
});
