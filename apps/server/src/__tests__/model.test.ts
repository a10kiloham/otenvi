import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testApp } from './helpers.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
afterAll(async () => { await t.close(); });

describe('containers', () => {
  it('materialises paths and re-materialises on move', async () => {
    const root = (await t.api('GET', '/api/containers?parent_id=null')).body[0];
    const shelf = (await t.api('POST', '/api/containers', { name: 'Shelf 1', kind: 'shelf', parent_id: root.id })).body;
    const crate = (await t.api('POST', '/api/containers', { name: 'Crate 5', kind: 'crate', parent_id: shelf.id, zone_code: 'c5' })).body;
    const bag = (await t.api('POST', '/api/containers', { name: 'Bag 1', kind: 'bag', parent_id: crate.id })).body;
    expect(bag.path).toBe('Workshop / Shelf 1 / Crate 5 / Bag 1');
    expect(bag.depth).toBe(3);
    expect(crate.zone_code).toBe('C5');
    expect(crate.short_code).toMatch(/^[0-9A-Z]{1,4}-C\d{3}$/); // <parent zone>-<kind letter><seq>
    const shelf2 = (await t.api('POST', '/api/containers', { name: 'Shelf 2', kind: 'shelf', parent_id: root.id })).body;
    const item = (await t.api('POST', '/api/items', { category_code: 'RES', params: { resistance: '10k', package: '0603' }, quantity: 50, container_id: bag.id })).body;
    expect(item.container_path).toBe('Workshop / Shelf 1 / Crate 5 / Bag 1');
    const moved = (await t.api('POST', `/api/containers/${crate.id}/move`, { parent_id: shelf2.id })).body;
    expect(moved.path).toBe('Workshop / Shelf 2 / Crate 5');
    const bagAfter = (await t.api('GET', `/api/containers/${bag.id}`)).body;
    expect(bagAfter.path).toBe('Workshop / Shelf 2 / Crate 5 / Bag 1');
    const itemAfter = (await t.api('GET', `/api/items/${item.id}`)).body;
    expect(itemAfter.container_path).toBe('Workshop / Shelf 2 / Crate 5 / Bag 1');
    // search by the new container path text
    const s = (await t.api('GET', '/api/search?q=shelf 2 resistor')).body;
    expect(s.results.some((r: any) => r.id === item.id)).toBe(true);
    // cannot move into own subtree
    expect((await t.api('POST', `/api/containers/${crate.id}/move`, { parent_id: bag.id })).status).toBe(400);
    // undo the move via events
    const ev = (await t.api('GET', '/api/events?limit=50')).body.find((e: any) => e.kind === 'container.moved' && e.target_id === crate.id);
    expect(ev).toBeTruthy();
    await t.api('POST', `/api/events/${ev.id}/undo`);
    expect((await t.api('GET', `/api/containers/${bag.id}`)).body.path).toBe('Workshop / Shelf 1 / Crate 5 / Bag 1');
  });
});

