import { describe, expect, it } from 'vitest';
import { byContainer, bytesText, deletePhotosQuestion, itemsStillHere, keptText, lastReadText, photoDay, photoGoneText, photoKeptOnly, photosKeptText, photosRowLine, photoItemLine, photoListTitle, photoTileLine, photoUnread, photoWhen, readAgainQuestion, readAgainText, sourcePhotoId } from '../lib/contents-photo';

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

describe('the gallery of kept photos', () => {
  const now = new Date(2026, 10, 22, 12, 0);
  const photo = (over: Record<string, unknown> = {}) => ({ id: 'p1', owner_id: 'box', items: [thing(), thing()], added: 2, created_at: new Date(2026, 10, 16, 19, 8).toISOString(), last_read: null, bytes: 900_000, container_name: 'Box', container_code: 'WB-B001', container_kind: 'box', ...over }) as any;

  it('puts the day and what came of the photo under its tile', () => {
    expect(photoDay(photo().created_at, now)).toBe('16 Nov');
    expect(photoDay(new Date(2025, 0, 3).toISOString(), now)).toBe('3 Jan 2025');
    expect(photoTileLine(photo(), now)).toBe('16 Nov · 2 items');
    expect(photoTileLine(photo({ items: [thing()] }), now)).toBe('16 Nov · 1 item');
    expect(photoTileLine(photo({ items: [], added: 3 }), now)).toBe('16 Nov · no items');
    expect(photoTileLine(photo({ items: [], added: 0, last_read: { n: 1, at: 'x', error: 'no key' } }), now)).toBe('16 Nov · not read');
    expect(photoTileLine(photo({ items: [], added: 0, last_read: { n: 0, at: 'x' } }), now)).toBe('16 Nov · not read');
  });
  it('knows a photo that was never read from one that showed nothing', () => {
    expect(photoUnread(photo())).toBe(false);
    expect(photoUnread(photo({ items: [], added: 0 }))).toBe(false); // kept before readings were recorded
    expect(photoUnread(photo({ items: [], added: 0, last_read: { n: 1, at: 'x', found: 0, added: 0 } }))).toBe(false);
    expect(photoUnread(photo({ items: [], added: 0, last_read: { n: 0, at: 'x' } }))).toBe(true);
    // a second reading that failed does not undo the first
    expect(photoUnread(photo({ last_read: { n: 2, at: 'x', error: 'timeout' } }))).toBe(false);
  });
  it('says how much is kept', () => {
    expect(bytesText(0)).toBe('');
    expect(bytesText(300)).toBe('1 KB');
    expect(bytesText(860 * 1024)).toBe('860 KB');
    expect(bytesText(2.34 * 1024 * 1024)).toBe('2.3 MB');
    expect(bytesText(48 * 1024 * 1024)).toBe('48 MB');
    expect(keptText([])).toBe('');
    expect(keptText([photo()])).toBe('1 photo · 879 KB');
    expect(keptText([photo({ bytes: 3 * 1024 * 1024 }), photo({ bytes: 2 * 1024 * 1024 })])).toBe('2 photos · 5.0 MB');
    expect(keptText([{}, {}])).toBe('2 photos'); // a list saved by an earlier version of the app has no sizes
  });
  it('groups the photos by container, newest container first', () => {
    const g = byContainer([photo({ id: 'c', owner_id: 'b2', container_name: 'Second', container_code: 'WB-B002' }), photo({ id: 'b' }), photo({ id: 'a', owner_id: 'b2', container_name: 'Second', container_code: 'WB-B002' }), photo({ id: 'z', owner_id: 'gone', container_name: null, container_code: null })]);
    expect(g.map((x) => [x.name, x.code, x.photos.map((p) => p.id)])).toEqual([['Second', 'WB-B002', ['c', 'a']], ['Box', 'WB-B001', ['b']], ['A container that no longer exists', null, ['z']]]);
  });
  it('says what the latest reading did, when there is something to say', () => {
    const at = new Date(2026, 10, 22, 19, 20).toISOString();
    expect(lastReadText(photo())).toBeNull();
    expect(lastReadText(photo({ last_read: { n: 1, at, found: 2, added: 2 } }))).toBeNull();
    expect(lastReadText(photo({ last_read: { n: 0, at } }))).toContain('Not read yet');
    expect(lastReadText(photo({ last_read: { n: 1, at, error: 'No API key configured for anthropic' } }))).toBe('The reading failed: No API key configured for anthropic');
    expect(lastReadText(photo({ last_read: { n: 3, at, error: 'timeout' } }))).toBe('The last reading failed: timeout');
    expect(lastReadText(photo({ last_read: { n: 2, at, model: 'claude-sonnet-5-5', found: 4, added: 1, removed: 2 } }))).toBe('Read again 22 Nov 2026, 19:20 by claude-sonnet-5-5: 1 added, 2 deleted.');
    expect(lastReadText(photo({ last_read: { n: 2, at, found: 4, added: 0 } }))).toBe('Read again 22 Nov 2026, 19:20: nothing new.');
  });
  it('asks before reading again, and offers to read afresh only when that could delete something', () => {
    const moved = thing({ container_id: 'room', container_name: 'Office' });
    expect(itemsStillHere(photo({ items: [thing(), moved] }))).toBe(1);
    expect(readAgainQuestion([photo({ items: [] })])).toEqual({ title: 'Read this photo again?', message: 'Anything the AI finds in it that is not listed yet is added.', add: 'Read again', afresh: null });
    expect(readAgainQuestion([photo({ items: [moved] })]).afresh).toBeNull();
    const one = readAgainQuestion([photo({ items: [thing(), moved] })]);
    expect(one).toMatchObject({ add: 'Add what is missing', afresh: 'Read afresh' });
    expect(one.message).toContain('the item added from this photo stays');
    expect(one.message).toContain('any it no longer names is deleted');
    expect(one.message).toContain('Items you added by hand or moved somewhere else stay.');
    const many = readAgainQuestion([photo(), photo({ items: [thing()] }), photo({ items: [] })]);
    expect(many.title).toBe('Read 3 photos again?');
    expect(many.message).toContain('the 3 items added from these photos stay');
    expect(readAgainQuestion([photo({ items: [] }), photo({ items: [] })]).message).toBe('Anything the AI finds in them that is not listed yet is added.');
  });
  it('says what reading again did', () => {
    expect(readAgainText({ photos: 1, created: 3, removed: 0, failed: 0 })).toEqual({ text: '3 items added', bad: false });
    expect(readAgainText({ photos: 1, created: 1, removed: 2, failed: 0 })).toEqual({ text: '1 item added, 2 deleted', bad: false });
    expect(readAgainText({ photos: 1, created: 0, removed: 0, failed: 0 })).toEqual({ text: 'Nothing new in this photo', bad: false });
    expect(readAgainText({ photos: 3, created: 0, removed: 0, failed: 0 })).toEqual({ text: 'Nothing new in these photos', bad: false });
    expect(readAgainText({ photos: 3, created: 4, removed: 0, failed: 1 })).toEqual({ text: '4 items added · 1 could not be read', bad: false });
    expect(readAgainText({ photos: 1, created: 0, removed: 0, failed: 1, error: 'No API key configured for anthropic' })).toEqual({ text: 'No API key configured for anthropic', bad: true });
    expect(readAgainText({ photos: 2, created: 0, removed: 0, failed: 2 })).toEqual({ text: 'The photos could not be read', bad: true });
  });
  it('asks before deleting photos, and says the items stay', () => {
    expect(deletePhotosQuestion([photo()])).toEqual({ title: 'Delete this photo?', message: 'The 2 items added from it stay in the list.' });
    expect(deletePhotosQuestion([photo({ items: [thing()] })]).message).toBe('The item added from it stays in the list.');
    expect(deletePhotosQuestion([photo({ items: [] })])).toEqual({ title: 'Delete this photo?', message: undefined });
    expect(deletePhotosQuestion([photo(), photo({ items: [thing()] })])).toEqual({ title: 'Delete 2 photos?', message: 'The 3 items added from them stay in the list.' });
  });
});

