import { describe, expect, it } from 'vitest';
import { photoGoneText, photoItemLine, photoListTitle, photoWhen, sourcePhotoId } from '../lib/contents-photo';

const thing = (over: Partial<{ quantity: number; container_id: string | null; container_name: string | null }> = {}) => ({ id: 'i1', name: 'Hammer', quantity: 1, container_id: 'box', container_name: 'Box', ...over });

describe('the photos a container was read from', () => {
  it('says when a photo was taken', () => {
    const d = new Date(2026, 10, 16, 19, 8);
    expect(photoWhen(d.toISOString())).toBe('16 Nov 2026, 19:08');
    expect(photoWhen('not a date')).toBe('');
  });
  it('adds a line to an item only when there is something to say', () => {
    expect(photoItemLine(thing(), 'box')).toBe('');
    expect(photoItemLine(thing({ quantity: 12 }), 'box')).toBe('12 of them');
    expect(photoItemLine(thing({ container_id: 'room', container_name: 'Office' }), 'box')).toBe('now in Office');
    expect(photoItemLine(thing({ quantity: 2, container_id: null, container_name: null }), 'box')).toBe('2 of them · no longer in a container');
  });
  it('counts what the photo produced', () => {
    expect(photoListTitle({ items: [thing(), thing()] })).toBe('Added from this photo · 2');
    expect(photoListTitle({ items: [] })).toBe('Added from this photo');
  });
  it('accounts for things that were added and are gone again', () => {
    expect(photoGoneText({ items: [thing()], added: 1 })).toBeNull();
    expect(photoGoneText({ items: [thing()], added: 2 })).toBe('One more was added and has been deleted since.');
    expect(photoGoneText({ items: [thing()], added: 4 })).toBe('3 more were added and have been deleted since.');
    expect(photoGoneText({ items: [], added: 1 })).toBe('The one item added from this photo has been deleted since.');
    expect(photoGoneText({ items: [], added: 3 })).toBe('All 3 items added from this photo have been deleted since.');
    expect(photoGoneText({ items: [], added: 0 })).toBe('Nothing was added from this photo.');
  });
  it('finds the photo an item was added from', () => {
    expect(sourcePhotoId({ extra: { detected: { confidence: 0.4, photo_id: 'P1' } } })).toBe('P1');
    expect(sourcePhotoId({ extra: { detected: { confidence: 0.4 } } })).toBeNull();
    expect(sourcePhotoId({ extra: {} })).toBeNull();
    expect(sourcePhotoId({})).toBeNull();
  });
});
