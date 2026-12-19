import { describe, expect, it } from 'vitest';
import { indexOffline, offlineContainer, offlineContents, offlineCounts, offlineCrumbs, offlineItem, offlineItems, offlineKindHasLabel, offlineResolve, offlineSearch, offlineTree } from '../offline.js';
import type { OfflineContainer, OfflineItem, OfflineSnapshot } from '../offline.js';

const box = (id: string, name: string, code: string, parent: string | null, path_ids: string[], extra: Partial<OfflineContainer> = {}): OfflineContainer => ({
  id, short_code: code, name, kind: 'box', parent_id: parent, sort_order: 0, description: null, content_hint: null, label_size_id: null, zone_code: null,
  path: name, path_ids, depth: path_ids.length, tags: [], extra: {}, label_printed_at: null, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', item_count: 0, child_count: 0, contents: [], ...extra,
});
const thing = (id: string, name: string, code: string, container: string | null, extra: Partial<OfflineItem> = {}): OfflineItem => ({
  id, short_code: code, name, name_auto: 0, category_id: null, description: null, manufacturer: null, mpn: null, package: null, quantity: 1, quantity_unit: 'pcs', pack_quantity: null, min_quantity: null,
  container_id: container, image_path: null, datasheet_url: null, notes: null, tags: [], params: {}, primary_value: null, status: 'active', label_printed_at: null, source: 'manual', extra: {},
  created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', fts: ['', ''], pns: [], pv: [], ...extra,
});

const snapshot: OfflineSnapshot = {
  v: 1, rev: 'abc', at: '2026-11-22T12:00:00.000Z',
  containers: [
    box('r1', 'Garage', 'GAR-R001', null, [], { kind: 'room', path: 'Garage', item_count: 0, child_count: 2, contents: ['Blue crate', 'Red crate'] }),
    box('b2', 'Red crate', 'GAR-B002', 'r1', ['r1'], { path: 'Garage / Red crate', sort_order: 2, item_count: 1, contents: ['Jump leads'] }),
    box('b1', 'Blue crate', 'GAR-B001', 'r1', ['r1'], { path: 'Garage / Blue crate', sort_order: 1, item_count: 2, contents: ['Bike pump', 'Tyre levers'] }),
    box('lost', 'Orphan tin', 'X-B009', 'gone', ['gone'], { path: 'Orphan tin' }),
  ],
  items: [
    thing('i1', 'Tyre levers', 'AAAAA', 'b1', { updated_at: '2026-03-01T00:00:00.000Z' }),
    thing('i2', 'Bike pump', 'BBBBB', 'b1', { updated_at: '2026-05-01T00:00:00.000Z', image_path: 'i2.jpg', notes: 'presta and schrader' }),
    thing('i3', 'Jump leads', 'CCCCC', 'b2', { mpn: 'JL-400', pns: ['HAL-1234'] }),
    thing('i4', 'Spare key', 'DDDDD', null),
    thing('i5', 'Old pump', 'EEEEE', 'b1', { status: 'archived' }),
  ],
  categories: [],
  kinds: [{ id: 'room', name: 'Room', default_label_size_id: null, icon: null, sort_order: 0, has_label: 0 }, { id: 'box', name: 'Box', default_label_size_id: 'ls_3x3', icon: null, sort_order: 1, has_label: 1 }],
  aliases: { 'X-B001': 'b1', 'X-B777': 'nowhere' },
};
const ix = indexOffline(snapshot);

