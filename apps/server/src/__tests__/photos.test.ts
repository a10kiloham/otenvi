import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { testApp } from './helpers.js';
import { _setProviderImpl, bagName } from '../ai/index.js';
import type { CompletionRequest } from '../ai/providers/types.js';
import { requestImages } from '../ai/providers/types.js';
import { deleteSetting, setSetting } from '../services/settings.js';

let t: Awaited<ReturnType<typeof testApp>>;
let b64: string;
const img = async (r: number) => (await sharp({ create: { width: 80, height: 60, channels: 3, background: { r, g: 40, b: 40 } } }).jpeg().toBuffer()).toString('base64');
beforeAll(async () => { t = await testApp(); b64 = await img(200); });
afterAll(async () => { await t.close(); });
afterEach(() => { _setProviderImpl('anthropic', null); deleteSetting(t.ctx, 'anthropic_api_key'); });

describe('item photos', () => {
  it('stores several photos, first is the main one, main can change, delete promotes the next', async () => {
    const it0 = (await t.api('POST', '/api/items', { name: 'Mystery part' })).body;
    expect((await t.api('GET', `/api/items/${it0.id}/photos`)).body).toEqual([]);
    const one = await t.api('POST', `/api/items/${it0.id}/photos`, { image_base64: b64 });
    expect(one.status).toBe(201);
    expect(one.body).toHaveLength(1);
    expect(one.body[0].is_main).toBe(true);
    const two = (await t.api('POST', `/api/items/${it0.id}/photos`, { image_base64: await img(10) })).body;
    expect(two).toHaveLength(2);
    expect(two.map((x: any) => x.is_main)).toEqual([true, false]);
    // the item thumbnail route serves the main photo
    expect((await t.api('GET', `/api/items/${it0.id}`)).body.image_url).toContain(`/api/items/${it0.id}/image`);
    expect((await t.app.inject({ method: 'GET', url: `/api/items/${it0.id}/image?w=64` })).statusCode).toBe(200);
    const ph = await t.app.inject({ method: 'GET', url: `${two[1].url}?w=64` });
    expect(ph.statusCode).toBe(200);
    expect(ph.headers['content-type']).toBe('image/jpeg');
    const swapped = (await t.api('POST', `/api/items/${it0.id}/photos/${two[1].id}/main`)).body;
    expect(swapped[0].id).toBe(two[1].id);
    expect((await t.api('DELETE', `/api/photos/${two[1].id}`)).status).toBe(200);
    const left = (await t.api('GET', `/api/items/${it0.id}/photos`)).body;
    expect(left).toHaveLength(1);
    expect(left[0]).toMatchObject({ id: two[0].id, is_main: true });
    await t.api('DELETE', `/api/photos/${left[0].id}`);
    expect((await t.api('GET', `/api/items/${it0.id}`)).body.image_url).toBeNull();
  });

  it('adopts an image stored through the single-image route', async () => {
    const it0 = (await t.api('POST', '/api/items', { name: 'Old style' })).body;
    await t.api('POST', `/api/items/${it0.id}/image`, { image_base64: b64 });
    const list = (await t.api('GET', `/api/items/${it0.id}/photos`)).body;
    expect(list).toHaveLength(1);
    expect(list[0].is_main).toBe(true);
    expect((await t.api('GET', `/api/items/${it0.id}/photos`)).body).toHaveLength(1); // not adopted twice
  });

  it('suggests a name from all stored photos without changing the item', async () => {
    const it0 = (await t.api('POST', '/api/items', { name: 'Thing' })).body;
    expect((await t.api('POST', `/api/items/${it0.id}/suggest-name`)).status).toBe(400); // no photos
    await t.api('POST', `/api/items/${it0.id}/photos`, { image_base64: b64 });
    expect((await t.api('POST', `/api/items/${it0.id}/suggest-name`)).status).toBe(409); // no key
    setSetting(t.ctx, 'anthropic_api_key', 'sk-test');
    await t.api('POST', `/api/items/${it0.id}/photos`, { image_base64: await img(90) });
    let seen: CompletionRequest | null = null;
    _setProviderImpl('anthropic', async (req) => { seen = req; return { text: '{"suggested_name":"Cordless drill Makita DHP485","reason":"model plate reads DHP485","confidence":0.9,"category_path_guess":null}', model: req.model, inputTokens: 100, outputTokens: 20, stopReason: 'end_turn' }; });
    const r = (await t.api('POST', `/api/items/${it0.id}/suggest-name`)).body;
    expect(requestImages(seen!)).toHaveLength(2);
    expect(seen!.text).toContain('Current name: "Thing"');
    expect(r).toMatchObject({ suggested_name: 'Cordless drill Makita DHP485', current_name: 'Thing', photos_used: 2, confidence: 0.9 });
    expect((await t.api('GET', `/api/items/${it0.id}`)).body.name).toBe('Thing');
    // same name back → no suggestion
    _setProviderImpl('anthropic', async (req) => ({ text: '{"suggested_name":"thing","reason":"fine","confidence":0.8}', model: req.model, inputTokens: 1, outputTokens: 1, stopReason: 'end_turn' }));
    expect((await t.api('POST', `/api/items/${it0.id}/suggest-name`)).body.suggested_name).toBeNull();
  });
});

