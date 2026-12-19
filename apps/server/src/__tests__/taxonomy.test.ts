import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { LEGACY_CATEGORIES, TAXONOMY_SEED, TAXONOMY_SEED_V1, TAXONOMY_SEED_V2, flattenSeed } from '@inventory/shared';
import { openDb } from '../db/index.js';
import { one } from '../db/index.js';
import { createCategory, findCategoryByPath, getCategory, getCategoryByCode, listCategories, seedTaxonomy, updateCategory } from '../services/categories.js';
import { createContainer, containerSummary } from '../services/containers.js';
import { composedName, createItem, getItem, updateItem } from '../services/items.js';
import { search as searchItems } from '../services/search.js';
import { applyTaxonomyV2, applyTaxonomyV3 } from '../services/taxonomyV2.js';
import { run } from '../db/index.js';
import { testApp } from './helpers.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-tax-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('moving existing data to the regrouped category list', () => {
  const db = openDb(path.join(dir, 'v1.db'));
  // a database as it was: the original list, with a few things a person changed
  seedTaxonomy(db, TAXONOMY_SEED_V1);
  const code = (c: string) => getCategoryByCode(db, c)!;
  updateCategory(db, code('SHC').id, { synonyms: [...code('SHC').synonyms, 'allen'], param_schema: [...code('SHC').param_schema, { key: 'torque', label: 'Torque', type: 'text' }] });
  const precision = createCategory(db, { name: 'Precision resistors', code: 'PRES', parent_id: code('RES').id });
  const thermistors = createCategory(db, { name: 'Thermistors', code: 'NTC', parent_id: code('PAS').id });
  const box = createContainer(db, { name: 'Box', kind: 'box' }, () => {});
  const mk = (category_code: string, params: Record<string, unknown>, more: Record<string, unknown> = {}) => createItem(db, { category_code, params, quantity: 5, container_id: box.id, ...more });
  const screw = mk('SHC', { thread: 'M3', length: 10, material: 'A2 stainless' });
  const csk = mk('CSK', { thread: 'M4', length: 16 });
  const grub = mk('SET', { thread: 'M3', length: 4 });
  const led = mk('LED', { colour: 'red', package: '0603' });
  const diode = mk('DIO', { diode_type: 'Schottky', vr: 40, package: 'SOD-123' }, { mpn: '1N5819HW' });
  const fuse = mk('PROT', { prot_type: 'glass fuse', current: 5 });
  const pot = mk('POT', { resistance: '10k', pot_type: 'trimmer' });
  const battery = mk('PWR', { power_type: 'battery cell', cell_size: 'AA' });
  const adapter = mk('PWR', { power_type: 'wall adapter', voltage: 12 });
  const bulb = mk('ELEC', { elec_type: 'bulb', fitting: 'GU10' });
  const wago = mk('ELEC', { elec_type: 'Wago', rating: '32 A' });
  const mains = mk('ELEC', {}, { name: 'Odd mains thing' });
  const elbow = mk('PL', { fitting_type: 'elbow', size: '15 mm' });
  const valve = mk('PL', { fitting_type: 'valve ball', size: '15 mm' });
  const stepper = mk('LIN', { lin_type: 'stepper motor', size: 'NEMA 17' });
  const rail = mk('LIN', { lin_type: 'linear rail', size: 'MGN12' });
  const magnet = mk('MAG', {}, { name: 'Fridge magnets' });
  const ram = mk('PCPARTS', { part_type: 'RAM', capacity: '16 GB' });
  const ntc = createItem(db, { category_id: thermistors.id, name: 'NTC 10k', quantity: 1 });
  const fine = createItem(db, { category_id: precision.id, params: { resistance: '10k' }, quantity: 1 });
  const tagged = mk('ELEC', { elec_type: 'Wago' }, { name: 'Quickwire · Electrical (mains)' }); // the tag the app appends when a category is tapped
  const all = [screw, csk, grub, led, diode, fuse, pot, battery, adapter, bulb, wago, mains, elbow, valve, stepper, rail, magnet, ram, ntc, fine];
  const namesBefore = new Map(all.map((it) => [it.id, it.name]));

  const result = applyTaxonomyV2(db)!;
  const cat = (it: { id: string }) => getCategory(db, getItem(db, it.id)!.category_id!)!;

  it('leaves exactly the current list plus what the user created', () => {
    const seeded = flattenSeed(TAXONOMY_SEED);
    const now = listCategories(db);
    expect(now.map((c) => c.code).sort()).toEqual([...seeded.map((r) => r.seed.code), 'PRES', 'NTC'].sort());
    for (const r of seeded) expect(code(r.seed.code)).toMatchObject({ name: r.seed.name, path: r.path.join(' / '), depth: r.depth });
    for (const [from, l] of Object.entries(LEGACY_CATEGORIES)) if (l.to !== from && !seeded.some((r) => r.seed.code === from)) expect(one(db, 'SELECT id FROM categories WHERE code = ?', from), from).toBeUndefined();
    expect(result.removed).toBeGreaterThan(40);
    expect(applyTaxonomyV2(db)).toBeNull(); // once only
  });

  it('moves each item to the category that took over, saying what the old category said', () => {
    expect(cat(screw).code).toBe('SCR');
    expect(getItem(db, screw.id)!.params).toMatchObject({ head: 'socket cap', thread: 'M3' });
    expect(getItem(db, csk.id)!.params.head).toBe('countersunk');
    expect(getItem(db, grub.id)!.params.screw_type).toBe('set/grub');
    expect([led, diode].map((x) => cat(x).code)).toEqual(['DIO', 'DIO']);
    expect(cat(fuse).code).toBe('SW');
    expect(cat(pot).code).toBe('RES');
    expect(cat(magnet).code).toBe('SPR');
    // categories that were split send each item by what it is
    expect([battery, adapter].map((x) => cat(x).code)).toEqual(['BAT', 'PWR']);
    expect([bulb, wago, mains].map((x) => cat(x).code)).toEqual(['BULB', 'TERM', 'ELEC']);
    expect([elbow, valve].map((x) => cat(x).code)).toEqual(['PFIT', 'VALVE']);
    expect([stepper, rail].map((x) => cat(x).code)).toEqual(['MOT', 'BRG']);
    expect(cat(ram).code).toBe('MBD');
    expect(cat(bulb).path).toBe('Lighting / Light bulbs');
  });

  it('renames nothing, and auto-composed names still compose the same', () => {
    for (const it of all) expect(getItem(db, it.id)!.name, namesBefore.get(it.id)).toBe(namesBefore.get(it.id));
    expect(namesBefore.get(screw.id)).toBe('Socket head cap screw M3 × 10 mm A2 stainless');
    expect(namesBefore.get(led.id)).toBe('LED red 0603');
    expect(namesBefore.get(fuse.id)).toBe('Glass fuse 5 A'); // not "Fuse glass fuse": the noun is not said twice
    // folded categories compose exactly as before, so those items stay auto-named
    for (const it of [screw, csk, grub, led, diode, fuse, pot, elbow, rail, ram, fine]) expect(composedName(db, getItem(db, it.id)!), namesBefore.get(it.id)).toBe(namesBefore.get(it.id));
    for (const it of [screw, csk, grub, led, diode, fuse, pot, elbow, rail, fine]) expect(getItem(db, it.id)!.name_auto, namesBefore.get(it.id)).toBe(1);
    // an item sent on to a new category would be composed differently there ("Electrical bulb" → "Bulb GU10"): its name is kept
    const kept = [battery, adapter, bulb, wago, valve, stepper];
    for (const it of kept) expect(getItem(db, it.id)!.name_auto, namesBefore.get(it.id)).toBe(0);
    expect(result.kept_names).toBe(kept.length);
    // editing one still gives the name its kind would have had
    expect(updateItem(db, led.id, { params: { colour: 'green', package: '0603' } }).name).toBe('LED green 0603');
    expect(updateItem(db, screw.id, { params: { ...getItem(db, screw.id)!.params, length: 12 } }).name).toBe('Socket head cap screw M3 × 12 mm A2 stainless');
  });

  it('carries over what the user added and keeps their own categories', () => {
    expect(code('SCR').synonyms).toContain('allen');
    expect(code('SCR').param_schema.map((d) => d.key)).toContain('torque');
    expect(getCategory(db, precision.id)!.path).toBe('Electronics / Resistors / Precision resistors');
    expect(getCategory(db, thermistors.id)!.path).toBe('Electronics / Thermistors');
    expect(cat(ntc).id).toBe(thermistors.id);
    expect(code('SHC').code).toBe('SCR'); // an old code still finds its new home
    expect(getItem(db, tagged.id)!.name).toBe('Quickwire'); // the category tag is taken off the name; the category itself stays on the item
    expect(cat(tagged).code).toBe('TERM');
    expect(containerSummary(db, box.id).groups.map((g) => g.label)).toContain('Quickwire');
  });

  it('keeps search and container contents as specific as before', () => {
    const r = searchItems(db, 'socket head cap m3');
    expect(r.results[0]!.id).toBe(screw.id);
    expect(searchItems(db, 'countersunk m4').results[0]!.id).toBe(csk.id);
    expect(searchItems(db, 'red led').results[0]!.id).toBe(led.id);
    const labels = containerSummary(db, box.id).groups.map((g) => g.label);
    expect(labels).toEqual(expect.arrayContaining(['Socket head cap', 'Countersunk', 'LEDs', 'Diodes & LEDs', 'Fridge magnets']));
    expect(labels).not.toContain('Screws & bolts');
  });
});