describe('answers from the phone\'s copy of the catalogue', () => {
  it('says where a thing is, outermost place first', () => {
    const it = offlineItem(ix, 'i2')!;
    expect(it.container_crumbs!.map((c) => c.name)).toEqual(['Garage', 'Blue crate']);
    expect(it.container_path).toBe('Garage / Blue crate');
    expect(it.image_url).toBe('/api/items/i2/image?v=2026-05-01T00%3A00%3A00.000Z');
    expect(it).not.toHaveProperty('fts');
    expect(offlineItem(ix, 'i4')!.container_crumbs).toEqual([]);
    expect(offlineCrumbs(ix, 'lost').map((c) => c.name)).toEqual(['Orphan tin']); // a parent that is not in the copy is left out
  });

  it('lists what is in a container by name, without what was archived', () => {
    const c = offlineContents(ix, 'b1')!;
    expect(c.items.map((i) => i.name)).toEqual(['Bike pump', 'Tyre levers']);
    expect(c.total).toBe(2);
    expect(offlineContents(ix, 'r1')!.children.map((k) => k.name)).toEqual(['Blue crate', 'Red crate']);
    expect(offlineContainer(ix, 'r1')!.summary).toMatchObject({ item_count: 0, subtree_item_count: 3 });
    expect(offlineContainer(ix, 'r1')!.summary.children.map((k) => [k.name, k.item_count, k.contents])).toEqual([['Blue crate', 2, ['Bike pump', 'Tyre levers']], ['Red crate', 1, ['Jump leads']]]);
    expect(offlineContainer(ix, 'r1')!.summary.children.map((k) => k.subtree_item_count)).toEqual([2, 1]); // each one's own items and those in everything inside it
    expect(offlineContainer(ix, 'r1')!.has_label).toBe(false);
    expect(offlineContainer(ix, 'b1')!.has_label).toBe(true);
    expect(offlineKindHasLabel(ix, 'vehicle')).toBe(false); // a kind the copy does not list: places have no label
    expect(offlineKindHasLabel(ix, 'tin')).toBe(true);
  });

  it('builds the tree of places, a container whose parent is missing at the top', () => {
    const tree = offlineTree(ix);
    expect(tree.map((n) => n.name)).toEqual(['Garage', 'Orphan tin']);
    expect(tree[0]!.children.map((n) => n.name)).toEqual(['Blue crate', 'Red crate']);
    expect(tree[0]!.subtree_item_count).toBe(3);
  });

  it('lists the things changed lately, newest first', () => {
    expect(offlineItems(ix, { limit: 2 }).items.map((i) => i.name)).toEqual(['Bike pump', 'Tyre levers']);
    expect(offlineItems(ix, {}).total).toBe(4);
    expect(offlineItems(ix, { container_id: 'none' }).items.map((i) => i.name)).toEqual(['Spare key']);
    expect(offlineCounts(snapshot)).toEqual({ items: 4, containers: 4 });
  });

  it('knows a code however it is typed, and the code on a label printed before the container was recoded', () => {
    expect(offlineResolve(ix, 'bbbbb')).toEqual({ kind: 'item', id: 'i2', short_code: 'BBBBB', name: 'Bike pump' });
    expect(offlineResolve(ix, 'gar-b002')).toMatchObject({ kind: 'container', id: 'b2' });
    expect(offlineResolve(ix, 'GAR B002')).toMatchObject({ kind: 'container', id: 'b2' });
    expect(offlineResolve(ix, 'X-B001')).toMatchObject({ kind: 'container', id: 'b1', short_code: 'GAR-B001' });
    expect(offlineResolve(ix, 'X-B777')).toBeNull(); // an old code of a container that no longer exists
    expect(offlineResolve(ix, 'ZZZZZ')).toBeNull();
  });

  it('searches names, notes, part numbers, codes and places', () => {
    const names = (q: string) => offlineSearch(ix, q).results.map((r) => r.name);
    expect(names('pump')).toEqual(['Bike pump', 'Old pump']); // the archived one last
    expect(names('schrader')).toEqual(['Bike pump']);
    expect(names('JL-400')).toEqual(['Jump leads']);
    expect(names('HAL-1234')).toEqual(['Jump leads']);
    expect(names('blue crate').slice(0, 2).sort()).toEqual(['Bike pump', 'Tyre levers']);
    expect(names('I-DDDDD')).toEqual(['Spare key']);
    expect(names('nothing here')).toEqual([]);
    expect(names('')).toEqual([]);
    const r = offlineSearch(ix, 'tyre').results[0]!;
    expect(r.container).toMatchObject({ id: 'b1', short_code: 'GAR-B001', name: 'Blue crate' });
    expect(r.container!.path.map((c) => c.name)).toEqual(['Garage', 'Blue crate']);
    expect(offlineSearch(ix, 'crate').containers.map((c) => c.name).sort()).toEqual(['Blue crate', 'Red crate']);
    expect(offlineSearch(ix, 'pump', { container: 'b2' }).results).toEqual([]);
    // within a container: the containers inside it, not itself and not its neighbours
    expect(offlineSearch(ix, 'crate', { container: 'b1' }).containers).toEqual([]);
    expect(offlineSearch(ix, 'crate', { container: ix.containers.get('b1')!.parent_id! }).containers.map((c) => c.name).sort()).toEqual(['Blue crate', 'Red crate']);
    expect(offlineSearch(ix, 'pump', { container: 'b1' }).total).toBe(offlineSearch(ix, 'pump', { container: 'b1' }).results.length);
    expect(offlineSearch(ix, 'pump', { status: 'active' }).results.map((x) => x.name)).toEqual(['Bike pump']);
  });

  it('copes with a copy that leaves the optional parts out', () => {
    const bare = indexOffline({ ...snapshot, aliases: undefined as never, items: snapshot.items.map(({ fts: _f, pns: _p, pv: _v, ...it }) => it as OfflineItem) });
    expect(offlineSearch(bare, 'pump 12V M3').results.length).toBeGreaterThan(0);
    expect(offlineResolve(bare, 'X-B001')).toBeNull();
  });
});