describe('container photo and items from a photo', () => {
  it('shows one photo per container at any level, and keeps the earlier ones as its history', async () => {
    const room = (await t.api('POST', '/api/containers', { name: 'Photo room', kind: 'room' })).body;
    expect((await t.api('GET', `/api/containers/${room.id}`)).body.photo).toBeNull();
    expect((await t.api('GET', `/api/containers/${room.id}/contents-photos`)).body.photos).toEqual([]);
    const a = (await t.api('POST', `/api/containers/${room.id}/photo`, { image_base64: b64 })).body.photo;
    const b = (await t.api('POST', `/api/containers/${room.id}/photo`, { image_base64: await img(5) })).body.photo;
    expect(b.id).not.toBe(a.id);
    expect((await t.api('GET', `/api/containers/${room.id}`)).body.photo.id).toBe(b.id);
    expect((await t.app.inject({ method: 'GET', url: a.url })).statusCode).toBe(200); // replaced on the page, still kept
    // a photo added only to be kept: stored, not read, no AI asked
    const k = await t.api('POST', `/api/containers/${room.id}/contents-photos`, { image_base64: await img(6) });
    expect(k.status).toBe(201);
    expect(k.body.photo).toMatchObject({ owner_id: room.id, items: [], added: 0, container_name: 'Photo room', last_read: { n: 0, kept_only: true } });
    let list = (await t.api('GET', `/api/containers/${room.id}/contents-photos`)).body.photos;
    expect(list.map((x: any) => x.id).sort()).toEqual([a.id, b.id, k.body.photo.id].sort());
    expect(list.filter((x: any) => x.is_main).map((x: any) => x.id)).toEqual([b.id]);
    for (const x of list) expect(x.last_read).toMatchObject({ n: 0, kept_only: true });
    // taken off the page: no longer the container's own photo, still one of its photos
    expect((await t.api('DELETE', `/api/containers/${room.id}/photo`)).body).toMatchObject({ ok: true, kept: true });
    expect((await t.api('GET', `/api/containers/${room.id}/photo`)).body.photo).toBeNull();
    list = (await t.api('GET', `/api/containers/${room.id}/contents-photos`)).body.photos;
    expect(list).toHaveLength(3);
    expect(list.some((x: any) => x.is_main)).toBe(false);
    // only deleting in the gallery removes one; the container's own photo can be deleted there too
    const c = (await t.api('POST', `/api/containers/${room.id}/photo`, { image_base64: await img(7) })).body.photo;
    expect((await t.api('POST', '/api/contents-photos/delete', { ids: [a.id, c.id] })).body).toMatchObject({ deleted: [a.id, c.id], missing: 0 });
    expect((await t.app.inject({ method: 'GET', url: a.url })).statusCode).toBe(404);
    expect((await t.api('GET', `/api/containers/${room.id}`)).body.photo).toBeNull();
    expect((await t.api('GET', `/api/containers/${room.id}/contents-photos`)).body.photos).toHaveLength(2);
  });

  it('creates an item per detected thing, best guesses included, and never twice across photos', async () => {
    setSetting(t.ctx, 'anthropic_api_key', 'sk-test');
    const box = (await t.api('POST', '/api/containers', { name: 'Photo box', kind: 'box' })).body;
    await t.api('POST', '/api/items', { name: 'Zip ties 200 mm', container_id: box.id });
    let seen: CompletionRequest | null = null;
    _setProviderImpl('anthropic', async (req) => { seen = req; return { text: JSON.stringify({ items: [
      { name: 'Cordless drill', category_path_guess: null, quantity: 1, confidence: 0.9, notes: 'Makita' },
      { name: 'Zip ties 200 mm', quantity: 50, confidence: 0.8 },
      { name: 'Resistor 10 kΩ', category_path_guess: 'Electronics / Resistors', params_guess: { resistance: '10 kΩ' }, quantity: 20, confidence: 0.7 },
      { category_path_guess: 'Electronics / Resistors', confidence: 0.2, notes: 'could not read value' },
      { name: 'cordless drill', quantity: 1 },
    ] }), model: req.model, inputTokens: 1000, outputTokens: 200, stopReason: 'end_turn' }; });
    const r = (await t.api('POST', `/api/containers/${box.id}/items-from-photo`, { image_base64: b64 })).body;
    expect(seen!.text).toContain('- Zip ties 200 mm');
    expect(seen!.text).toContain('Photo box');
    expect(r.created).toBe(3);
    expect(r.detected.map((d: any) => [d.name, !!d.item, d.skipped ?? null])).toEqual([
      ['Cordless drill', true, null], ['Zip ties 200 mm', false, 'already in this container'], ['Resistor 10 kΩ', true, null], ['Resistors', true, null],
    ]);
    const res = r.detected[2].item;
    expect(res).toMatchObject({ name: 'Resistor 10 kΩ', quantity: 20, source: 'photo', container_id: box.id, category_path: 'Electronics / Resistors' });
    expect(r.detected[0].item.category_id).toBeNull();
    // second photo of the same box: nothing new
    const again = (await t.api('POST', `/api/containers/${box.id}/items-from-photo`, { image_base64: b64 })).body;
    expect(again.created).toBe(0);
    expect((await t.api('GET', `/api/containers/${box.id}/contents`)).body.total).toBe(4);
    // dry run creates nothing
    _setProviderImpl('anthropic', async (req) => ({ text: '{"items":[{"name":"Hammer"}]}', model: req.model, inputTokens: 1, outputTokens: 1, stopReason: 'end_turn' }));
    const dry = (await t.api('POST', `/api/containers/${box.id}/items-from-photo`, { image_base64: b64, dry_run: '1' })).body;
    expect(dry.created).toBe(0);
    expect(dry.detected[0]).toMatchObject({ name: 'Hammer', item: null });
  });

  it('leaves out clutter and names a labelled bag after its label', async () => {
    setSetting(t.ctx, 'anthropic_api_key', 'sk-test');
    const box = (await t.api('POST', '/api/containers', { name: 'Bag box', kind: 'box' })).body;
    let seen: CompletionRequest | null = null;
    _setProviderImpl('anthropic', async (req) => { seen = req; return { text: JSON.stringify({ items: [
      { name: 'Smart bulbs', bag_label: 'Hue', quantity: 1 },
      { name: 'M3 nuts zip-lock bag', quantity: 2 },
      { name: 'Empty zip bag', quantity: 3 },
      { name: '2 empty plastic bags' },
      { name: 'Antistatic foil bags (empty/used)', quantity: 4 },
      { name: 'Label printer', bag_label: null },
      { name: "Mesh zip bag labeled 'POE Splitters'" },
      { name: "Mesh zip bag (label partially obscured, ends '...cks')" },
      { name: 'GU10 spotlight housing (white, empty fitting)' },
      { name: 'Assorted USB cables', bag_label: 'Unlabelled handwritten' },
      { name: 'Unlabelled handwritten text bag' },
      { name: 'Unidentified bag of screws' },
    ] }), model: req.model, inputTokens: 1, outputTokens: 1, stopReason: 'end_turn' }; });
    const r = (await t.api('POST', `/api/containers/${box.id}/items-from-photo`, { image_base64: b64 })).body;
    expect(r.detected.map((d: any) => d.name)).toEqual(['Zipper bag of Hue', 'Zipper bag of M3 nuts', 'Label printer', 'Zipper bag of POE Splitters', "Mesh zip bag (label partially obscured, ends '...cks')", 'GU10 spotlight housing (white, empty fitting)', 'Assorted USB cables', 'Unidentified bag of screws']);
    expect(r.detected[1].item.quantity).toBe(2);
    // the model is told the same rules
    expect(seen!.system).toContain('"Zipper bag of " followed by the label\'s words exactly as written');
    expect(seen!.system).toContain('do not list anything that is inside it');
    expect(seen!.system).toContain('empty bags');
    expect(seen!.system).toContain('a single cable tie');
    expect(seen!.system).toContain('a few loose wires');
    expect(seen!.system).toContain('A mains plug with no cable attached is stock');
    expect(seen!.system).toContain('the plug on the end of a cable');
  });
});

