import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testApp } from './helpers.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
afterAll(async () => { await t.close(); });

describe('moving several things at once', () => {
  it('moves items and containers into one place and says where each was', async () => {
    const mk = async (name: string, parent_id: string | null = null) => (await t.api('POST', '/api/containers', { name, kind: 'box', parent_id })).body;
    const room = await mk('Room');
    const shelf = await mk('Shelf', room.id);
    const boxA = await mk('Box A', room.id);
    const boxB = await mk('Box B', room.id);
    const inner = await mk('Inner', boxA.id);
    const item = async (name: string, container_id: string | null) => (await t.api('POST', '/api/items', { name, quantity: 1, container_id })).body;
    const one = await item('Widget one', boxA.id);
    const two = await item('Widget two', boxA.id);
    const three = await item('Widget three', boxA.id);
    const loose = await item('Loose thing', null);
    const inInner = await item('Deep thing', inner.id);

    const r = await t.api('POST', '/api/move', { to: boxB.id, items: [one.id, two.id, loose.id, one.id], containers: [inner.id] });
    expect(r.status).toBe(200);
    expect(r.body.items).toEqual([{ id: one.id, from: boxA.id }, { id: two.id, from: boxA.id }, { id: loose.id, from: null }]);
    expect(r.body.containers).toEqual([{ id: inner.id, from: boxA.id }]);
    expect(r.body.unchanged).toBe(0);

    const a = (await t.api('GET', `/api/containers/${boxA.id}/contents`)).body;
    expect(a.items.map((i: any) => i.name)).toEqual(['Widget three']);
    expect(a.children).toEqual([]);
    const b = (await t.api('GET', `/api/containers/${boxB.id}/contents`)).body;
    expect(b.items.map((i: any) => i.name).sort()).toEqual(['Loose thing', 'Widget one', 'Widget two']);
    expect(b.children.map((c: any) => c.name)).toEqual(['Inner']);
    // what is inside a moved container goes with it, and search finds it under the new place
    expect((await t.api('GET', `/api/items/${inInner.id}`)).body.container_crumbs.map((c: any) => c.name)).toEqual(['Room', 'Box B', 'Inner']);
    expect((await t.api('GET', `/api/search?q=${encodeURIComponent('deep thing')}`)).body.results[0].container.path.map((c: any) => c.name)).toEqual(['Room', 'Box B', 'Inner']);

    // putting everything back is the same call, once per place things came from
    await t.api('POST', '/api/move', { to: boxA.id, items: [one.id, two.id], containers: [inner.id] });
    await t.api('POST', '/api/move', { to: null, items: [loose.id] });
    const back = (await t.api('GET', `/api/containers/${boxA.id}/contents`)).body;
    expect(back.items).toHaveLength(3);
    expect(back.children.map((c: any) => c.name)).toEqual(['Inner']);
    expect((await t.api('GET', `/api/items/${loose.id}`)).body.container_id).toBeNull();

    // things already there, or deleted in the meantime, are counted and skipped
    await t.api('DELETE', `/api/items/${three.id}`);
    const same = await t.api('POST', '/api/move', { to: boxA.id, items: [one.id, three.id], containers: [inner.id] });
    expect(same.body).toMatchObject({ items: [], containers: [], unchanged: 3 });

    // a container cannot go into itself or into something inside it, and then nothing else moves either
    const bad = await t.api('POST', '/api/move', { to: inner.id, items: [one.id], containers: [shelf.id, boxA.id] });
    expect(bad.status).toBe(400);
    expect(bad.body.error ?? bad.body.message).toMatch(/Box A cannot be moved into itself/);
    expect((await t.api('GET', `/api/containers/${shelf.id}`)).body.parent_id).toBe(room.id);
    expect((await t.api('GET', `/api/items/${one.id}`)).body.container_id).toBe(boxA.id);

    expect((await t.api('POST', '/api/move', { to: 'nope', items: [one.id] })).status).toBe(400);
  });
});
