import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { indexOffline, offlineContainer, offlineContainers, offlineContents, offlineCounts, offlineItem, offlineItems, offlineResolve, offlineSearch, offlineTree } from '@inventory/shared';
import type { OfflineIndex, OfflineSnapshot } from '@inventory/shared';
import { testApp } from './helpers.js';

let t: Awaited<ReturnType<typeof testApp>>;
let snap: OfflineSnapshot;
let ix: OfflineIndex;
const ids: Record<string, string> = {};

const take = async () => { snap = (await t.api('GET', '/api/offline')).body; ix = indexOffline(snap); };

beforeAll(async () => {
  t = await testApp();
  const box = async (key: string, body: any) => { ids[key] = (await t.api('POST', '/api/containers', body)).body.id; return ids[key]!; };
  const garage = await box('garage', { name: 'Garage', kind: 'room', zone_code: 'GAR' });
  const shelf = await box('shelf', { name: 'Shelf A', kind: 'shelf', parent_id: garage });
  const smd = await box('smd', { name: 'SMD parts box', kind: 'box', parent_id: shelf, content_hint: 'resistors and capacitors' });
  const screws = await box('screws', { name: 'Screw organiser', kind: 'organiser', parent_id: shelf });
  const office = await box('office', { name: 'Office', kind: 'room', zone_code: 'OF' });
  const drawer = await box('drawer', { name: 'Desk drawer', kind: 'drawer', parent_id: office });
  const mk = async (key: string | null, body: any) => { const r = (await t.api('POST', '/api/items', body)).body; if (key) ids[key] = r.id; return r; };
  for (const r of [10, 47, 56, 100, 1000, 4700, 10000, 100000]) await mk(null, { category_code: 'RES', params: { resistance: r, power: '0.1W', tolerance: '1%', package: '0603' }, quantity: 50, container_id: smd });
  await mk(null, { category_code: 'RES', params: { resistance: 10000, power: '0.25W', tolerance: '5%', package: 'THT' }, quantity: 20, container_id: smd });
  await mk(null, { category_code: 'CAP', params: { capacitance: '100n', voltage: 50, dielectric: 'X7R', package: '0603' }, quantity: 500, container_id: smd });
  await mk(null, { category_code: 'CAP', params: { capacitance: '100n', voltage: 25, dielectric: 'X7R', package: '0402' }, quantity: 500, container_id: smd });
  await mk(null, { category_code: 'CAP', params: { capacitance: '10u', voltage: 25, dielectric: 'X5R', package: '1206' }, quantity: 200, container_id: smd });
  await mk('diode', { category_code: 'DIO', params: { diode_type: 'Schottky', vr: 40, if: 1, package: 'SOD-123' }, mpn: '1N5819HW', manufacturer: 'Diodes Inc', quantity: 80, container_id: smd, suppliers: [{ supplier: 'lcsc', supplier_part_number: 'C8598' }] });
  await mk(null, { category_code: 'FET', params: { fet_type: 'N-MOS', vds: 30, id: 5.8, package: 'SOT-23' }, mpn: 'AO3400A', quantity: 60, container_id: smd });
  for (const l of [6, 8, 10, 12, 16, 20]) await mk(null, { category_code: 'SHC', params: { thread: 'M3', length: l, material: 'A2 stainless' }, quantity: 40, container_id: screws });
  await mk(null, { category_code: 'SHC', params: { thread: 'M4', length: 10, material: 'A2 stainless' }, quantity: 40, container_id: screws });
  await mk(null, { category_code: 'NUT', params: { thread: 'M4', nut_type: 'nyloc' }, quantity: 40, container_id: screws });
  await mk(null, { category_code: 'HS', params: { diameter: 6, ratio: '2:1', colour: 'black' }, quantity: 3 });
  await mk(null, { category_code: 'MOD', params: { function: 'MCU board', chipset: 'ESP32-S3' }, mpn: 'ESP32-S3-DevKitC-1', quantity: 4, container_id: drawer });
  await mk(null, { category_code: 'BRG', params: { bearing_size: '8×22×7', designation: '608', seals: '2RS' }, quantity: 20 });
  await mk('hubs', { name: 'Zipper bag of USB hubs', quantity: 1, container_id: drawer, notes: 'four ports, one is flaky' });
  await mk(null, { name: 'Zipper bag of watch repair tools', quantity: 1, container_id: drawer });
  await mk(null, { name: 'Label printer ribbon', quantity: 2, container_id: drawer, description: 'wax resin, 110 mm' });
  await mk('old', { name: 'Old phone charger', quantity: 1, container_id: drawer, status: 'archived' });
  await take();
});
afterAll(async () => { await t.close(); });

