import { describe, expect, it } from 'vitest';
import type { ContainerNode } from '../api/endpoints';
import { countLabel, movedText, pathTo, pickerRows, pruneTree, shortCount, touchedContainers, undoMoves, withRecent, type MoveResult, type PickerRow } from '../lib/move';

const node = (id: string, name: string, children: ContainerNode[] = []): ContainerNode => ({ id, name, kind: 'box', short_code: id.toUpperCase(), parent_id: null, content_hint: null, zone_code: null, children, subtree_item_count: 0 }) as unknown as ContainerNode;

// Workshop ─ Shelf ─ Box A ─ Tray
//                  └ Box B
// Garage ─ Crate
const tree = [node('ws', 'Workshop', [node('shelf', 'Shelf', [node('a', 'Box A', [node('tray', 'Tray')]), node('b', 'Box B')])]), node('garage', 'Garage', [node('crate', 'Crate')])];
const places = (rows: PickerRow[]) => rows.map((r) => (r.type === 'header' ? `# ${r.title}` : `${r.recent ? '*' : ''}${r.node.name}${r.here ? ' (here)' : ''}`));
const moved = (over: Partial<MoveResult>): MoveResult => ({ to: 'b', items: [], containers: [], unchanged: 0, ...over });

describe('saying what moved', () => {
  it('counts items and containers in words', () => {
    expect(countLabel(1, 0)).toBe('1 item');
    expect(countLabel(3, 0)).toBe('3 items');
    expect(countLabel(0, 2)).toBe('2 containers');
    expect(countLabel(3, 1)).toBe('3 items and 1 container');
    expect(shortCount(3, 0)).toBe('3 items');
    expect(shortCount(3, 1)).toBe('4 things');
  });
  it('words the confirmation by how much moved and where to', () => {
    expect(movedText(moved({ items: [{ id: 'i1', from: 'a' }] }), 'Box B')).toBe('Moved to Box B');
    expect(movedText(moved({ items: [{ id: 'i1', from: 'a' }, { id: 'i2', from: 'a' }] }), 'Box B')).toBe('2 items moved to Box B');
    expect(movedText(moved({ items: [{ id: 'i1', from: 'a' }], containers: [{ id: 'tray', from: 'a' }] }), 'Box B')).toBe('1 item and 1 container moved to Box B');
    expect(movedText(moved({ to: null, items: [{ id: 'i1', from: 'a' }] }), '')).toBe('Moved to no container');
    expect(movedText(moved({ to: null, containers: [{ id: 'a', from: 'shelf' }] }), '')).toBe('Moved to the top level');
  });
  it('says what a moved container is called now, when its identifier changed with the place', () => {
    const one = moved({ containers: [{ id: 'a', from: 'stairs' }], recoded: [{ id: 'a', from: 'US-B006', to: 'RL-B004' }, { id: 'tray', from: 'US-T001', to: 'RL-T001' }] });
    expect(movedText(one, 'Rack Left')).toBe('Moved to Rack Left. It is now RL-B004');
    const two = moved({ containers: [{ id: 'a', from: 'stairs' }, { id: 'b', from: 'stairs' }], recoded: [{ id: 'a', from: 'US-B006', to: 'RL-B004' }] });
    expect(movedText(two, 'Rack Left')).toBe('2 containers moved to Rack Left. 1 identifier changed');
    expect(movedText(moved({ containers: [{ id: 'a', from: 'stairs' }], recoded: [] }), 'Rack Left')).toBe('Moved to Rack Left');
  });
});

describe('putting things back', () => {
  it('is one move for each place things came from', () => {
    const r = moved({ items: [{ id: 'i1', from: 'a' }, { id: 'i2', from: null }, { id: 'i3', from: 'a' }], containers: [{ id: 'tray', from: 'a' }] });
    expect(undoMoves(r)).toEqual([
      { to: 'a', items: ['i1', 'i3'], containers: ['tray'] },
      { to: null, items: ['i2'], containers: [] },
    ]);
    expect(undoMoves(moved({}))).toEqual([]);
  });
  it('knows which containers show something different afterwards', () => {
    const r = moved({ items: [{ id: 'i1', from: 'a' }, { id: 'i2', from: null }], containers: [{ id: 'tray', from: 'a' }] });
    expect(touchedContainers(r).sort()).toEqual(['a', 'b', 'tray']);
  });
});

describe('the list of destinations', () => {
  it('finds the way down to a container', () => {
    expect(pathTo(tree, 'tray')).toEqual(['ws', 'shelf', 'a', 'tray']);
    expect(pathTo(tree, 'nope')).toEqual([]);
    expect(pathTo(tree, null)).toEqual([]);
  });
  it('leaves out containers being moved, with everything inside them', () => {
    const left = pruneTree(tree, new Set(['a']));
    expect(pathTo(left, 'a')).toEqual([]);
    expect(pathTo(left, 'tray')).toEqual([]);
    expect(pathTo(left, 'b')).toEqual(['ws', 'shelf', 'b']);
    expect(pruneTree(tree, new Set())).toBe(tree);
  });
  it('marks the place the things are in and does not offer the containers being moved', () => {
    const open = new Set(pathTo(tree, 'a'));
    expect(places(pickerRows(tree, { open, filter: '', from: 'a' }))).toEqual(['Workshop', 'Shelf', 'Box A (here)', 'Tray', 'Box B', 'Garage', 'Crate']);
    expect(places(pickerRows(tree, { open, filter: '', from: 'shelf', exclude: ['a'] }))).toEqual(['Workshop', 'Shelf (here)', 'Box B', 'Garage', 'Crate']);
  });
  it('lists recently used destinations first, with where they are', () => {
    const rows = pickerRows(tree, { open: new Set(), filter: '', from: 'a', recent: ['b', 'gone', 'a', 'crate', 'garage'] });
    expect(places(rows)).toEqual(['# Recent', '*Box B', '*Crate', '*Garage', '# All places', 'Workshop', 'Shelf', 'Garage', 'Crate']);
    const b = rows[1]!;
    expect(b.type === 'place' && b.trail).toBe('Workshop › Shelf');
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length); // a recent place is also in the tree: keys stay distinct
    // no more than a handful, none while searching, and no headings without any
    expect(pickerRows(tree, { open: new Set(), filter: '', recent: ['b', 'crate', 'garage', 'ws', 'shelf', 'tray'] }).filter((r) => r.type === 'place' && r.recent)).toHaveLength(4);
    expect(places(pickerRows(tree, { open: new Set(), filter: 'box', recent: ['crate'] }))).toEqual(['Workshop', 'Shelf', 'Box A', 'Box B']);
    expect(places(pickerRows(tree, { open: new Set(), filter: '', from: 'a', recent: ['a', 'gone'] }))[0]).toBe('Workshop');
  });
  it('remembers destinations most recent first without repeats', () => {
    expect(withRecent(undefined, 'a')).toEqual(['a']);
    expect(withRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
    expect(withRecent(['a', 'b', 'c'], 'd', 3)).toEqual(['d', 'a', 'b']);
  });
});
