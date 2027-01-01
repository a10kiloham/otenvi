import { describe, expect, it } from 'vitest';
import { aboveLine, anyItemPhoto, contentsLine, foundContainerLine, itemImage, itemLine, itemsCount } from '../lib/format';
import { subtreeCounts } from '../lib/tree';

const item = (over: Record<string, unknown>) => ({ id: 'i1', name: 'Hue white old', primary_value: null, quantity: 1, quantity_unit: 'pcs', container_crumbs: [{ id: 'c1', name: 'Workshop', short_code: 'A', kind: 'room' }, { id: 'c2', name: 'Light bulbs', short_code: 'B', kind: 'box' }], ...over }) as never;

describe('the tile in front of an item', () => {
  it('knows the picture of an item, from a list or from a search', () => {
    expect(itemImage(item({}))).toBeNull();
    expect(itemImage(item({ image_path: 'a.jpg' }))).toBe('/api/items/i1/image');
    expect(itemImage(item({ image_url: '/api/items/i1/image?v=2' }))).toBe('/api/items/i1/image?v=2');
    expect(itemImage(item({ match: 'text', image_url: null }))).toBeNull();
    expect(itemImage(item({ match: 'text', image_url: '/x' }))).toBe('/x');
  });
  it('is shown for a whole list as soon as one item has a picture, and left out when none has', () => {
    expect(anyItemPhoto([item({}), item({})])).toBe(false);
    expect(anyItemPhoto([item({}), item({ image_path: 'a.jpg' })])).toBe(true);
    expect(anyItemPhoto([])).toBe(false);
    expect(anyItemPhoto(undefined)).toBe(false);
  });
});

describe('counts and places', () => {
  it('reads a count out', () => {
    expect(itemsCount(1)).toBe('1 item');
    expect(itemsCount(12)).toBe('12 items');
  });
  it('says what the container an item is in is itself in', () => {
    const crumbs = [{ id: 'a', name: 'Home' }, { id: 'b', name: 'Office' }, { id: 'c', name: 'Top Shelf' }] as never;
    expect(aboveLine(crumbs)).toBe('Home › Office');
    expect(aboveLine([{ id: 'a', name: 'Home' }] as never)).toBe('');
    expect(aboveLine(null)).toBe('');
  });
  it('finds how many items every container in the tree holds', () => {
    const tree = [{ id: 'r', subtree_item_count: 5, children: [{ id: 'b', subtree_item_count: 3, children: [] }, { id: 'old', children: [] }] }] as never;
    expect([...subtreeCounts(tree)]).toEqual([['r', 5], ['b', 3]]); // one without a number is left out
    expect(subtreeCounts(undefined).size).toBe(0);
  });
});

describe('list row text', () => {
  it('a container found by a search says where it is', () => {
    expect(foundContainerLine({ path: 'Garage / Shelf A / SMD parts box' })).toBe('Garage › Shelf A');
    expect(foundContainerLine({ path: 'Garage' })).toBe('');
    expect(foundContainerLine({})).toBe('');
    // found by a search inside Garage: from there on
    expect(foundContainerLine({ path: 'Garage / Shelf A / SMD parts box' }, 'Garage')).toBe('Shelf A');
    expect(foundContainerLine({ path: 'Garage / Shelf A' }, 'Garage')).toBe('');
    expect(foundContainerLine({ path: 'Garage 2 / Shelf A' }, 'Garage')).toBe('Garage 2');
  });
  it('an item found by a search inside a container says where it is from there on', () => {
    expect(itemLine(item({ quantity: 2 }), true, 'c1')).toBe('Light bulbs · ×2');
    expect(itemLine(item({ quantity: 2 }), true, 'c2')).toBe('×2');
    expect(itemLine(item({}), true, 'elsewhere')).toBe('Workshop › Light bulbs');
  });
  it('an item row is one line: location (when asked), key value, quantity', () => {
    expect(itemLine(item({}), false)).toBe('');
    expect(itemLine(item({ quantity: 4 }), false)).toBe('×4');
    expect(itemLine(item({ primary_value: 'E27', quantity: 2 }), true)).toBe('Workshop › Light bulbs · E27 · ×2');
  });
  it('does not repeat a value the name already says', () => {
    expect(itemLine(item({ name: 'M3 nuts', primary_value: 'M3' }), false)).toBe('');
  });
  it('a container row lists part of its contents, else the note, else Empty', () => {
    expect(contentsLine({ contents: ['Hue white old', 'Led bulbs'], content_hint: 'Bulbs' })).toBe('Hue white old, Led bulbs');
    expect(contentsLine({ contents: [], content_hint: ' Bulbs ' })).toBe('Bulbs');
    expect(contentsLine({ contents: [] })).toBe('Empty');
    expect(contentsLine({})).toBe(''); // older cached data without the list
  });
  it('leaves out a note that only repeats the name', () => {
    expect(contentsLine({ name: 'Plant Room', contents: [], content_hint: 'plant room ' })).toBe('Empty');
    expect(contentsLine({ name: 'Annexe', contents: [], content_hint: 'Garden Building' })).toBe('Garden Building');
    expect(contentsLine({ name: 'Plant Room', contents: ['Valve'], content_hint: 'Plant Room' })).toBe('Valve');
  });
});

describe('matchesLine', () => {
  it('says what a search found in a few words', async () => {
    const { matchesLine } = await import('../lib/format');
    expect(matchesLine(0, 0)).toBe('No matches');
    expect(matchesLine(1, 0)).toBe('1 item');
    expect(matchesLine(12, 2)).toBe('12 items, 2 containers');
    expect(matchesLine(0, 1)).toBe('1 container');
    expect(matchesLine(3, 30)).toBe('3 items, 30+ containers');
  });
});

describe('ancestorsOf', () => {
  it('lists the containers a container is in, nearest first', async () => {
    const { ancestorsOf } = await import('../lib/tree');
    const node = (id: string, children: unknown[] = []) => ({ id, name: id, children }) as never;
    const tree = [node('house', [node('workshop', [node('shelf', [node('box')])]), node('loft')]), node('shed')];
    expect(ancestorsOf(tree, 'box')!.map((c) => c.id)).toEqual(['shelf', 'workshop', 'house']);
    expect(ancestorsOf(tree, 'loft')!.map((c) => c.id)).toEqual(['house']);
    expect(ancestorsOf(tree, 'shed')).toEqual([]);
    expect(ancestorsOf(tree, 'nowhere')).toBeNull();
    expect(ancestorsOf(undefined, 'box')).toBeNull();
  });
});
