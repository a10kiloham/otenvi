import { describe, expect, it } from 'vitest';
import { contentsLine, foundContainerLine, itemLine } from '../lib/format';

const item = (over: Record<string, unknown>) => ({ id: 'i1', name: 'Hue white old', primary_value: null, quantity: 1, quantity_unit: 'pcs', container_crumbs: [{ id: 'c1', name: 'Workshop', short_code: 'A', kind: 'room' }, { id: 'c2', name: 'Light bulbs', short_code: 'B', kind: 'box' }], ...over }) as never;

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