describe('items', () => {
  it('composes names, normalises params and accepts unknown keys', async () => {
    const r = await t.api('POST', '/api/items', { category_code: 'SHC', params: { thread: 'M3', length: 10, material: 'A2 stainless', standard: 'DIN 912', my_new_field: 'hello', torque_spec: '1.2 Nm' }, quantity: 100 });
    expect(r.status).toBe(201);
    expect(r.body.name).toBe('Socket head cap screw M3 × 10 mm A2 stainless (DIN 912)');
    expect(r.body.primary_value).toBe('M3×10');
    expect(r.body.params.my_new_field).toBe('hello');
    const fields = (await t.api('GET', '/api/fields')).body;
    expect(fields.some((f: any) => f.key === 'my_new_field')).toBe(true);
    // form hints rank used values first
    const form = (await t.api('GET', `/api/categories/${r.body.category_id}/form`)).body;
    const thread = form.fields.find((f: any) => f.key === 'thread');
    expect(thread.suggestions[0].value).toBe('M3');
    expect(form.extraKeys.some((k: any) => k.key === 'my_new_field')).toBe(true);
    // manual name sticks, auto name follows params
    const p = await t.api('PATCH', `/api/items/${r.body.id}`, { name: 'My favourite screws' });
    expect(p.body.name).toBe('My favourite screws');
    const p2 = await t.api('PATCH', `/api/items/${r.body.id}`, { params: { ...r.body.params, length: 12 } });
    expect(p2.body.name).toBe('My favourite screws');
    expect(p2.body.primary_value).toBe('M3×12');
    const p3 = await t.api('PATCH', `/api/items/${r.body.id}`, { name: '', name_auto: true });
    expect(p3.body.name).toContain('M3 × 12 mm');
  });
  it('tracks quantity and status', async () => {
    const it = (await t.api('POST', '/api/items', { name: 'Thing', quantity: 3 })).body;
    expect((await t.api('POST', `/api/items/${it.id}/quantity`, { delta: -3 })).body.status).toBe('depleted');
    expect((await t.api('POST', `/api/items/${it.id}/quantity`, { set: 10 })).body.status).toBe('active');
  });
  it('resolves short codes', async () => {
    const it = (await t.api('POST', '/api/items', { name: 'Coded', quantity: 1 })).body;
    const r = (await t.api('GET', `/api/resolve/I-${it.short_code.toLowerCase()}`)).body;
    expect(r).toMatchObject({ kind: 'item', id: it.id });
    const q = await t.app.inject({ method: 'GET', url: `/q/${it.short_code}` });
    expect(q.statusCode).toBe(302);
    expect(q.headers.location).toBe(`/items/${it.id}`);
  });
  it('imports CSV with dry run then for real', async () => {
    const csv = 'name,category_path,quantity,container_path,mpn,params,colour\nLED red 5mm,Electronics / Semiconductors / LEDs,20,Workshop / Shelf 9 / Box Z,,"{""vf"":""2V""}",red\n';
    const dry = (await t.api('POST', '/api/import/csv?dry_run=1', { csv })).body;
    expect(dry.dry_run).toBe(true);
    expect(dry.preview[0].category_resolved).toBe(true);
    const real = (await t.api('POST', '/api/import/csv?dry_run=0', { csv, dry_run: false })).body;
    expect(real.created).toBe(1);
    const s = (await t.api('GET', '/api/search?q=led red')).body;
    expect(s.results[0].container.path.map((c: any) => c.name)).toEqual(['Workshop', 'Shelf 9', 'Box Z']);
    expect(s.results[0].params.colour).toBe('red');
    const exp = await t.app.inject({ method: 'GET', url: '/api/export.csv' });
    expect(exp.body).toContain('LED red 5mm');
  });
});

describe('settings & secrets', () => {
  it('never returns secret values', async () => {
    await t.api('PATCH', '/api/settings', { anthropic_api_key: 'sk-ant-abcdef1234', label_owner_initials: 'RK' });
    const s = (await t.api('GET', '/api/settings')).body.settings;
    const k = s.find((x: any) => x.key === 'anthropic_api_key');
    expect(k.configured).toBe(true);
    expect(k.last4).toBe('1234');
    expect(k.value).toBeNull();
    expect(JSON.stringify(s)).not.toContain('abcdef');
    expect(s.find((x: any) => x.key === 'label_owner_initials').value).toBe('RK');
  });
});

