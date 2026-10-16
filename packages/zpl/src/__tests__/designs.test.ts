import { describe, expect, it } from 'vitest';
import { buildLabel, chooseDesign, designs, lintZpl, renderSvg, validatePrimitives, measureTextPrim } from '../index.js';
import { FIXTURES, SIZES } from './fixtures.js';

describe('every design × size × fixture', () => {
  for (const size of SIZES) {
    for (const [fname, fields] of Object.entries(FIXTURES)) {
      it(`${fname} on ${size.name}: valid geometry, lint-clean ZPL, SVG renders`, () => {
        const b = buildLabel(fields, size, { darkness: 20, speed: 3 });
        expect(b.design.kind).toBe(fields.kind);
        expect(b.problems).toEqual([]);
        const lint = lintZpl(b.zpl, { size: { w: size.w, h: size.h } });
        expect(lint.errors).toEqual([]);
        expect(b.zpl).not.toMatch(/\^GF|~DG/);
        expect(b.zpl).toContain('^CI28');
        expect(b.zpl).toContain('^MTT');
        expect(b.zpl).toContain('~SD20');
        expect(b.zpl).toContain('^PR3');
        // every label carries a QR of the url and the human short code
        expect(b.zpl).toContain(`^FDMA,${fields.qr_url}`.replace('^FDMA', '^FD' + (b.zpl.match(/\^BQN,2,\d+,(\w)/)?.[1] ?? 'M') + 'A'));
        expect(b.zpl).toContain(fields.short_code);
        // no ^FB in production designs (overflow would overprint)
        expect(b.zpl).not.toContain('^FB');
        const svg = renderSvg(b.primitives, size);
        expect(svg.startsWith('<svg')).toBe(true);
        expect(svg).toContain(`viewBox="0 0 ${size.w} ${size.h}"`);
      });
    }
  }
});

describe('item labels never show location; container labels show parent path and date', () => {
  it('item: no parent path text', () => {
    const f = { ...FIXTURES.resistor, parent_path: 'Workshop > Shelf 1 > Crate 5' };
    for (const size of SIZES.filter((s) => s.variant === 'item' || s.variant === 'compartment')) {
      const b = buildLabel(f, size);
      expect(b.zpl).not.toContain('Shelf 1');
    }
  });
  it('container: parent path and printed date present', () => {
    for (const size of SIZES.filter((s) => s.variant.startsWith('container') || s.variant === 'shelf')) {
      const b = buildLabel(FIXTURES.crate, size);
      expect(b.zpl).toContain('Shelf 1');
      expect(b.zpl).toContain('2026-10-16');
    }
  });
});

describe('text escaping', () => {
  it('hex-escapes ^ ~ _ \\ and substitutes glyphs font 0 lacks', () => {
    const b = buildLabel(FIXTURES.weird, SIZES[0]);
    expect(b.zpl).toContain('^FH\\^FD');
    expect(b.zpl).toContain('_5E');
    expect(b.zpl).toContain('_7E');
    expect(b.zpl).not.toMatch(/\^FD[^\n]*[…–›]/);
    expect(lintZpl(b.zpl, { size: SIZES[0] }).errors).toEqual([]);
  });
  it('ascii_safe substitutes Ω µ ×', () => {
    const b = buildLabel(FIXTURES.resistor, SIZES[0], { asciiSafe: true });
    expect(b.zpl).not.toContain('Ω');
    expect(b.zpl).toContain('10 kR');
  });
});

describe('chooseDesign', () => {
  it('picks by variant', () => {
    expect(chooseDesign({ w: 300, h: 300, variant: 'item' }, 'item').id).toBe('item-1x1');
    expect(chooseDesign({ w: 600, h: 300, variant: 'item' }, 'item').id).toBe('item-2x1');
    expect(chooseDesign({ w: 300, h: 150, variant: 'compartment' }, 'item').id).toBe('item-1x0.5');
    expect(chooseDesign({ w: 1200, h: 600, variant: 'container-small' }, 'container').id).toBe('container-4x2');
    expect(chooseDesign({ w: 900, h: 900, variant: 'container-small' }, 'container').id).toBe('container-3x3');
    expect(chooseDesign({ w: 1200, h: 1800, variant: 'container-large' }, 'container').id).toBe('container-4x6');
    expect(chooseDesign({ w: 1200, h: 300, variant: 'shelf' }, 'container').id).toBe('shelf-4x1');
    expect(chooseDesign({ w: 300, h: 300, variant: 'item' }, 'container').id).toBe('container-mini');
  });
  it('falls back to area/aspect for custom sizes', () => {
    expect(chooseDesign({ w: 600, h: 600 }, 'item').id).toBe('item-1x1');
    expect(chooseDesign({ w: 900, h: 300 }, 'item').id).toBe('item-2x1');
    expect(chooseDesign({ w: 1200, h: 900 }, 'container').id).toBe('container-3x3');
    expect(chooseDesign({ w: 1200, h: 1500 }, 'container').id).toBe('container-4x6');
    expect(chooseDesign({ w: 1200, h: 350 }, 'container').id).toBe('shelf-4x1');
    expect(chooseDesign({ w: 450, h: 450 }, 'container').id).toBe('container-mini');
  });
  it('every design has a nominal size that validates', () => {
    for (const d of Object.values(designs)) {
      const f = d.kind === 'item' ? FIXTURES.resistor : FIXTURES.crate;
      const prims = d.build(f, d.nominal);
      expect(validatePrimitives(prims, d.nominal, { measure: measureTextPrim })).toEqual([]);
    }
  });
});
