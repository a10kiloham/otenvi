import { describe, expect, it } from 'vitest';
import { composeName, primaryValue } from '../compose-name.js';
import { flattenSeed } from '../taxonomy.js';
import { classifyPart } from '../classify.js';
import { normaliseParams } from '../params.js';

const seed = flattenSeed();
const byCode = (c: string) => seed.find((r) => r.seed.code === c)!.seed;

describe('composeName', () => {
  it('names a resistor', () => {
    const s = byCode('RES');
    const ctx = { noun: s.noun, schema: s.paramSchema, params: { resistance: '10k', power: '1W', tolerance: '1%', package: '0603', technology: 'thick film' } };
    expect(composeName(ctx)).toBe('Resistor 10 kΩ 1 W 1% 0603 thick film');
    expect(primaryValue(ctx)).toBe('10 kΩ');
  });
  it('names a screw', () => {
    const s = byCode('SHC');
    const ctx = { noun: s.noun, schema: s.paramSchema, params: { thread: 'M3', length: 10, material: 'A2 stainless', standard: 'DIN 912', drive: 'hex socket' } };
    expect(composeName(ctx)).toBe('Socket head cap screw M3 × 10 mm hex socket A2 stainless (DIN 912)');
    expect(primaryValue(ctx)).toBe('M3×10');
  });
  it('handles imperial lengths', () => {
    const s = byCode('HEX');
    const ctx = { noun: s.noun, schema: s.paramSchema, params: { thread: '1/4-20', length: '3/4"' } };
    expect(primaryValue(ctx)).toBe('1/4-20×19.05');
  });
  it('normalises params', () => {
    const rows = normaliseParams({ resistance: '4k7', length: '10', weird_new_field: 'hello', count: 5 }, byCode('RES').paramSchema);
    expect(rows.find((r) => r.key === 'resistance')!.numeric_value).toBe(4700);
    expect(rows.find((r) => r.key === 'length')!.numeric_value).toBeCloseTo(0.01);
    expect(rows.find((r) => r.key === 'weird_new_field')!.text_value).toBe('hello');
    expect(rows.find((r) => r.key === 'count')!.numeric_value).toBe(5);
  });
});

describe('classifyPart', () => {
  it('classifies a Digi-Key style resistor', () => {
    const r = classifyPart({ categoryHints: ['Resistors', 'Chip Resistor - Surface Mount'], description: 'RES 10K OHM 1% 1/10W 0603', parameters: { Resistance: '10 kOhms', Tolerance: '±1%', 'Power (Watts)': '0.1W, 1/10W', 'Package / Case': '0603 (1608 Metric)', Composition: 'Thick Film' } });
    expect(r.categoryCode).toBe('RES');
    expect(r.params.resistance).toBe('10 kOhms');
    expect(r.package).toBe('0603');
    expect(r.confidence).toBeGreaterThan(0.6);
  });
  it('classifies a fastener from description', () => {
    const r = classifyPart({ categoryHints: ['Socket Screws'], description: 'M3 x 10mm Socket Head Cap Screw A2 Stainless DIN 912', parameters: {} });
    expect(r.categoryCode).toBe('SHC');
    expect(r.params.thread).toBe('M3');
  });
});
