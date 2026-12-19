import { describe, expect, it } from 'vitest';
import { CONTAINER_ROUTE, TABS_ROUTE, UP_BACK, UP_PLACES, findInTree, kindLabel, upAction, upTo, type StackRoute } from '../lib/up';

const tabs = (tab: string): StackRoute => ({ name: TABS_ROUTE, state: { index: 0, routes: [{ name: tab }] } });
const box = (id: string): StackRoute => ({ name: CONTAINER_ROUTE, params: { id } });
const item: StackRoute = { name: 'item/[id]/index', params: { id: 'i1' } };

describe('header titles', () => {
  it('capitalises the kind of thing', () => {
    expect(kindLabel('box')).toBe('Box');
    expect(kindLabel('box', [{ id: 'box', name: 'box' }])).toBe('Box');
    expect(kindLabel('parts_drawer')).toBe('Parts Drawer');
    expect(kindLabel('k1', [{ id: 'k1', name: 'storage bin' }])).toBe('Storage Bin');
    expect(kindLabel(null)).toBe('');
  });
});

describe('the back arrow goes up to the parent', () => {
  it('is labelled with the name of the parent', () => {
    expect(upTo({ id: 'c2', kind: 'box', name: 'Top Shelf' })).toEqual({ to: 'container', id: 'c2', label: 'Top Shelf' });
    expect(upTo({ id: 'c2', kind: 'box', name: '  ' })).toEqual({ to: 'container', id: 'c2', label: 'Box' }); // no name: what it is
    expect(upTo({ id: 'c2', kind: 'box' })).toEqual({ to: 'container', id: 'c2', label: 'Box' });
    expect(upTo({ id: 'c2', kind: '' })).toEqual({ to: 'container', id: 'c2', label: 'Back' });
    expect(upTo(null)).toBe(UP_PLACES); // a top-level place
    expect(upTo(undefined)).toBe(UP_BACK); // not known yet
  });
  it('goes back when the parent is the page underneath', () => {
    expect(upAction([tabs('places'), box('room'), box('c2'), item], 3, upTo({ id: 'c2', kind: 'box' }))).toEqual({ type: 'pop', count: 1 });
  });
  it('goes back several pages when the parent is further down', () => {
    expect(upAction([tabs('places'), box('room'), box('other'), box('c2')], 3, upTo({ id: 'room', kind: 'room' }))).toEqual({ type: 'pop', count: 2 });
  });
  it('swaps in the parent when the page was opened from somewhere else (search, scan, the tree)', () => {
    expect(upAction([tabs('find'), item], 1, upTo({ id: 'c2', kind: 'box' }))).toEqual({ type: 'replace', id: 'c2' });
    expect(upAction([tabs('places'), box('c2')], 1, upTo({ id: 'room', kind: 'room' }))).toEqual({ type: 'replace', id: 'room' });
  });
  it('a top-level place goes to the Places list, whichever tab was open', () => {
    expect(upAction([tabs('places'), box('b1')], 1, UP_PLACES)).toEqual({ type: 'pop', count: 1 });
    expect(upAction([tabs('find'), box('b1')], 1, UP_PLACES)).toEqual({ type: 'places' });
    expect(upAction([{ name: TABS_ROUTE }, box('b1')], 1, UP_PLACES)).toEqual({ type: 'places' });
  });
  it('falls back to a plain back when the parent is unknown', () => {
    expect(upAction([tabs('find'), item], 1, UP_BACK)).toEqual({ type: 'back' });
  });
  it('finds a container and its parent in the tree', () => {
    const tree = [{ id: 'b1', kind: 'building', children: [{ id: 'r1', kind: 'room', children: [{ id: 'c2', kind: 'box', children: [] }] }] }] as never;
    expect(findInTree(tree, 'c2')?.parent?.id).toBe('r1');
    expect(findInTree(tree, 'b1')?.parent).toBeNull();
    expect(findInTree(tree, 'nope')).toBeNull();
    expect(findInTree(undefined, 'c2')).toBeNull();
  });
});