const server = async (q: string, extra = '') => (await t.api('GET', `/api/search?q=${encodeURIComponent(q)}&limit=20${extra}`)).body;

describe('the offline copy', () => {
  it('holds every item and container, and says so', async () => {
    expect(snap.v).toBe(1);
    expect(snap.rev).toMatch(/^[0-9a-f]{16}$/);
    expect(snap.items).toHaveLength(29);
    const health = (await t.api('GET', '/api/health')).body;
    expect(snap.containers).toHaveLength(health.counts.containers);
    expect(snap.containers.map((c) => c.name)).toEqual(expect.arrayContaining(['Garage', 'Shelf A', 'SMD parts box', 'Screw organiser', 'Office', 'Desk drawer']));
    expect(offlineCounts(snap)).toEqual({ items: 28, containers: health.counts.containers }); // the archived one is kept but not counted
    expect(snap.items.find((i) => i.id === ids.diode)!.pns).toEqual(['C8598']);
  });

  it('is only sent again when something changed', async () => {
    const same = (await t.api('GET', `/api/offline?have=${snap.rev}`)).body;
    expect(same).toMatchObject({ unchanged: true, rev: snap.rev });
    expect(same.items).toBeUndefined();
    await t.api('POST', `/api/items/${ids.hubs}/quantity`, { delta: 2 });
    const next = (await t.api('GET', `/api/offline?have=${snap.rev}`)).body;
    expect(next.unchanged).toBeUndefined();
    expect(next.rev).not.toBe(snap.rev);
    expect(next.items.find((i: any) => i.id === ids.hubs).quantity).toBe(3);
    await t.api('POST', `/api/items/${ids.hubs}/quantity`, { set: 1 });
    await take();
  });

  it('is sent compressed to an app that takes it', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/offline', headers: { 'accept-encoding': 'gzip, deflate, br' } });
    expect(res.headers['content-encoding']).toBe('gzip');
    const body = JSON.parse(gunzipSync(res.rawPayload).toString('utf8'));
    expect(body.rev).toBe(snap.rev);
    expect(res.rawPayload.length).toBeLessThan(JSON.stringify(body).length / 3);
  });
});

describe('searching the offline copy finds what the server finds', () => {
  const queries = [
    '10k 0603', '50 ohm', '100n 25V', 'M3x10 socket cap', 'schottky 40V 1A', 'AO3400A', 'C8598', 'esp32', 'zipper bag', 'zipper', 'usb', 'hubs flaky', 'watch tools',
    'desk drawer', 'garage', 'resistor', 'capacitor X7R', 'M4', 'M3 screw', 'nyloc', '608 bearing', 'heat shrink 6mm', 'ribbon wax', 'smd', 'nothing like this', 'charger', 'ab', '4.7k', 'screw organiser 12',
  ];
  for (const q of queries) {
    it(`"${q}"`, async () => {
      const a = await server(q);
      const b = offlineSearch(ix, q, { limit: 20 });
      expect(b.parsed).toEqual(a.parsed);
      expect(b.total).toBe(a.total);
      const row = (r: any) => ({ name: r.name, match: r.match, why: r.why, where: r.container?.path.map((c: any) => c.name).join(' › ') ?? null });
      // rows whose scores tie may come in either order: compare them by score, then by name
      const sorted = (rs: any[]) => [...rs].sort((x, y) => y.score - x.score || x.name.localeCompare(y.name) || x.id.localeCompare(y.id));
      const near = (rs: any[]) => rs.map((r) => ({ ...r, score: Math.round(r.score) }));
      expect(sorted(near(b.results)).map(row)).toEqual(sorted(near(a.results)).map(row));
      for (const r of b.results) expect(Math.abs(r.score - a.results.find((x: any) => x.id === r.id).score)).toBeLessThan(0.6);
      expect(b.results.map((r) => r.id).slice(0, 3).sort()).toEqual(a.results.map((r: any) => r.id).slice(0, 3).sort());
      expect(b.containers).toEqual(a.containers);
      expect(b.facets.map((f) => f.key)).toEqual(a.facets.map((f: any) => f.key));
    });
  }

  it('gives each result everything a row shows', async () => {
    const a = (await server('usb hubs')).results[0];
    const b = offlineSearch(ix, 'usb hubs').results[0]!;
    expect({ ...b, score: 0 }).toEqual({ ...a, score: 0 });
    expect(b.container!.path.map((c) => c.name)).toEqual(['Office', 'Desk drawer']);
  });

  it('keeps to a container or a category when asked', async () => {
    for (const extra of [`&container=${ids.garage}`, `&container=${ids.office}`]) {
      const a = await server('bag screw 10k', extra);
      const b = offlineSearch(ix, 'bag screw 10k', { limit: 20, container: extra.split('=')[1] });
      expect(b.results.map((r) => r.id).sort()).toEqual(a.results.map((r: any) => r.id).sort());
      expect(b.total).toBe(a.total);
      expect(b.total).toBe(b.results.length); // only what is in there is counted
    }
  });

  it('within a container, finds only the containers inside it', async () => {
    for (const [q, id] of [['drawer', ids.office], ['shelf box', ids.garage], ['garage', ids.garage], ['drawer', ids.garage]] as const) {
      const a = await server(q, `&container=${id}`);
      const b = offlineSearch(ix, q, { limit: 20, container: id });
      expect(b.containers).toEqual(a.containers);
      for (const c of a.containers) { expect(c.id).not.toBe(id); expect(snap.containers.find((x) => x.id === c.id)!.path_ids).toContain(id); }
    }
    expect((await server('drawer', `&container=${ids.office}`)).containers.map((c: any) => c.id)).toContain(ids.drawer);
    expect((await server('drawer', `&container=${ids.garage}`)).containers).toEqual([]);
  });

  it('finds a thing by the code on its label', async () => {
    const hubs = snap.items.find((i) => i.id === ids.hubs)!;
    expect(offlineSearch(ix, `I-${hubs.short_code}`).results[0]!.id).toBe(ids.hubs);
    expect(offlineResolve(ix, hubs.short_code)).toEqual((await t.api('GET', `/api/resolve/${hubs.short_code}`)).body);
    const drawer = snap.containers.find((c) => c.id === ids.drawer)!;
    expect(offlineResolve(ix, drawer.short_code.toLowerCase())).toEqual((await t.api('GET', `/api/resolve/${drawer.short_code}`)).body);
    expect(offlineResolve(ix, 'ZZ-B999')).toBeNull();
  });
});

