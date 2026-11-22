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
  it('keeps one photo per container at any level', async () => {
    const room = (await t.api('POST', '/api/containers', { name: 'Photo room', kind: 'room' })).body;
    expect((await t.api('GET', `/api/containers/${room.id}`)).body.photo).toBeNull();
    const a = (await t.api('POST', `/api/containers/${room.id}/photo`, { image_base64: b64 })).body.photo;
    const b = (await t.api('POST', `/api/containers/${room.id}/photo`, { image_base64: await img(5) })).body.photo;
    expect(b.id).not.toBe(a.id);
    expect((await t.api('GET', `/api/containers/${room.id}`)).body.photo.id).toBe(b.id);
    expect((await t.app.inject({ method: 'GET', url: a.url })).statusCode).toBe(404); // replaced
    await t.api('DELETE', `/api/containers/${room.id}/photo`);
    expect((await t.api('GET', `/api/containers/${room.id}/photo`)).body.photo).toBeNull();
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

    // the container's own photo is a different thing: neither replaces the other
    const own = (await t.api('POST', `/api/containers/${box.id}/photo`, { image_base64: await img(90) })).body.photo;
    says([{ name: 'Hammer' }, { name: 'Spanner' }]);
    const second = (await t.api('POST', `/api/containers/${box.id}/items-from-photo`, { image_base64: await img(30) })).body;
    expect((await t.api('GET', `/api/containers/${box.id}/photo`)).body.photo.id).toBe(own.id);
    let list = await kept(box.id);
    expect(list.map((x: any) => x.id)).toEqual([second.photo.id, first.photo.id]); // newest first
    expect(list[1].items.map((i: any) => i.name)).toEqual(['Hammer', 'Pliers']);
    expect(list[1].added).toBe(2);
    expect(list[0].items.map((i: any) => i.name)).toEqual(['Spanner']); // the hammer was already there
    expect(list[0].added).toBe(1);

    // an item deleted since is not listed but still counted; a moved one says where it is now
    const [hammer, pliers] = first.detected.map((d: any) => d.item);
    await t.api('DELETE', `/api/items/${hammer.id}`);
    await t.api('POST', '/api/move', { items: [pliers.id], to: room.id });
    list = await kept(box.id);
    expect(list[1].items).toEqual([{ id: pliers.id, name: 'Pliers', quantity: 2, container_id: room.id, container_name: 'Photo room' }]);
    expect(list[1].added).toBe(2);

    // deleting a photo leaves the items it produced
    expect((await t.api('DELETE', `/api/photos/${second.photo.id}`)).status).toBe(200);
    expect((await kept(box.id)).map((x: any) => x.id)).toEqual([first.photo.id]);
    expect((await t.api('GET', `/api/items/${second.detected[1].item.id}`)).status).toBe(200);

    // when the container is deleted its contents move up, and the photos they were read from go with them
    await t.api('DELETE', `/api/containers/${box.id}`);
    expect((await t.app.inject({ method: 'GET', url: own.url })).statusCode).toBe(404);
    expect((await kept(room.id)).map((x: any) => x.id)).toEqual([first.photo.id]);
    // with nowhere to go, they are deleted
    await t.api('POST', '/api/delete', { containers: [room.id] });
    expect((await t.app.inject({ method: 'GET', url: first.photo.url })).statusCode).toBe(404);
  });
});
