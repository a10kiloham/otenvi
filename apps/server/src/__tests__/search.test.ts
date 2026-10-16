import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testApp } from './helpers.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => {
  t = await testApp();
  const mk = (body: any) => t.api('POST', '/api/items', body);
  for (const r of [10, 47, 56, 100, 1000, 4700, 10000, 100000]) await mk({ category_code: 'RES', params: { resistance: r, power: '0.1W', tolerance: '1%', package: '0603' }, quantity: 50 });
  await mk({ category_code: 'RES', params: { resistance: 10000, power: '0.25W', tolerance: '5%', package: 'THT' }, quantity: 20 });
  await mk({ category_code: 'CAP', params: { capacitance: '100n', voltage: 50, dielectric: 'X7R', package: '0603' }, quantity: 500 });
  await mk({ category_code: 'CAP', params: { capacitance: '100n', voltage: 25, dielectric: 'X7R', package: '0402' }, quantity: 500 });
  await mk({ category_code: 'CAP', params: { capacitance: '10u', voltage: 25, dielectric: 'X5R', package: '1206' }, quantity: 200 });
  await mk({ category_code: 'DIO', params: { diode_type: 'Schottky', vr: 40, if: 1, package: 'SOD-123' }, mpn: '1N5819HW', manufacturer: 'Diodes Inc', quantity: 80, suppliers: [{ supplier: 'lcsc', supplier_part_number: 'C8598' }] });
  await mk({ category_code: 'FET', params: { fet_type: 'N-MOS', vds: 30, id: 5.8, package: 'SOT-23' }, mpn: 'AO3400A', quantity: 60 });
  for (const l of [6, 8, 10, 12, 16, 20]) await mk({ category_code: 'SHC', params: { thread: 'M3', length: l, material: 'A2 stainless' }, quantity: 40 });
  await mk({ category_code: 'SHC', params: { thread: 'M4', length: 10, material: 'A2 stainless' }, quantity: 40 });
  await mk({ category_code: 'NUT', params: { thread: 'M4', nut_type: 'nyloc' }, quantity: 40 });
  await mk({ category_code: 'HS', params: { diameter: 6, ratio: '2:1', colour: 'black' }, quantity: 3 });
  await mk({ category_code: 'MOD', params: { function: 'MCU board', chipset: 'ESP32-S3' }, mpn: 'ESP32-S3-DevKitC-1', quantity: 4 });
  await mk({ category_code: 'BRG', params: { bearing_size: '8×22×7', designation: '608', seals: '2RS' }, quantity: 20 });
});
afterAll(async () => { await t.close(); });

const top = async (q: string) => (await t.api('GET', `/api/search?q=${encodeURIComponent(q)}&limit=5`)).body;

describe('search ranking', () => {
  it('exact resistor value + package first, THT variant after', async () => {
    const r = await top('10k 0603');
    expect(r.results[0].name).toContain('10 kΩ');
    expect(r.results[0].package).toBe('0603');
    expect(r.results[0].match).toBe('exact');
    expect(r.took_ms).toBeLessThan(50);
  });
  it('nearest values for "50 ohm"', async () => {
    const r = await top('50 ohm');
    expect(r.results[0].primary_value).toBe('47 Ω');
    expect(r.results[0].match).toBe('close');
    expect(r.results[0].why).toContain('close to 50 Ω');
    expect(r.results[1].primary_value).toBe('56 Ω');
  });
  it('capacitors: exact voltage beats higher voltage, higher voltage still matches', async () => {
    const r = await top('100n 25V');
    expect(r.results[0].package).toBe('0402');
    expect(r.results[1].why).toContain('exceeds');
    expect(r.results.slice(0, 3).every((x: any) => x.category_code === 'CAP')).toBe(true);
  });
  it('fastener thread+length exact first then neighbours', async () => {
    const r = await top('M3x10 socket cap');
    expect(r.results[0].primary_value).toBe('M3×10');
    expect(r.results.slice(1, 3).map((x: any) => x.primary_value).sort()).toEqual(['M3×12', 'M3×8']);
  });
  it('category word + ratings finds the diode via unit matching', async () => {
    const r = await top('schottky 40V 1A');
    expect(r.results[0].mpn).toBe('1N5819HW');
  });
  it('matches MPN, supplier PN and short code exactly', async () => {
    expect((await top('AO3400A')).results[0].mpn).toBe('AO3400A');
    expect((await top('C8598')).results[0].mpn).toBe('1N5819HW');
    const it = (await top('AO3400A')).results[0];
    expect((await top(`I-${it.short_code}`)).results[0].id).toBe(it.id);
    expect((await top(`https://otenvi.example.com/q/${it.short_code}`)).results[0].id).toBe(it.id);
  });
  it('free text and synonyms', async () => {
    expect((await top('esp32')).results[0].mpn).toContain('ESP32');
    expect((await top('nyloc m4')).results[0].name).toContain('nyloc');
    expect((await top('heatshrink 6mm')).results[0].category_code).toBe('HS');
    expect((await top('bearing 8x22x7')).results[0].category_code).toBe('BRG');
  });
  it('returns facets and parsed query', async () => {
    const r = await top('resistor');
    expect(r.parsed.categoryCodes).toContain('RES');
    expect(r.results.length).toBeGreaterThan(3);
  });
});