describe('taxonomy', () => {
  it('edits categories and adopts fields', async () => {
    const res = (await t.api('GET', '/api/categories')).body.find((c: any) => c.code === 'RES');
    const child = (await t.api('POST', '/api/categories', { name: 'Precision resistors', parent_id: res.id })).body;
    expect(child.path).toBe('Electronics / Resistors / Precision resistors');
    const eff = (await t.api('GET', `/api/categories/${child.id}`)).body.effective_schema;
    expect(eff.some((d: any) => d.key === 'resistance')).toBe(true);
    const adopted = (await t.api('POST', `/api/categories/${child.id}/adopt-field`, { key: 'temp_coefficient', label: 'TCR', type: 'number', unit: 'ppm' })).body;
    expect(adopted.param_schema[0].key).toBe('temp_coefficient');
    const it = (await t.api('POST', '/api/items', { category_id: child.id, params: { resistance: '1k', temp_coefficient: '25' } })).body;
    expect((await t.api('DELETE', `/api/categories/${child.id}`)).status).toBe(200);
    expect((await t.api('GET', `/api/items/${it.id}`)).body.category_id).toBe(res.id);
  });

  it('reports item_count and last_used per category with ?counts=1 and in the taxonomy', async () => {
    const before = (await t.api('GET', '/api/categories?counts=1')).body.find((c: any) => c.code === 'RES');
    const created = (await t.api('POST', '/api/items', { category_id: before.id, params: { resistance: '4k7' } })).body;
    const after = (await t.api('GET', '/api/categories?counts=1')).body.find((c: any) => c.code === 'RES');
    expect(after.item_count).toBe((before.item_count ?? 0) + 1);
    expect(after.last_used).toBe(created.created_at);
    const flat = (await t.api('GET', '/api/taxonomy')).body.flat.find((c: any) => c.code === 'RES');
    expect(flat.last_used).toBe(created.created_at);
    expect((await t.api('GET', '/api/categories')).body.find((c: any) => c.code === 'RES').last_used).toBeUndefined();
  });
});

describe('contents preview', () => {
  it('gives each container a few words on what is inside', async () => {
    const room = (await t.api('POST', '/api/containers', { name: 'Preview room', kind: 'room' })).body;
    const box = (await t.api('POST', '/api/containers', { name: 'Bulb box', kind: 'box', parent_id: room.id })).body;
    const empty = (await t.api('POST', '/api/containers', { name: 'Spare box', kind: 'box', parent_id: room.id })).body;
    await t.api('POST', '/api/items', { name: 'Hue white old · Light bulbs', quantity: 2, container_id: box.id });
    await t.api('POST', '/api/items', { name: 'Edison adapters', quantity: 1, container_id: box.id });
    await t.api('POST', '/api/items', { name: 'Unidentified white device', quantity: 1, container_id: box.id, source: 'photo' });
    const detail = (await t.api('GET', `/api/containers/${room.id}`)).body;
    const child = (id: string) => detail.summary.children.find((c: any) => c.id === id);
    expect(child(box.id).contents).toEqual(['Edison adapters', 'Hue white old', 'Unidentified white device']); // typed names first, photo guesses last
    expect(child(empty.id).contents).toEqual([]);
    const find = (nodes: any[], id: string): any => { for (const n of nodes) { if (n.id === id) return n; const hit = find(n.children ?? [], id); if (hit) return hit; } return null; };
    const tree = (await t.api('GET', '/api/containers/tree')).body;
    expect(find(tree, box.id).contents).toHaveLength(3);
    expect(find(tree, room.id).contents).toEqual(['Bulb box', 'Spare box']); // only holds containers: lists them
  });

  it('counts, for each container inside, the items in it and in everything inside it', async () => {
    const room = (await t.api('POST', '/api/containers', { name: 'Count room', kind: 'room' })).body;
    const rack = (await t.api('POST', '/api/containers', { name: 'Count rack', kind: 'rack', parent_id: room.id })).body;
    const box = (await t.api('POST', '/api/containers', { name: 'Count box', kind: 'box', parent_id: rack.id })).body;
    await t.api('POST', '/api/items', { name: 'On the rack', container_id: rack.id });
    await t.api('POST', '/api/items', { name: 'In the box 1', container_id: box.id });
    await t.api('POST', '/api/items', { name: 'In the box 2', container_id: box.id });
    const gone = (await t.api('POST', '/api/items', { name: 'Archived', container_id: box.id })).body;
    await t.api('PATCH', `/api/items/${gone.id}`, { status: 'archived' });
    const child = (await t.api('GET', `/api/containers/${room.id}`)).body.summary.children.find((c: any) => c.id === rack.id);
    expect(child).toMatchObject({ item_count: 1, subtree_item_count: 3 });
    const find = (nodes: any[], id: string): any => { for (const n of nodes) { if (n.id === id) return n; const hit = find(n.children ?? [], id); if (hit) return hit; } return null; };
    expect(find((await t.api('GET', '/api/containers/tree')).body, rack.id).subtree_item_count).toBe(3); // the same number the tree gives
  });
});