describe('the pages answered from the offline copy are the server\'s', () => {
  it('an item, with where it is', async () => {
    const a = (await t.api('GET', `/api/items/${ids.diode}`)).body;
    const { schema: _s, form: _f, suppliers: _p, ...want } = a;
    expect(offlineItem(ix, ids.diode!)).toEqual(want);
    expect(offlineItem(ix, ids.diode!)!.container_crumbs!.map((c) => c.name)).toEqual(['Garage', 'Shelf A', 'SMD parts box']);
    expect(offlineItem(ix, 'nope')).toBeNull();
  });

  it('the list of things changed lately, and the newest', async () => {
    for (const sort of ['created_desc', 'created', 'name']) {
      const a = (await t.api('GET', `/api/items?limit=40&sort=${sort}`)).body;
      const b = offlineItems(ix, { limit: 40, sort });
      expect(b.total).toBe(a.total);
      // several are saved within the same instant: compare what is listed, and the order where the times differ
      expect(b.items.map((i) => i.id).sort()).toEqual(a.items.map((i: any) => i.id).sort());
      if (sort === 'name') expect(b.items.map((i) => i.name)).toEqual(a.items.map((i: any) => i.name));
    }
    expect(offlineItems(ix, { limit: 40 }).items.some((i) => i.id === ids.old)).toBe(false);
  });

  it('the tree of places', async () => {
    expect(offlineTree(ix)).toEqual((await t.api('GET', '/api/containers/tree')).body);
    expect(offlineContainers(ix)).toEqual((await t.api('GET', '/api/containers')).body);
  });

  it('a container and what is in it', async () => {
    for (const key of ['garage', 'shelf', 'smd', 'drawer']) {
      const a = (await t.api('GET', `/api/containers/${ids[key]}`)).body;
      const b = offlineContainer(ix, ids[key]!)!;
      expect({ ...b, summary: { ...b.summary, groups: [] } }).toEqual({ ...a, summary: { ...a.summary, groups: [] } });
      expect(offlineContents(ix, ids[key]!)).toEqual((await t.api('GET', `/api/containers/${ids[key]}/contents`)).body);
    }
    expect(offlineContainer(ix, 'nope')).toBeNull();
    expect(offlineContents(ix, 'nope')).toBeNull();
  });

  it('a container still opens by the code on a label printed before it moved', async () => {
    const before = snap.containers.find((c) => c.id === ids.drawer)!.short_code;
    await t.api('POST', `/api/containers/${ids.drawer}/move`, { parent_id: ids.shelf });
    await take();
    const after = snap.containers.find((c) => c.id === ids.drawer)!.short_code;
    expect(offlineResolve(ix, after)!.id).toBe(ids.drawer);
    if (after !== before) expect(offlineResolve(ix, before)).toEqual((await t.api('GET', `/api/resolve/${before}`)).body);
    expect(offlineItem(ix, ids.hubs!)!.container_crumbs!.map((c) => c.name)).toEqual(['Garage', 'Shelf A', 'Desk drawer']);
  });
});
