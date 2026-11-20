import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { all } from '../db/index.js';
import { testApp } from './helpers.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
afterAll(async () => { await t.close(); });

const mk = async (name: string, parent_id: string | null = null) => (await t.api('POST', '/api/containers', { name, kind: 'box', parent_id })).body;
const item = async (name: string, container_id: string | null) => (await t.api('POST', '/api/items', { name, quantity: 1, container_id })).body;

describe('deleting several things at once', () => {
  it('deletes the ticked items and containers, and says where each was', async () => {
    const room = await mk('Room');
    const box = await mk('Box', room.id);
    const inner = await mk('Inner', box.id);
    const empty = await mk('Empty', box.id);
    const one = await item('Widget one', box.id);
    const two = await item('Widget two', box.id);
    const kept = await item('Widget kept', box.id);
    const deep = await item('Deep thing', inner.id);
    const loose = await item('Loose thing', null);

    const r = await t.api('POST', '/api/delete', { items: [one.id, two.id, loose.id, one.id], containers: [inner.id, empty.id] });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [{ id: one.id, from: box.id }, { id: two.id, from: box.id }, { id: loose.id, from: null }],
      containers: [{ id: inner.id, from: box.id }, { id: empty.id, from: box.id }],
      missing: 0,
    });

    for (const gone of [one, two, loose]) expect((await t.api('GET', `/api/items/${gone.id}`)).status).toBe(404);
    for (const gone of [inner, empty]) expect((await t.api('GET', `/api/containers/${gone.id}`)).status).toBe(404);
    // what was inside a deleted container is not deleted: it moves up to the place the container was in
    const inBox = (await t.api('GET', `/api/containers/${box.id}/contents`)).body;
    expect(inBox.items.map((i: any) => i.name).sort()).toEqual(['Deep thing', 'Widget kept']);
    expect(inBox.children).toEqual([]);
    expect((await t.api('GET', `/api/items/${deep.id}`)).body.container_id).toBe(box.id);
    // search no longer finds what was deleted, and finds what moved up under its new place
    expect((await t.api('GET', `/api/search?q=${encodeURIComponent('widget one')}`)).body.results.map((x: any) => x.id)).not.toContain(one.id);
    expect((await t.api('GET', `/api/search?q=${encodeURIComponent('deep thing')}`)).body.results[0].container.path.map((c: any) => c.name)).toEqual(['Room', 'Box']);
    // every deletion is in the history, as it is for one thing deleted on its own
    const logged = all<{ kind: string; target_id: string }>(t.ctx.db, "SELECT kind, target_id FROM events WHERE kind IN ('item.deleted', 'container.deleted')");
    expect(logged.filter((e) => e.kind === 'item.deleted').map((e) => e.target_id).sort()).toEqual([one.id, two.id, loose.id].sort());
    expect(logged.filter((e) => e.kind === 'container.deleted').map((e) => e.target_id).sort()).toEqual([inner.id, empty.id].sort());

    // things already gone are counted, and the rest still goes
    const again = await t.api('POST', '/api/delete', { items: [one.id, kept.id], containers: [inner.id] });
    expect(again.body).toEqual({ items: [{ id: kept.id, from: box.id }], containers: [], missing: 2 });
    expect((await t.api('POST', '/api/delete', {})).body).toEqual({ items: [], containers: [], missing: 0 });
  });

  it('deletes an item ticked together with the container it is in, and a container inside another ticked one', async () => {
    const room = await mk('Room two');
    const outer = await mk('Outer', room.id);
    const nested = await mk('Nested', outer.id);
    const ticked = await item('Ticked thing', nested.id);
    const stays = await item('Thing that stays', nested.id);

    const r = await t.api('POST', '/api/delete', { items: [ticked.id], containers: [outer.id, nested.id] });
    expect(r.status).toBe(200);
    expect(r.body.items).toEqual([{ id: ticked.id, from: nested.id }]);
    expect(r.body.containers.map((c: any) => c.id)).toEqual([outer.id, nested.id]);
    expect((await t.api('GET', `/api/items/${ticked.id}`)).status).toBe(404);
    // the thing that was not ticked ends up in the nearest place that still exists
    expect((await t.api('GET', `/api/items/${stays.id}`)).body.container_id).toBe(room.id);
  });

  it('removes the photo of a deleted container', async () => {
    const box = await mk('Photographed box');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const up = await t.api('POST', `/api/containers/${box.id}/photo`, { image_base64: png.toString('base64') });
    expect(up.status).toBe(201);
    expect((await t.app.inject({ method: 'GET', url: up.body.photo.url })).statusCode).toBe(200);
    await t.api('POST', '/api/delete', { containers: [box.id] });
    expect(all(t.ctx.db, "SELECT id FROM photos WHERE owner_kind = 'container' AND owner_id = ?", box.id)).toHaveLength(0);
    expect((await t.app.inject({ method: 'GET', url: up.body.photo.url })).statusCode).toBe(404);
  });

  it('refuses a request that is not lists of ids', async () => {
    expect((await t.api('POST', '/api/delete', { items: 'everything' })).status).toBe(400);
  });
});