describe('moving from the second list to the plainer one', () => {
  const db = openDb(path.join(dir, 'v2.db'));
  // a database on the second list, as the live one was
  seedTaxonomy(db, TAXONOMY_SEED_V2);
  run(db, "INSERT INTO schema_migrations (name, applied_at) VALUES ('0008_taxonomy_v2_data', '2026-11-16T00:00:00Z')");
  const code = (c: string) => getCategoryByCode(db, c)!;
  const idOf = (c: string) => one<{ id: string }>(db, 'SELECT id FROM categories WHERE code = ?', c)!.id;
  updateCategory(db, idOf('OFF'), { synonyms: [...getCategory(db, idOf('OFF'))!.synonyms, 'gridfinity bin'] });
  const box = createContainer(db, { name: 'Box', kind: 'box' }, () => {});
  const mk = (c: string, params: Record<string, unknown>, more: Record<string, unknown> = {}) => createItem(db, { category_id: idOf(c), params, quantity: 2, container_id: box.id, ...more });
  const resistor = mk('RES', { resistance: '10k', package: '0603' });
  const stat = mk('TSTAT', { hvac_type: 'room thermostat' }, { name: 'Fujitsu Thermostats' });
  const rack = mk('CASE', {}, { name: 'Rackmount Corners' });
  const marker = mk('OFF', { office_type: 'marker', colour: 'black' });
  const bag = mk('OFF', { pack_type: 'grip seal bag', size: '75x100 mm' });
  const storage = mk('OFF', {}, { name: 'Small clear plastic storage box' });
  const tablet = mk('AV', { av_type: 'tablet' }, { name: 'Old iPad' });
  const tagged = mk('BAT', {}, { name: 'Batteries · Batteries & chargers' });
  const dotted = mk('WIR', {}, { name: 'Red · blue pair' });
  const bulb = mk('BULB', { fitting: 'GU10' }, { name: 'Hue white old · Light bulbs' });
  const before = new Map([resistor, marker, bag].map((it) => [it.id, it.name]));
  const bulbCategory = idOf('BULB');

  const result = applyTaxonomyV3(db)!;
  const cat = (it: { id: string }) => getCategory(db, getItem(db, it.id)!.category_id!)!;

  it('leaves exactly the current list, under its new names and groups', () => {
    const seeded = flattenSeed(TAXONOMY_SEED);
    expect(listCategories(db).map((c) => c.code).sort()).toEqual(seeded.map((r) => r.seed.code).sort());
    for (const r of seeded) expect(code(r.seed.code)).toMatchObject({ name: r.seed.name, path: r.path.join(' / '), depth: r.depth });
    expect(code('BULB')).toMatchObject({ id: bulbCategory, path: 'Lighting / Light bulbs' }); // the same category, so what the phone remembers about it still applies
    expect(code('HEAT').path).toBe('Plumbing & heating / Heating & thermostats');
    expect(result.removed).toBe(7);
    expect(applyTaxonomyV3(db)).toBeNull(); // once only
  });

  it('moves the items of folded and split categories, and renames nothing that was composed', () => {
    expect(cat(stat).code).toBe('HEAT');
    expect(cat(rack).code).toBe('MBD');
    expect(cat(marker).code).toBe('STAT');
    expect(cat(bag).code).toBe('OFF');
    expect(cat(storage).code).toBe('OFF');
    expect(cat(tablet).code).toBe('PHONE');
    expect(cat(resistor).path).toBe('Electronics / Resistors');
    for (const [id, name] of before) expect(getItem(db, id)!.name, name).toBe(name);
    expect(getItem(db, marker.id)!.name).toBe('Office supply marker black');
    expect(code('TSTAT').code).toBe('HEAT'); // a retired code still finds its new home
    expect(code('HEAT').param_schema.find((d) => d.key === 'hvac_type')!.enumValues).toEqual(expect.arrayContaining(['radiator', 'room thermostat']));
  });

  it('takes the category tag off typed names and keeps what the owner added', () => {
    expect(getItem(db, tagged.id)!.name).toBe('Batteries');
    expect(cat(tagged).code).toBe('BAT');
    expect(getItem(db, bulb.id)!.name).toBe('Hue white old');
    expect(getItem(db, dotted.id)!.name).toBe('Red · blue pair'); // not a category: left alone
    expect(result.untagged).toBe(2);
    expect(code('OFF').synonyms).toContain('gridfinity bin');
    expect(code('OFF').synonyms).not.toContain('stationery');
    expect(code('STAT').synonyms).toContain('stationery');
    expect(searchItems(db, 'batteries').results.some((r) => r.id === tagged.id)).toBe(true);
  });

  it('still finds a category by its old name or path', () => {
    expect(findCategoryByPath(db, 'Heating, ventilation & AC / Thermostats & controls')!.path).toBe('Plumbing & heating / Heating & thermostats');
    expect(findCategoryByPath(db, 'Electronics / Resistors & pots')!.code).toBe('RES');
    expect(findCategoryByPath(db, 'Graphics & expansion cards')!.code).toBe('MBD');
  });
});

describe('a new database', () => {
  it('starts with the regrouped list and old codes still work', async () => {
    const t = await testApp();
    try {
      const cats = (await t.api('GET', '/api/categories')).body as Array<{ code: string; depth: number }>;
      expect(cats.map((c) => c.code).sort()).toEqual(flattenSeed(TAXONOMY_SEED).map((r) => r.seed.code).sort());
      expect(Math.max(...cats.map((c) => c.depth))).toBe(1);
      const it = (await t.api('POST', '/api/items', { category_code: 'BHC', params: { thread: 'M5', length: 20 }, quantity: 10 })).body;
      expect(it).toMatchObject({ category_code: 'SCR', name: 'Button head screw M5 × 20 mm' });
      expect(it.params.head).toBe('button');
    } finally { await t.close(); }
  });
});
