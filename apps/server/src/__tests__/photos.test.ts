import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { testApp } from './helpers.js';
import { _setProviderImpl } from '../ai/index.js';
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
      { name: 'Resistor 10 kΩ', category_path_guess: 'Electronics / Resistors & pots', params_guess: { resistance: '10 kΩ' }, quantity: 20, confidence: 0.7 },
      { category_path_guess: 'Electronics / Resistors & pots', confidence: 0.2, notes: 'could not read value' },
      { name: 'cordless drill', quantity: 1 },
    ] }), model: req.model, inputTokens: 1000, outputTokens: 200, stopReason: 'end_turn' }; });
    const r = (await t.api('POST', `/api/containers/${box.id}/items-from-photo`, { image_base64: b64 })).body;
    expect(seen!.text).toContain('- Zip ties 200 mm');
    expect(seen!.text).toContain('Photo box');
    expect(r.created).toBe(3);
    expect(r.detected.map((d: any) => [d.name, !!d.item, d.skipped ?? null])).toEqual([
      ['Cordless drill', true, null], ['Zip ties 200 mm', false, 'already in this container'], ['Resistor 10 kΩ', true, null], ['Resistors & pots', true, null],
    ]);
    const res = r.detected[2].item;
    expect(res).toMatchObject({ name: 'Resistor 10 kΩ', quantity: 20, source: 'photo', container_id: box.id, category_path: 'Electronics / Resistors & pots' });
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
    expect(r.detected.map((d: any) => d.name)).toEqual(['Hue Zip Bag', 'M3 nuts Zip Bag', 'Label printer', 'POE Splitters Zip Bag', "Mesh zip bag (label partially obscured, ends '...cks')", 'GU10 spotlight housing (white, empty fitting)', 'Assorted USB cables', 'Unidentified bag of screws']);
    expect(r.detected[1].item.quantity).toBe(2);
    // the model is told the same rules
    expect(seen!.system).toContain('followed by "Zip Bag"');
    expect(seen!.system).toContain('empty bags');
    expect(seen!.system).toContain('a single cable tie');
    expect(seen!.system).toContain('a few loose wires');
    expect(seen!.system).toContain('A mains plug with no cable attached is stock');
    expect(seen!.system).toContain('the plug on the end of a cable');
  });
});