describe('a zipper bag with a label', () => {
  it('is named after the label, however the label arrives', () => {
    expect(bagName('Hue')).toBe('Zipper bag of Hue');
    expect(bagName('Hue Zip Bag')).toBe('Zipper bag of Hue');
    expect(bagName('Zipper bag of M3 nuts')).toBe('Zipper bag of M3 nuts');
    expect(bagName('M3 nuts zip-lock bag')).toBe('Zipper bag of M3 nuts');
    expect(bagName("Mesh zip pouch labelled 'Rivet Gun'")).toBe('Zipper bag of Rivet Gun');
    // a label that just ends in "bags" keeps its words
    expect(bagName('Vacuum bags')).toBe('Zipper bag of Vacuum bags');
    // not labels
    expect(bagName('Unlabelled')).toBeNull();
    expect(bagName('Zip bag')).toBeNull();
  });
});

describe("the photos a container's items were read from", () => {
  const says = (items: unknown[]) => _setProviderImpl('anthropic', async (req) => ({ text: JSON.stringify({ items }), model: req.model, inputTokens: 1, outputTokens: 1, stopReason: 'end_turn' }));
  const kept = async (id: string) => (await t.api('GET', `/api/containers/${id}/contents-photos`)).body.photos;

  it('keeps each photo with the container, with the items it produced', async () => {
    setSetting(t.ctx, 'anthropic_api_key', 'sk-test');
    const room = (await t.api('POST', '/api/containers', { name: 'Photo room', kind: 'room' })).body;
    const box = (await t.api('POST', '/api/containers', { name: 'Photo box', kind: 'box', parent_id: room.id })).body;
    expect(await kept(box.id)).toEqual([]);

    // a dry run keeps nothing
    says([{ name: 'Hammer' }, { name: 'Pliers', quantity: 2 }]);
    expect((await t.api('POST', `/api/containers/${box.id}/items-from-photo`, { image_base64: b64, dry_run: '1' })).body.photo).toBeNull();
    expect(await kept(box.id)).toEqual([]);

    const first = (await t.api('POST', `/api/containers/${box.id}/items-from-photo`, { image_base64: b64 })).body;
    expect(first.photo).toMatchObject({ owner_kind: 'contents', owner_id: box.id, is_main: false });
    expect(first.detected.map((d: any) => d.item.extra.detected.photo_id)).toEqual([first.photo.id, first.photo.id]);
    expect((await t.app.inject({ method: 'GET', url: `${first.photo.url}?w=64` })).statusCode).toBe(200);

    // the container's own photo is not replaced by them; it is listed with them, in between here
    const own = (await t.api('POST', `/api/containers/${box.id}/photo`, { image_base64: await img(90) })).body.photo;
    says([{ name: 'Hammer' }, { name: 'Spanner' }]);
    const second = (await t.api('POST', `/api/containers/${box.id}/items-from-photo`, { image_base64: await img(30) })).body;
    expect((await t.api('GET', `/api/containers/${box.id}/photo`)).body.photo.id).toBe(own.id);
    let list = await kept(box.id);
    expect(list.map((x: any) => x.id)).toEqual([second.photo.id, own.id, first.photo.id]); // newest first
    expect(list.map((x: any) => x.is_main)).toEqual([false, true, false]);
    list = list.filter((x: any) => !x.is_main);
    expect(list[1].items.map((i: any) => i.name)).toEqual(['Hammer', 'Pliers']);
    expect(list[1].added).toBe(2);
    expect(list[0].items.map((i: any) => i.name)).toEqual(['Spanner']); // the hammer was already there
    expect(list[0].added).toBe(1);

    // an item deleted since is not listed but still counted; a moved one says where it is now
    const [hammer, pliers] = first.detected.map((d: any) => d.item);
    await t.api('DELETE', `/api/items/${hammer.id}`);
    await t.api('POST', '/api/move', { items: [pliers.id], to: room.id });
    list = (await kept(box.id)).filter((x: any) => !x.is_main);
    expect(list[1].items).toEqual([{ id: pliers.id, name: 'Pliers', quantity: 2, container_id: room.id, container_name: 'Photo room' }]);
    expect(list[1].added).toBe(2);

    // deleting a photo leaves the items it produced
    expect((await t.api('DELETE', `/api/photos/${second.photo.id}`)).status).toBe(200);
    expect((await kept(box.id)).map((x: any) => x.id)).toEqual([own.id, first.photo.id]);
    expect((await t.api('GET', `/api/items/${second.detected[1].item.id}`)).status).toBe(200);

    // when the container is deleted its contents move up, and the photos they were read from go with them
    await t.api('DELETE', `/api/containers/${box.id}`);
    expect((await t.app.inject({ method: 'GET', url: own.url })).statusCode).toBe(404);
    expect((await kept(room.id)).map((x: any) => x.id)).toEqual([first.photo.id]);
    // with nowhere to go, they are deleted
    await t.api('POST', '/api/delete', { containers: [room.id] });
    expect((await t.app.inject({ method: 'GET', url: first.photo.url })).statusCode).toBe(404);
  });

  it('keeps the photo when the reading fails, so it can be read again', async () => {
    const box = (await t.api('POST', '/api/containers', { name: 'Unlucky box', kind: 'box' })).body;
    // no key at all: the photo is stored before anyone asks the model
    const noKey = await t.api('POST', `/api/containers/${box.id}/items-from-photo`, { image_base64: b64 });
    expect(noKey.status).toBe(409);
    let list = await kept(box.id);
    expect(list).toHaveLength(1);
    expect(noKey.body.details).toMatchObject({ photo_id: list[0].id });
    expect(list[0]).toMatchObject({ added: 0, items: [], container_name: 'Unlucky box', last_read: { n: 1 } });
    expect(list[0].last_read.error).toContain('No API key');
    expect(list[0].bytes).toBeGreaterThan(100);
    expect(list[0].container_code).toBe((await t.api('GET', `/api/containers/${box.id}`)).body.short_code);

    // the provider falls over: kept as well
    setSetting(t.ctx, 'anthropic_api_key', 'sk-test');
    _setProviderImpl('anthropic', async () => { throw new Error('Anthropic API error 529: overloaded'); });
    const down = await t.api('POST', `/api/containers/${box.id}/items-from-photo`, { image_base64: await img(120) });
    expect(down.status).toBe(500);
    expect(down.body).toMatchObject({ error: 'Anthropic API error 529: overloaded', code: 'read_failed' });
    list = await kept(box.id);
    expect(list).toHaveLength(2);
    expect(down.body.details.photo_id).toBe(list[0].id);

    // reading the first one again now works; nothing is stored a second time
    says([{ name: 'Torch' }, { name: 'Batteries AA', quantity: 8 }]);
    const again = await t.api('POST', `/api/photos/${list[1].id}/read`, {});
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ created: 2, photo: { id: list[1].id } });
    expect(again.body.detected.map((d: any) => d.item.extra.detected.photo_id)).toEqual([list[1].id, list[1].id]);
    list = await kept(box.id);
    expect(list).toHaveLength(2);
    expect(list[1]).toMatchObject({ added: 2, last_read: { n: 2, found: 2, added: 2, provider: 'anthropic' } });
    expect(list[1].last_read.error).toBeUndefined();
    expect(list[1].items.map((i: any) => i.name)).toEqual(['Torch', 'Batteries AA']);

    // a failed second reading changes nothing but the note on the photo
    _setProviderImpl('anthropic', async () => { throw new Error('timeout'); });
    expect((await t.api('POST', `/api/photos/${list[1].id}/read`, { replace: true })).status).toBe(500);
    list = await kept(box.id);
    expect(list[1].items.map((i: any) => i.name)).toEqual(['Torch', 'Batteries AA']);
    expect(list[1].last_read).toMatchObject({ n: 3, error: 'timeout' });

    // one reading of a photo at a time; something added by hand while the model was busy is not created twice
    let answer: (text: string) => void = () => {};
    _setProviderImpl('anthropic', (req) => new Promise((resolve) => { answer = (text) => resolve({ text, model: req.model, inputTokens: 1, outputTokens: 1, stopReason: 'end_turn' }); }));
    const slow = t.api('POST', `/api/photos/${list[1].id}/read`, {});
    await new Promise((r) => setTimeout(r, 30));
    expect((await t.api('POST', `/api/photos/${list[1].id}/read`, {})).status).toBe(409);
    await t.api('POST', '/api/items', { name: 'Fuses 5 A', container_id: box.id });
    answer(JSON.stringify({ items: [{ name: 'Fuses 5 A' }, { name: 'Multimeter' }] }));
    expect((await slow).body.detected.map((d: any) => [d.name, d.skipped ?? null])).toEqual([['Fuses 5 A', 'already in this container'], ['Multimeter', null]]);
    says([]);
    expect((await t.api('POST', `/api/photos/${list[1].id}/read`, {})).status).toBe(200); // free again

    // the container's own photo can be read as well (its first reading); an item's photo cannot
    const own = (await t.api('POST', `/api/containers/${box.id}/photo`, { image_base64: b64 })).body.photo;
    says([{ name: 'Tape measure' }]);
    expect((await t.api('POST', `/api/photos/${own.id}/read`, {})).body).toMatchObject({ created: 1 });
    expect((await kept(box.id)).find((x: any) => x.id === own.id)).toMatchObject({ is_main: true, last_read: { n: 1, added: 1 }, items: [{ name: 'Tape measure' }] });
    const thing = (await t.api('POST', '/api/items', { name: 'Photographed thing' })).body;
    const itemPhoto = (await t.api('POST', `/api/items/${thing.id}/photos`, { image_base64: b64 })).body[0];
    expect((await t.api('POST', `/api/photos/${itemPhoto.id}/read`, {})).status).toBe(404);
    expect((await t.api('POST', '/api/photos/nope/read', {})).status).toBe(404);
  });

  it('reads a kept photo again: adds what is missing, or reads it afresh', async () => {
    setSetting(t.ctx, 'anthropic_api_key', 'sk-test');
    const shelf = (await t.api('POST', '/api/containers', { name: 'Shelf', kind: 'shelf' })).body;
    const box = (await t.api('POST', '/api/containers', { name: 'Reread box', kind: 'box', parent_id: shelf.id })).body;
    const byHand = (await t.api('POST', '/api/items', { name: 'Tape measure', container_id: box.id })).body;
    says([{ name: 'Hamer' }, { name: 'Pliers', quantity: 2 }, { name: 'Glue stick' }, { name: 'Spirit level' }]);
    const first = (await t.api('POST', `/api/containers/${box.id}/items-from-photo`, { image_base64: b64 })).body;
    const id = first.photo.id;
    const [hamer, pliers, glue, level] = first.detected.map((d: any) => d.item);
    await t.api('PATCH', `/api/items/${pliers.id}`, { quantity: 5 }); // corrected by hand since
    await t.api('POST', '/api/move', { items: [level.id], to: shelf.id }); // sorted somewhere else since
    await t.api('DELETE', `/api/items/${glue.id}`);

    // add what is missing: the model is told everything that is recorded, and what was moved away
    let seen: CompletionRequest | null = null;
    _setProviderImpl('anthropic', async (req) => { seen = req; return { text: JSON.stringify({ items: [{ name: 'Glue stick' }, { name: 'pliers' }, { name: 'Spirit level' }] }), model: req.model, inputTokens: 1, outputTokens: 1, stopReason: 'end_turn' }; });
    const more = (await t.api('POST', `/api/photos/${id}/read`, {})).body;
    for (const n of ['Hamer', 'Pliers', 'Tape measure', 'Spirit level']) expect(seen!.text).toContain(`- ${n}`);
    expect(more.created).toBe(1);
    expect(more.removed).toBeUndefined();
    expect(more.detected.map((d: any) => [d.name, d.skipped ?? null])).toEqual([['Glue stick', null], ['pliers', 'already in this container'], ['Spirit level', 'already added, now in Shelf']]);
    let ph = (await kept(box.id))[0];
    expect(ph.items.map((i: any) => i.name)).toEqual(['Hamer', 'Pliers', 'Spirit level', 'Glue stick']);
    expect(ph.added).toBe(5); // four at first, one of them deleted since, one more now
    expect(ph.last_read).toMatchObject({ n: 2, found: 3, added: 1 });

    // a dry run of reading afresh changes nothing and says what would go
    says([{ name: 'Hammer' }, { name: 'Pliers' }]);
    const dry = (await t.api('POST', `/api/photos/${id}/read`, { replace: true, dry_run: true })).body;
    expect(dry).toMatchObject({ created: 0, removed: 2 });
    expect((await kept(box.id))[0].items).toHaveLength(4);

    // read afresh: the model is not told what this photo gave before, only the rest
    _setProviderImpl('anthropic', async (req) => { seen = req; return { text: JSON.stringify({ items: [{ name: 'Hammer' }, { name: 'Pliers', quantity: 2 }, { name: 'Tape measure' }, { name: 'Spirit level' }] }), model: req.model, inputTokens: 1, outputTokens: 1, stopReason: 'end_turn' }; });
    const fresh = (await t.api('POST', `/api/photos/${id}/read`, { replace: true })).body;
    expect(seen!.text).not.toContain('- Hamer');
    expect(seen!.text).not.toContain('- Pliers');
    expect(seen!.text).toContain('- Tape measure');
    expect(seen!.text).toContain('- Spirit level');
    expect(fresh).toMatchObject({ created: 1, removed: 2 }); // Hammer comes, Hamer and Glue stick go
    ph = (await kept(box.id))[0];
    expect(ph.items.map((i: any) => i.name)).toEqual(['Pliers', 'Spirit level', 'Hammer']);
    expect(ph.added).toBe(3);
    expect(ph.last_read).toMatchObject({ n: 3, found: 4, added: 1, removed: 2 });
    // the one whose name came back is the same item as before, with the correction made by hand
    expect((await t.api('GET', `/api/items/${pliers.id}`)).body.quantity).toBe(5);
    expect((await t.api('GET', `/api/items/${hamer.id}`)).status).toBe(404);
    // what was added by hand or moved away is never touched
    expect((await t.api('GET', `/api/items/${byHand.id}`)).status).toBe(200);
    expect((await t.api('GET', `/api/items/${level.id}`)).body.container_id).toBe(shelf.id);
    expect((await t.api('GET', `/api/containers/${box.id}/contents`)).body.items.map((i: any) => i.name).sort()).toEqual(['Hammer', 'Pliers', 'Tape measure']);
    // an answer with nothing in it takes nothing away
    _setProviderImpl('anthropic', async (req) => ({ text: 'Sorry, I cannot see the image.', model: req.model, inputTokens: 1, outputTokens: 1, stopReason: 'end_turn' }));
    expect((await t.api('POST', `/api/photos/${id}/read`, { replace: true })).body).toMatchObject({ created: 0, removed: 0, detected: [] });
    expect((await kept(box.id))[0].items.map((i: any) => i.name)).toEqual(['Pliers', 'Spirit level', 'Hammer']);
  });

  it('reads several photos of one container at the same moment without creating a thing twice', async () => {
    setSetting(t.ctx, 'anthropic_api_key', 'sk-test');
    const box = (await t.api('POST', '/api/containers', { name: 'Big box', kind: 'box' })).body;
    // every reading is held until all four have started, so none was told what the others found
    let started = 0;
    let go!: () => void;
    const all4 = new Promise<void>((r) => { go = r; });
    const answers = [
      [{ name: 'Shelly Dimmer Gen4' }, { name: 'Wago 221 connectors', quantity: 20 }],
      [{ name: 'Shelly dimmer Gen 4' }, { name: 'Cable ties 1.5 mm' }],
      [{ name: 'WAGO 221 Connectors' }, { name: 'Cable ties 15 mm' }],
      [{ name: 'Fuse holder' }],
    ];
    _setProviderImpl('anthropic', async (req) => {
      const mine = answers[started++]!;
      if (started === 4) go();
      await all4;
      return { text: JSON.stringify({ items: mine }), model: req.model, inputTokens: 1, outputTokens: 1, stopReason: 'end_turn' };
    });
    const res = await Promise.all([1, 2, 3, 4].map(async (n) => (await t.api('POST', `/api/containers/${box.id}/items-from-photo`, { image_base64: await img(100 + n) })).body));
    expect(res.reduce((a, r) => a + r.created, 0)).toBe(5);
    const names = (await t.api('GET', `/api/containers/${box.id}/contents`)).body.items.map((i: any) => i.name).sort();
    expect(names).toEqual(['Cable ties 1.5 mm', 'Cable ties 15 mm', 'Fuse holder', 'Shelly Dimmer Gen4', 'Wago 221 connectors']);
    const list = await kept(box.id);
    expect(list).toHaveLength(4); // every photo is kept
    expect(list.reduce((a: number, p: any) => a + p.items.length, 0)).toBe(5);
    expect(res.flatMap((r) => r.detected).filter((d: any) => d.skipped === 'already in this container')).toHaveLength(2);
  });

  it('lists every kept photo, or one container\'s, and deletes several at once', async () => {
    setSetting(t.ctx, 'anthropic_api_key', 'sk-test');
    const a = (await t.api('POST', '/api/containers', { name: 'Gallery A', kind: 'box' })).body;
    const b = (await t.api('POST', '/api/containers', { name: 'Gallery B', kind: 'box' })).body;
    says([{ name: 'Clamp' }]);
    const a1 = (await t.api('POST', `/api/containers/${a.id}/items-from-photo`, { image_base64: b64 })).body;
    says([{ name: 'Chisel' }]);
    const b1 = (await t.api('POST', `/api/containers/${b.id}/items-from-photo`, { image_base64: b64 })).body;
    says([{ name: 'Mallet' }]);
    const a2 = (await t.api('POST', `/api/containers/${a.id}/items-from-photo`, { image_base64: b64 })).body;
    const mine = new Set([a1.photo.id, b1.photo.id, a2.photo.id]);
    const all = (await t.api('GET', '/api/contents-photos')).body.photos;
    expect(all.filter((x: any) => mine.has(x.id)).map((x: any) => [x.id, x.container_name])).toEqual([[a2.photo.id, 'Gallery A'], [b1.photo.id, 'Gallery B'], [a1.photo.id, 'Gallery A']]);
    expect((await t.api('GET', `/api/contents-photos?container=${a.id}`)).body.photos.map((x: any) => x.id)).toEqual([a2.photo.id, a1.photo.id]);
    expect((await t.api('GET', '/api/contents-photos?container=nope')).status).toBe(404);

    // an item's photo is not one of these, and is not deleted through this route
    const thing = (await t.api('POST', '/api/items', { name: 'Thing with a photo' })).body;
    const own = (await t.api('POST', `/api/items/${thing.id}/photos`, { image_base64: b64 })).body[0];
    const del = (await t.api('POST', '/api/contents-photos/delete', { ids: [a1.photo.id, b1.photo.id, own.id, 'nope'] })).body;
    expect(del).toEqual({ deleted: [a1.photo.id, b1.photo.id], missing: 2 });
    expect((await t.app.inject({ method: 'GET', url: own.url })).statusCode).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: a1.photo.url })).statusCode).toBe(404);
    expect((await kept(a.id)).map((x: any) => x.id)).toEqual([a2.photo.id]);
    expect((await t.api('GET', `/api/items/${a1.detected[0].item.id}`)).status).toBe(200); // the items stay
    expect((await t.api('POST', '/api/contents-photos/delete', { ids: [] })).status).toBe(400);
  });
});
