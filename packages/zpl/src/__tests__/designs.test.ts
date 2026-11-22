import { describe, expect, it } from 'vitest';
import { bounds, buildLabel, chooseDesign, designs, lintZpl, renderSvg, validatePrimitives, measureTextPrim, qrModules, type QrPrim, type TextPrim } from '../index.js';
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
  it('container: parent path present; the distance-reading designs print no date', () => {
    for (const size of SIZES.filter((s) => s.variant.startsWith('container') || s.variant === 'shelf')) {
      const b = buildLabel(FIXTURES.crate, size);
      expect(b.zpl).toContain('Shelf 1');
      if (['container-4x6', 'container-4x6l', 'container-3x3', 'container-quarter'].includes(b.design.id)) expect(b.zpl).not.toContain('2026-10-16');
      else expect(b.zpl).toContain('2026-10-16');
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
    expect(chooseDesign({ w: 900, h: 900, variant: 'container-quarter' }, 'container').id).toBe('container-quarter');
    expect(chooseDesign({ w: 1200, h: 1800, variant: 'container-large' }, 'container').id).toBe('container-4x6');
    expect(chooseDesign({ w: 1800, h: 1200, variant: 'container-large' }, 'container').id).toBe('container-4x6l');
    expect(chooseDesign({ w: 1200, h: 300, variant: 'shelf' }, 'container').id).toBe('shelf-4x1');
    expect(chooseDesign({ w: 300, h: 300, variant: 'item' }, 'container').id).toBe('container-mini');
  });
  it('falls back to area/aspect for custom sizes', () => {
    expect(chooseDesign({ w: 600, h: 600 }, 'item').id).toBe('item-1x1');
    expect(chooseDesign({ w: 900, h: 300 }, 'item').id).toBe('item-2x1');
    expect(chooseDesign({ w: 1200, h: 900 }, 'container').id).toBe('container-3x3');
    expect(chooseDesign({ w: 1200, h: 1500 }, 'container').id).toBe('container-4x6');
    expect(chooseDesign({ w: 1800, h: 1200 }, 'container').id).toBe('container-4x6l');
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

describe('Quarter 3x3: only the top-left quarter of the 3x3 is printed', () => {
  const Q = { name: 'Quarter 3x3', w: 900, h: 900, variant: 'container-quarter' as const };
  const texts = (b: ReturnType<typeof buildLabel>) => b.primitives.filter((p): p is TextPrim => p.t === 'text');
  it('everything but the two cut lines stays 2 mm inside the quarter, on the full 3x3 media', () => {
    for (const fx of ['hintbox', 'groupcrate', 'room', 'longbox', 'crate', 'shelf', 'bag', 'emptybox', 'nothing']) {
      const b = buildLabel(FIXTURES[fx], Q);
      expect(b.design.id).toBe('container-quarter');
      expect(b.size).toEqual({ w: 900, h: 900 });
      expect(b.zpl).toContain('^PW900');
      expect(b.zpl).toContain('^LL900');
      expect(b.problems, fx).toEqual([]);
      const guides = b.primitives.filter((p) => p.t === 'line');
      expect(guides).toEqual([{ t: 'line', x: 450, y: 12, len: 441, th: 3, dir: 'v' }, { t: 'line', x: 12, y: 450, len: 438, th: 3, dir: 'h' }]);
      for (const p of b.primitives.filter((x) => x.t !== 'line')) {
        const bb = bounds(p, measureTextPrim);
        expect(bb.x, `${fx} ${p.t} left`).toBeGreaterThanOrEqual(12);
        expect(bb.y, `${fx} ${p.t} top`).toBeGreaterThanOrEqual(12);
        expect(bb.x + bb.w, `${fx} ${p.t} right`).toBeLessThanOrEqual(450 - 24);
        expect(bb.y + bb.h, `${fx} ${p.t} bottom`).toBeLessThanOrEqual(450 - 24);
      }
    }
  });
  it('carries the same things as the 3x3: identifier largest, name, contents, one QR a phone reads, code and path', () => {
    const b = buildLabel(FIXTURES.hintbox, Q);
    const id = texts(b).find((p) => p.s === 'B12')!;
    expect(id.rev).toBe(true);
    expect(id.h).toBe(Math.max(...texts(b).map((p) => p.h)));
    expect(id.h).toBeGreaterThanOrEqual(80);
    expect(texts(b).some((p) => p.s === 'SMD passives')).toBe(true);
    expect(texts(b).some((p) => p.s.startsWith('Resistors & capacitors'))).toBe(true);
    expect(texts(b).some((p) => p.s === 'C-B12QX')).toBe(true);
    expect(texts(b).some((p) => p.s.startsWith('Workshop > Shelf 1'))).toBe(true);
    const qrs = b.primitives.filter((p): p is QrPrim => p.t === 'qr');
    expect(qrs).toHaveLength(1);
    expect(qrs[0].mag).toBeGreaterThanOrEqual(5);
    expect(b.primitives.some((p) => p.t === 'code128')).toBe(false);
    // a structured code fills the plate; a long list ends in "+N" and never runs into the QR or the code
    const long = buildLabel({ ...FIXTURES.shelf, zone_code: '', short_code: 'US-B001', qr_url: 'https://otenvi.example.com/q/US-B001' }, Q);
    expect(texts(long).find((p) => p.s === 'US-B001' && p.rev)!.h).toBeGreaterThanOrEqual(80);
    const rows = texts(long).filter((p) => p.s.includes('Category group'));
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows[rows.length - 1].s).toMatch(/, \+\d+$/);
    const q = long.primitives.find((p): p is QrPrim => p.t === 'qr')!;
    const code = texts(long).find((p) => p.s === 'US-B001' && !p.rev)!;
    for (const row of rows) {
      if (row.y + row.h > q.y) expect(row.x + measureTextPrim(row), row.s).toBeLessThanOrEqual(q.x);
      expect(row.y + row.h, row.s).toBeLessThanOrEqual(code.y);
    }
  });
  it('the quarter follows the media: a quarter of any size, never over the middle', () => {
    for (const size of [{ w: 1200, h: 1200 }, { w: 1200, h: 1800 }, { w: 901, h: 901 }]) {
      const b = buildLabel(FIXTURES.groupcrate, { ...size, variant: 'container-quarter' });
      expect(b.problems, JSON.stringify(size)).toEqual([]);
      const qw = Math.floor(size.w / 2), qh = Math.floor(size.h / 2);
      for (const p of b.primitives.filter((x) => x.t !== 'line')) {
        const bb = bounds(p, measureTextPrim);
        expect(bb.x + bb.w).toBeLessThanOrEqual(qw - 24);
        expect(bb.y + bb.h).toBeLessThanOrEqual(qh - 24);
      }
    }
  });
});

describe('container labels for distance reading', () => {
  const C = [
    { name: '4x6', w: 1200, h: 1800, variant: 'container-large' as const },
    { name: '4x6 landscape', w: 1200, h: 1800, variant: 'container-large' as const, orientation: 'landscape' as const },
    { name: '3x3', w: 900, h: 900, variant: 'container-small' as const },
  ];
  const texts = (b: ReturnType<typeof buildLabel>) => b.primitives.filter((p): p is TextPrim => p.t === 'text');
  it('box identifier is the zone code (else the short code without prefix) and dominates the label', () => {
    for (const size of C) {
      const b = buildLabel(FIXTURES.hintbox, size);
      const id = texts(b).find((p) => p.s === 'B12');
      expect(id, size.name).toBeTruthy();
      expect(id!.h).toBe(Math.max(...texts(b).map((p) => p.h)));
      expect(id!.h).toBeGreaterThanOrEqual(size.name === '3x3' ? 200 : 300);
      const b2 = buildLabel(FIXTURES.longbox, size);
      expect(texts(b2).some((p) => p.s === 'LNG77')).toBe(true);
    }
    // portrait 4x6: a 5-character code still prints >= 300 dots
    expect(texts(buildLabel(FIXTURES.longbox, C[0])).find((p) => p.s === 'LNG77')!.h).toBeGreaterThanOrEqual(300);
  });
  it('one QR per label, >= 8-dot modules on 4x6 and >= 6 on 3x3, with the short code and no Code 128', () => {
    for (const size of C) for (const fx of ['hintbox', 'groupcrate', 'room', 'longbox', 'crate', 'shelf', 'emptybox', 'nothing']) {
      const b = buildLabel(FIXTURES[fx], size);
      const qrs = b.primitives.filter((p): p is QrPrim => p.t === 'qr');
      expect(qrs, `${fx} ${size.name}`).toHaveLength(1);
      expect(qrs[0].mag).toBeGreaterThanOrEqual(size.name === '3x3' ? 6 : 8);
      expect(b.primitives.some((p) => p.t === 'code128')).toBe(false);
      expect(b.zpl).toContain(FIXTURES[fx].short_code);
      expect(b.problems).toEqual([]);
    }
  });
  it('content: one comma-separated list (hint, then children, then groups) over as many rows as fit, with a +N tail', () => {
    const b = buildLabel(FIXTURES.hintbox, C[0]);
    const hint = texts(b).find((p) => p.s.startsWith('Resistors & capacitors'));
    expect(hint).toBeTruthy();
    expect(texts(b).some((p) => p.s.includes('Resistors 0603'))).toBe(true); // groups follow the hint now
    const r = buildLabel(FIXTURES.room, C[0]);
    expect(texts(r).some((p) => p.s.includes('Shelf 1, Shelf 2'))).toBe(true);
    const cr = buildLabel(FIXTURES.crate, C[0]);
    const kids = texts(cr).find((p) => p.s.startsWith('Bag 1'));
    const groups = texts(cr).find((p) => p.s.includes('Resistors 0603/0805'));
    expect(kids && groups).toBeTruthy();
    expect(groups!.y).toBeGreaterThanOrEqual(kids!.y);
    expect(kids!.s).toContain(', ');
    for (const size of C) {
      const s = buildLabel(FIXTURES.shelf, size);
      const rows = texts(s).filter((p) => p.s.includes('Category group'));
      expect(rows.length, size.name).toBeGreaterThanOrEqual(size.name === '3x3' ? 3 : size.orientation ? 4 : 5);
      expect(rows[rows.length - 1].s).toMatch(/, \+\d+$/);
      // rows never collide with the QR or the short code (checked in portrait coordinates)
      if (size.orientation === 'landscape') continue;
      const q = s.primitives.find((p): p is QrPrim => p.t === 'qr')!;
      const code = texts(s).find((p) => p.s === FIXTURES.shelf.short_code)!;
      for (const row of rows) {
        const right = row.x + measureTextPrim(row);
        if (row.y + row.h > q.y) expect(right, `${size.name} row "${row.s}"`).toBeLessThanOrEqual(q.x);
        expect(row.y + row.h, `${size.name} row "${row.s}" vs code`).toBeLessThanOrEqual(code.y);
      }
    }
  });
  it('rows grow to use the space when every term fits', () => {
    const few = buildLabel(FIXTURES.longbox, C[0]);
    const many = buildLabel(FIXTURES.shelf, C[0]);
    const rowH = (b: ReturnType<typeof buildLabel>, m: string) => texts(b).find((p) => p.s.includes(m))!.h;
    expect(rowH(few, 'Brackets')).toBeGreaterThan(rowH(many, 'Category group'));
  });
  it('no WORKSHOP header when header_text is empty; path stays, no date ever', () => {
    const f = { ...FIXTURES.groupcrate, header_text: '', owner_initials: '' };
    for (const size of C) {
      const b = buildLabel(f, size);
      expect(b.zpl).not.toContain('WORKSHOP');
      expect(b.zpl).toContain('Shelf 2');
      expect(b.zpl).not.toContain('printed');
    }
  });
  it('the identifier plate is only as wide as the identifier (less black), to the 24-dot edge margin', () => {
    const b = buildLabel(FIXTURES.crate, C[0]);
    const plate = b.primitives.find((p) => p.t === 'box' && p.th >= Math.min(p.w, p.h))!;
    expect(plate.t === 'box' && plate.x).toBe(24);
    expect(plate.t === 'box' && plate.y).toBe(24);
    expect(plate.t === 'box' && plate.w).toBeLessThan(600);
    expect(texts(b).some((p) => p.s === 'CRATE' && !p.rev)).toBe(true); // kind caption beside the plate, black
    const name = texts(b).find((p) => p.s === 'Crate 5')!;
    expect(name.x).toBeGreaterThan(plate.t === 'box' ? plate.x + plate.w : 0); // name starts beside the plate
    expect(name.y + name.h).toBeLessThanOrEqual(24 + (plate.t === 'box' ? plate.h : 0));
    // a long name wraps beside the plate and overflows onto one full-width line under it
    const lb = buildLabel(FIXTURES.longbox, C[0]);
    const nameRows = texts(lb).filter((p) => !p.rev && p.role !== 'code' && p.h >= 60 && /Assorted|brackets|mounting|CNC|enclosure|rebuild|hardware/.test(p.s));
    expect(nameRows.length).toBeGreaterThanOrEqual(2);
    expect(nameRows.some((p) => p.x === 24)).toBe(true);
  });
  it('landscape 4x6: laid out 1800x1200, emitted into ^PW1200 ^LL1800 with rotated fields inside the margin', () => {
    const b = buildLabel(FIXTURES.room, C[1]);
    expect(b.design.id).toBe('container-4x6l');
    expect(b.orientation).toBe('landscape');
    expect(b.layout).toEqual({ w: 1800, h: 1200 });
    expect(b.size).toEqual({ w: 1200, h: 1800 });
    expect(b.zpl).toContain('^PW1200');
    expect(b.zpl).toContain('^LL1800');
    expect(b.zpl).toMatch(/\^A0R,/);
    expect(b.zpl).not.toMatch(/\^A0N,/);
    expect(validatePrimitives(b.primitives, b.size, { measure: measureTextPrim })).toEqual([]);
    expect(lintZpl(b.zpl, { size: b.size }).errors).toEqual([]);
    // the plate (left column of the layout) ends up across the top of the physical label
    const plate = b.primitives.find((p) => p.t === 'box' && p.th >= Math.min(p.w, p.h))!;
    expect(plate.t === 'box' && plate.y).toBe(24);
    expect(plate.t === 'box' && plate.x + plate.w).toBe(1200 - 24);
    // QR is square and unrotated, on the physical bottom-right → layout right edge
    const q = b.primitives.find((p): p is QrPrim => p.t === 'qr')!;
    expect(q.x + q.mag * qrModules(q.data, q.ecc)).toBeLessThanOrEqual(1200 - 12);
    const svg = renderSvg(b.primitives, b.size);
    expect(svg).toContain('rotate(90)');
    expect(svg).toContain('viewBox="0 0 1200 1800"');
  });
});
