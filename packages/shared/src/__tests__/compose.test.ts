import { describe, expect, it } from 'vitest';
import { applyVariant, composeName, primaryValue } from '../compose-name.js';
import { LEGACY_CATEGORIES, TAXONOMY_SEED_V1, TAXONOMY_SEED_V2, currentCategoryCode, flattenSeed, matchVariant, unionSchema } from '../taxonomy.js';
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
  it('names a screw by its head', () => {
    const s = byCode('SCR');
    const params = { thread: 'M3', length: 10, material: 'A2 stainless', standard: 'DIN 912', drive: 'hex socket', head: 'socket cap' };
    const ctx = { noun: matchVariant(s.variants, params)?.noun ?? s.noun, schema: s.paramSchema, params };
    expect(composeName(ctx)).toBe('Socket head cap screw M3 × 10 mm hex socket A2 stainless (DIN 912)');
    expect(primaryValue(ctx)).toBe('M3×10');
    expect(matchVariant(s.variants, { head: 'Countersunk' })).toMatchObject({ noun: 'Countersunk screw', pictogram: 'screw-csk' });
    expect(matchVariant(s.variants, { screw_type: 'set/grub', head: 'none' })?.noun).toBe('Grub screw');
    expect(composeName({ noun: s.noun, schema: s.paramSchema, params: { thread: 'M4', length: 16 } })).toBe('Screw M4 × 16 mm');
  });
  it('does not say the noun twice', () => {
    const schema = [{ key: 'solder_type', label: 'Type', type: 'text' as const, inName: true }, { key: 'alloy', label: 'Alloy', type: 'text' as const, inName: true }];
    expect(composeName({ noun: 'Solder', schema, params: { solder_type: 'solder wire', alloy: 'Sn63Pb37' } })).toBe('Solder wire Sn63Pb37');
    expect(composeName({ noun: 'Cable', schema: [{ key: 'kind', label: 'Kind', type: 'text' as const, inName: true }], params: { kind: 'USB cable' } })).toBe('USB cable');
    // a longer word that merely starts with the noun is another word
    expect(composeName({ noun: 'Solder', schema, params: { solder_type: 'soldering flux' } })).toBe('Solder soldering flux');
  });
  it('handles imperial lengths', () => {
    const s = byCode('SCR');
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

describe('the regrouped category list', () => {
  const original = flattenSeed(TAXONOMY_SEED_V1);
  it('is two levels deep with unique codes, and every original category has a home', () => {
    expect(Math.max(...seed.map((r) => r.depth))).toBe(1);
    expect(new Set(seed.map((r) => r.seed.code)).size).toBe(seed.length);
    expect(seed.length).toBeLessThan(original.length);
    const codes = new Set(seed.map((r) => r.seed.code));
    for (const r of original) expect(codes.has(currentCategoryCode(r.seed.code)), r.seed.code).toBe(true);
    for (const l of Object.values(LEGACY_CATEGORIES)) for (const to of Object.values(l.route?.to ?? {})) expect(codes.has(to), to).toBe(true);
    expect(seed.filter((r) => r.depth === 0).map((r) => r.seed.name)).toEqual(['Electronics', 'Fasteners', 'Hardware', 'Mechanical parts', 'Tools', 'Mains wiring', 'Lighting', 'Batteries & power', 'Computers', 'Office', 'Plumbing & heating', 'Materials & supplies', '3D printing', 'Household', 'Unsorted']);
    // plain names: one thing, or two joined by "&"; never a list with commas or a slash
    for (const r of seed) expect(/[,/]/.test(r.seed.name) || (r.seed.name.match(/&/g) ?? []).length > 1, r.seed.name).toBe(false);
    // every category of the second list still has a home too
    for (const r of flattenSeed(TAXONOMY_SEED_V2)) expect(codes.has(currentCategoryCode(r.seed.code)), r.seed.code).toBe(true);
  });
  it('a folded category keeps every field of its parts and names each kind as before', () => {
    for (const r of original) {
      const now = byCode(currentCategoryCode(r.seed.code));
      if (LEGACY_CATEGORIES[r.seed.code]?.route || now.children?.length) continue; // split by value, or became a group
      for (const d of r.seed.paramSchema ?? []) expect(now.paramSchema!.some((x) => x.key === d.key), `${r.seed.code}.${d.key}`).toBe(true);
    }
    // an LED in "Diodes & LEDs": its own noun, pictogram and field order
    const dio = byCode('DIO');
    const led = { colour: 'red', package: '0603', vf: 2 };
    const kind = matchVariant(dio.variants, led)!;
    expect(kind).toMatchObject({ noun: 'LED', pictogram: 'led', label: 'LEDs', mpnInName: false });
    expect(composeName({ noun: kind.noun, schema: unionSchema(kind.schema, dio.paramSchema), params: led })).toBe('LED red 0603');
    expect(matchVariant(dio.variants, { diode_type: 'Schottky', vr: 40 })).toBeNull(); // a plain diode
    // what a form previews is what the server will store
    expect(composeName(applyVariant({ noun: dio.noun, schema: dio.paramSchema, params: led, includeMpn: true, mpn: 'LTST-C190' }, dio.variants))).toBe('LED red 0603');
    const scr = byCode('SCR');
    expect(composeName(applyVariant({ noun: scr.noun, schema: scr.paramSchema, params: { thread: 'M5', length: 20, head: 'button' } }, scr.variants))).toBe('Button head screw M5 × 20 mm');
    expect(composeName({ noun: dio.noun, schema: dio.paramSchema, params: { diode_type: 'Schottky', package: 'SOD-123' } })).toBe('Diode Schottky SOD-123');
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
    expect(r.categoryCode).toBe('SCR');
    expect(r.params.thread).toBe('M3');
    expect(r.params.head).toBe('socket cap');
  });
  it('tells household things from components that share a word', () => {
    const code = (description: string, categoryHints: string[] = []) => classifyPart({ categoryHints, description, parameters: {} }).categoryCode;
    expect(code('Philips LED bulb GU10 4.6W warm white')).toBe('BULB');
    expect(code('Netgear GS308 8-port gigabit network switch')).toBe('NET');
    expect(code('2 gang light switch white')).toBe('SOCK');
    expect(code('LED red 0603', ['LED Indication - Discrete'])).toBe('DIO');
    expect(code('Tactile switch 6x6mm')).toBe('SW');
    expect(code('15mm isolating valve')).toBe('VALVE');
    expect(code('AA alkaline battery')).toBe('BAT');
  });
});
