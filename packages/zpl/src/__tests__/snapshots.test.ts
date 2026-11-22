import { describe, expect, it } from 'vitest';
import { buildLabel } from '../index.js';
import { FIXTURES } from './fixtures.js';

const CASES: Array<[string, string, { w: number; h: number; variant: string; orientation?: 'portrait' | 'landscape' }]> = [
  ['item-1x1', 'resistor', { w: 300, h: 300, variant: 'item' }],
  ['item-2x1', 'screw', { w: 600, h: 300, variant: 'item' }],
  ['item-1x0.5', 'capacitor', { w: 300, h: 150, variant: 'compartment' }],
  ['container-mini', 'bag', { w: 300, h: 300, variant: 'item' }],
  ['container-4x2', 'crate', { w: 1200, h: 600, variant: 'container-small' }],
  ['container-3x3', 'crate', { w: 900, h: 900, variant: 'container-small' }],
  ['container-4x6', 'shelf', { w: 1200, h: 1800, variant: 'container-large' }],
  ['container-4x6', 'hintbox', { w: 1200, h: 1800, variant: 'container-large' }],
  ['container-4x6l', 'room', { w: 1200, h: 1800, variant: 'container-large', orientation: 'landscape' }],
  ['container-3x3', 'longbox', { w: 900, h: 900, variant: 'container-small' }],
  ['container-quarter', 'hintbox', { w: 900, h: 900, variant: 'container-quarter' }],
  ['container-quarter', 'longbox', { w: 900, h: 900, variant: 'container-quarter' }],
  ['shelf-4x1', 'shelf', { w: 1200, h: 300, variant: 'shelf' }],
];

describe('ZPL snapshots per design', () => {
  for (const [design, fx, size] of CASES) {
    it(`${design} (${fx})`, () => {
      const b = buildLabel(FIXTURES[fx], size, { darkness: 20, speed: 3 });
      expect(b.design.id).toBe(design);
      expect(b.zpl).toMatchSnapshot();
    });
  }
});