describe('photos kept without a reading, and the row on a container', () => {
  const base = { id: 'p', owner_id: 'c', items: [], added: 0, created_at: '2026-11-22T10:00:00Z' };
  const now = new Date('2026-11-23T10:00:00Z');
  it('tells a photo that was only kept from one whose reading did not finish', () => {
    const kept = { ...base, last_read: { n: 0, at: base.created_at, kept_only: true } };
    const unfinished = { ...base, last_read: { n: 0, at: base.created_at } };
    expect(photoKeptOnly(kept)).toBe(true);
    expect(photoKeptOnly(unfinished)).toBe(false);
    expect(photoUnread(kept)).toBe(true);
    expect(lastReadText(kept)).toContain('Kept to look at');
    expect(lastReadText(unfinished)).toContain('did not finish');
    expect(photoTileLine(kept, now)).toBe('22 Nov · not read');
    expect(photoTileLine({ ...kept, is_main: true }, now)).toBe('22 Nov · main photo');
    expect(photoTileLine({ ...base, is_main: true, items: [{ id: 'i', name: 'x', quantity: 1, container_id: 'c', container_name: 'C' }], added: 1, last_read: { n: 1, at: base.created_at } }, now)).toBe('22 Nov · 1 item');
  });
  it('asks for a first reading in other words than for reading again', () => {
    const kept = { ...base, last_read: { n: 0, at: base.created_at, kept_only: true } };
    expect(readAgainQuestion([kept])).toMatchObject({ title: 'Have the AI read this photo?', add: 'Read with AI', afresh: null });
    expect(readAgainQuestion([kept, { ...base, last_read: null }]).title).toBe('Read 2 photos again?');
  });
  it('says how many photos a container has, and what happened to the ones just added', () => {
    expect(photosRowLine([], now)).toBe('None yet. Photos taken of it are kept here');
    expect(photosRowLine([base], now)).toBe('1 photo · taken 22 Nov');
    expect(photosRowLine([base, { created_at: '2026-11-15T10:00:00Z' }], now)).toBe('2 photos · latest 22 Nov');
    expect(photosKeptText(1, 0)).toEqual({ text: 'Photo kept', bad: false });
    expect(photosKeptText(2, 1)).toEqual({ text: '2 photos kept · 1 could not be saved', bad: false });
    expect(photosKeptText(0, 2)).toEqual({ text: 'The photos could not be saved', bad: true });
  });
});
