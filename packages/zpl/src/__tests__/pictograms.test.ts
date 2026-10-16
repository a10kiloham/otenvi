import { describe, expect, it } from 'vitest';
import { compose, pictogramCatalog, PICTOGRAM_NAMES } from '../pictograms/index.js';
import { insideBox, validatePrimitives, type Box } from '../primitives.js';
import { emitZpl } from '../emit-zpl.js';
import { renderSvg } from '../render-svg.js';
import { lintZpl } from '../lint.js';

/** deterministic PRNG so failures are reproducible */
function rng(seed: number) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; }; }

const PARAM_POOL: Array<Record<string, unknown>> = [
  {}, { thread: 'M3', length: 0.01 }, { thread: 'M8', length: 0.08, drive: 'hex external' }, { thread: '#6-32', length: 0.5 }, { length: 'twelve' }, { thread: 'M2', length: 0.004, drive: 'Torx' },
  { head: 'countersunk', drive: 'Pozi', length: 0.03, screw_type: 'wood' }, { nut_type: 'nyloc' }, { nut_type: 'wing' }, { washer_type: 'spring' }, { package: '0402' }, { package: 'QFN-48', pins: 48 },
  { package: 'TO-220' }, { package: 'SOT-23' }, { pins: 2 }, { pins: 40 }, { teeth: 3 }, { teeth: 99 }, { shape: 'block' }, { dielectric: 'electrolytic' }, { switch_type: 'rocker' }, { cell: 'CR2032' },
  { fitting_type: 'elbow' }, { lin_type: 'stepper motor' }, { drive: 'slotted', head: 'thumb' }, { drive: 'square' }, { full_thread: true, thread: 'M5', length: 0.05 },
];

describe('pictogram geometry', () => {
  it('50 random name/param/box combos stay inside their box and respect minimum sizes', () => {
    const r = rng(42);
    const names = [...PICTOGRAM_NAMES, 'unknown-thing'];
    for (let i = 0; i < 50; i++) {
      const name = names[Math.floor(r() * names.length)];
      const params = PARAM_POOL[Math.floor(r() * PARAM_POOL.length)];
      const w = 24 + Math.floor(r() * 280), h = 24 + Math.floor(r() * 280);
      const box: Box = { x: 12 + Math.floor(r() * 50), y: 12 + Math.floor(r() * 50), w, h };
      const prims = compose(name, params, box, { code: 'ABC' });
      expect(insideBox(prims, box), `${name} ${JSON.stringify(params)} in ${JSON.stringify(box)}`).toEqual([]);
      const errs = validatePrimitives(prims, { w: box.x + box.w + 12, h: box.y + box.h + 12 }, { margin: 0 });
      expect(errs, `${name} ${JSON.stringify(params)}`).toEqual([]);
      for (const p of prims) expect(['box', 'line', 'circle', 'ellipse', 'diagonal', 'text']).toContain(p.t);
    }
  });
  it('every catalog sample composes without throwing, in normal and reversed mode, and emits lint-clean ZPL', () => {
    for (const entry of pictogramCatalog) {
      for (const s of entry.samples) {
        const prims = compose(entry.name, s.params, { x: 20, y: 20, w: 200, h: 200 });
        const rev = compose(entry.name, s.params, { x: 20, y: 20, w: 120, h: 60 }, { rev: true });
        if (entry.name !== 'unknown') expect(prims.length, entry.name).toBeGreaterThan(0);
        expect(insideBox(prims, { x: 20, y: 20, w: 200, h: 200 })).toEqual([]);
        expect(insideBox(rev, { x: 20, y: 20, w: 120, h: 60 })).toEqual([]);
        const zpl = emitZpl(prims, { w: 240, h: 240 });
        expect(lintZpl(zpl, { size: { w: 240, h: 240 } }).errors).toEqual([]);
        expect(zpl).not.toMatch(/\^GF/);
        expect(renderSvg(prims, { w: 240, h: 240 })).toContain('<svg');
      }
    }
  });
  it('degrades gracefully: tiny boxes produce nothing, unknown names produce the generic frame', () => {
    expect(compose('screw-cap', { thread: 'M3' }, { x: 0, y: 0, w: 8, h: 8 })).toEqual([]);
    const g = compose('no-such-pictogram', {}, { x: 10, y: 10, w: 100, h: 100 }, { code: 'RES' });
    expect(g.some((p) => p.t === 'text' && p.s === 'RES')).toBe(true);
    expect(g.some((p) => p.t === 'box')).toBe(true);
  });
  it('screw length scales the shank (longer screw → taller drawing of the shank)', () => {
    const short = compose('screw-profile', { thread: 'M4', length: 0.008 }, { x: 0, y: 0, w: 100, h: 300 });
    const long = compose('screw-profile', { thread: 'M4', length: 0.04 }, { x: 0, y: 0, w: 100, h: 300 });
    const shank = (ps: typeof short) => ps.filter((p) => p.t === 'box' && p.th < Math.min(p.w, p.h)).map((p) => (p.t === 'box' ? p.h : 0)).reduce((a, b) => Math.max(a, b), 0);
    expect(shank(long)).toBeGreaterThan(shank(short));
  });
});
