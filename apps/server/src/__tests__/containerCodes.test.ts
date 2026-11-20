import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { one, run } from '../db/index.js';
import { applyContainerCodesFollowPlace } from '../services/containerCodes.js';
import { testApp } from './helpers.js';

describe("a container's code follows the place it is in", () => {
  let t: Awaited<ReturnType<typeof testApp>>;
  const mk = async (name: string, kind: string, parent_id: string | null, zone_code?: string) => (await t.api('POST', '/api/containers', { name, kind, parent_id, ...(zone_code ? { zone_code } : {}) })).body;
  const code = async (id: string) => (await t.api('GET', `/api/containers/${id}`)).body.short_code as string;
  let stairs: any, rack: any, box: any, bag: any, crate: any, inCrate: any;

  beforeAll(async () => {
    t = await testApp();
    const house = await mk('House', 'building', null, 'K');
    stairs = await mk('Under stairs', 'room', house.id, 'US');
    const office = await mk('Office', 'room', house.id, 'O');
    rack = await mk('Rack Left', 'shelf', office.id, 'RL');
    box = await mk('Clear box', 'box', stairs.id);
    bag = await mk('Bag of bits', 'bag', box.id); // no box number on the box: the bag is coded from the room too
    crate = await mk('Crate 5', 'crate', stairs.id, 'C5');
    inCrate = await mk('Bag 1', 'bag', crate.id); // coded from the crate's own number
  });
  afterAll(() => t.close());

  it('starts with the zone of the place and the letter of the kind', async () => {
    expect([box.short_code, bag.short_code, crate.short_code, inCrate.short_code]).toEqual(['US-B001', 'US-B002', 'US-C001', 'C5-B001']);
  });

  it('changes prefix when the container moves, for it and for what is coded from the same place', async () => {
    const r = (await t.api('POST', '/api/move', { to: rack.id, containers: [box.id, crate.id] })).body;
    expect(await code(box.id)).toBe('RL-B001');
    expect(await code(bag.id)).toBe('RL-B002');
    expect(await code(crate.id)).toBe('RL-C001');
    expect(await code(inCrate.id)).toBe('C5-B001'); // its place, the crate, has not changed
    expect(r.recoded.map((x: any) => `${x.from}>${x.to}`).sort()).toEqual(['US-B001>RL-B001', 'US-B002>RL-B002', 'US-C001>RL-C001']);
  });

  it('keeps the old code working, and gives it back when the container returns', async () => {
    expect((await t.api('GET', '/api/resolve/US-B001')).body).toMatchObject({ kind: 'container', id: box.id }); // a label printed before the move still scans
    expect((await t.api('GET', '/api/resolve/RL-B001')).body).toMatchObject({ kind: 'container', id: box.id });
    await t.api('POST', '/api/move', { to: stairs.id, containers: [box.id] }); // undo
    expect(await code(box.id)).toBe('US-B001');
    expect(await code(bag.id)).toBe('US-B002');
    await t.api('POST', '/api/move', { to: rack.id, containers: [box.id] });
    expect(await code(box.id)).toBe('RL-B001'); // and again: no new number each time
    const made = await mk('Another box', 'box', rack.id);
    expect(made.short_code).toBe('RL-B003'); // a code is never given to a second container
  });

  it('counts a label as not printed once the code on it is out of date, until the code is that one again', async () => {
    run(t.ctx.db, "UPDATE containers SET label_printed_at = '2026-11-01T10:00:00Z' WHERE id = ?", box.id);
    await t.api('POST', '/api/move', { to: stairs.id, containers: [box.id] });
    expect((await t.api('GET', `/api/containers/${box.id}`)).body.label_printed_at).toBeNull();
    await t.api('POST', '/api/move', { to: rack.id, containers: [box.id] });
    expect((await t.api('GET', `/api/containers/${box.id}`)).body.label_printed_at).toBe('2026-11-01T10:00:00Z');
  });

  it('follows a new zone code on the place, and a new kind', async () => {
    await t.api('PATCH', `/api/containers/${rack.id}`, { zone_code: 'LR' });
    expect(await code(box.id)).toBe('LR-B001');
    expect(await code(crate.id)).toBe('LR-C001');
    expect(await code(inCrate.id)).toBe('C5-B001');
    expect(await code(rack.id)).toBe('O-S001'); // the shelf itself is coded from the room it is in
    await t.api('PATCH', `/api/containers/${box.id}`, { kind: 'tray' });
    expect(await code(box.id)).toBe('LR-T001');
    expect((await t.api('GET', '/api/resolve/US-B001')).body).toMatchObject({ id: box.id });
  });

  it('brings containers coded before this rule in line once', async () => {
    run(t.ctx.db, "UPDATE containers SET short_code = 'US-B009' WHERE id = ?", bag.id); // as left behind by an earlier move
    run(t.ctx.db, "INSERT INTO short_codes (code, kind, target_id, issued_at) VALUES ('US-B009', 'container', ?, '2026-11-01T00:00:00Z')", bag.id);
    run(t.ctx.db, "DELETE FROM schema_migrations WHERE name = '0010_container_codes_follow_place'");
    expect(applyContainerCodesFollowPlace(t.ctx.db)).toBe(1);
    expect(await code(bag.id)).toMatch(/^LR-B\d{3}$/);
    expect(applyContainerCodesFollowPlace(t.ctx.db)).toBe(0);
    expect(one<{ c: number }>(t.ctx.db, "SELECT COUNT(*) c FROM events WHERE kind = 'container.recoded'")!.c).toBeGreaterThan(5);
  });
});
