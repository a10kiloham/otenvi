/**
 * "Items from photo": the AI lists every distinct thing visible in a photo of a container, and one
 * item is created for each. The same code reads a photo the first time (just uploaded) and again
 * later (a kept photo, from the gallery).
 *
 * Reading again has two forms:
 *  - add what is missing (the default): everything already recorded stays, the model is told those
 *    names and only things not yet on the list are created;
 *  - read afresh (`replace`): the model is not told what this photo produced before, and afterwards
 *    the list is made to match what it sees now. An earlier item whose name comes back is kept as it
 *    is (its quantity, notes and photos with it); one the model no longer lists is deleted. Only
 *    items that came from this photo and are still in this container can be deleted that way: one
 *    that was moved somewhere else, or added by hand, is never touched.
 *
 * Nothing is deleted or created until the model has answered, so a failed reading changes nothing
 * (it is recorded on the photo, which stays). What is already there is looked up again once the
 * model has answered, a minute later: something added in the meantime is not created twice. That
 * is also what keeps several photos of one container, read at the same moment (the app sends up to
 * four side by side), from creating the same thing twice. One photo is read by one request at a time.
 */
import type { Container, DetectedItem, ItemsFromPhotoResponse, Photo } from '@inventory/shared';
import type { Ctx } from '../context.js';
import { all } from '../db/index.js';
import { detectItems } from '../ai/index.js';
import { conflict } from '../lib/errors.js';
import { createItem, deleteItem, hydrateItem } from './items.js';
import { contentsItems, notePhotoRead, setPhotoAdded } from './photos.js';

export interface PhotoReadOptions {
  provider?: string | null;
  hint?: string | null;
  /** report what would happen; nothing is created, deleted or recorded */
  dry?: boolean;
  /** read afresh: see above */
  replace?: boolean;
}

/**
 * What makes two names the same thing: letters and digits only, whatever the case, spacing or
 * punctuation ("Shelly Dimmer Gen4" and "Shelly dimmer Gen 4"). A separator between two digits
 * counts, so "1.5 mm" is not "15 mm". Photos read at the same moment are not told what the others
 * found, so the same thing can come back spelled slightly differently.
 */
export const nameKey = (name: string) => name.toLowerCase().replace(/(\d)[^\p{L}\p{N}]+(?=\d)/gu, '$1·').replace(/[^\p{L}\p{N}·]+/gu, '');
const key = nameKey;

/** Photos a request is reading right now. */
const beingRead = new Set<string>();

/**
 * Read `image` as the contents of `container` and create the items. `photo` is the kept photo the
 * image is (null on a dry run of a new upload): created items remember it, and the reading is
 * recorded on it.
 */
export async function itemsFromPhoto(ctx: Ctx, container: Pick<Container, 'id' | 'name'>, image: Buffer, photo: Photo | null, opts: PhotoReadOptions = {}): Promise<ItemsFromPhotoResponse> {
  if (!photo) return read(ctx, container, image, null, opts);
  if (beingRead.has(photo.id)) throw conflict('This photo is being read already');
  beingRead.add(photo.id);
  try { return await read(ctx, container, image, photo, opts); } finally { beingRead.delete(photo.id); }
}

/** What is recorded now: this container's items, and what the photo produced earlier that still exists (here or elsewhere). */
function recorded(ctx: Ctx, containerId: string, photo: Photo | null, replace: boolean) {
  const before = photo ? contentsItems(ctx, photo.id) : [];
  const mayGo = replace ? before.filter((i) => i.container_id === containerId) : []; // reading afresh may take these away
  const here = all<{ id: string; name: string }>(ctx.db, "SELECT id, name FROM items WHERE container_id = ? AND status != 'archived' ORDER BY created_at", containerId);
  const elsewhere = before.filter((i) => i.container_id !== containerId); // moved since: still one of this photo's things
  return { mayGo, here, elsewhere };
}

async function read(ctx: Ctx, container: Pick<Container, 'id' | 'name'>, image: Buffer, photo: Photo | null, opts: PhotoReadOptions): Promise<ItemsFromPhotoResponse> {
  const { db } = ctx;
  // names the model is told not to list again; reading afresh, what this photo gave before is not among them
  const first = recorded(ctx, container.id, photo, !!opts.replace);
  const notTold = new Set(first.mayGo.map((i) => i.id));
  const told = [...new Set([...first.here.filter((i) => !notTold.has(i.id)), ...first.elsewhere].map((i) => i.name))];

  let r: Awaited<ReturnType<typeof detectItems>>;
  try {
    r = await detectItems(ctx, image, { provider: opts.provider || null, hint: opts.hint || null, containerName: container.name, existing: told });
  } catch (e) {
    if (photo && !opts.dry) notePhotoRead(ctx, photo.id, { error: (e as Error).message || 'the reading failed' });
    throw e;
  }

  const detected: DetectedItem[] = [];
  let created = 0;
  let removed = 0;
  const apply = db.transaction(() => {
    const now = recorded(ctx, container.id, photo, !!opts.replace);
    const have = new Map<string, string>(); // name → why a thing of that name is not created again
    for (const i of now.elsewhere) have.set(key(i.name), `already added, now in ${i.container_name ?? 'another place'}`);
    for (const i of now.here) have.set(key(i.name), 'already in this container');
    const seen = new Set(r.candidates.map((d) => key(d.name)));
    // an answer that lists nothing (an unreadable reply, as likely as an empty photo) takes nothing away
    const gone = r.candidates.length ? now.mayGo.filter((i) => !seen.has(key(i.name))) : [];
    removed = gone.length;
    for (const d of r.candidates) {
      const base = { name: d.name, category_path: d.category?.path ?? null, quantity: d.quantity, confidence: d.confidence, notes: d.notes };
      const why = have.get(key(d.name));
      if (why) { detected.push({ ...base, item: null, skipped: why }); continue; }
      if (opts.dry) { detected.push({ ...base, item: null, skipped: 'dry run' }); continue; }
      have.set(key(d.name), 'already in this container');
      const it = createItem(db, {
        name: d.name, name_auto: false, category_id: d.category?.id ?? null, params: d.params, manufacturer: d.manufacturer, mpn: d.mpn,
        quantity: d.quantity, container_id: container.id, source: 'photo', notes: d.notes || null,
        extra: { detected: { confidence: d.confidence, provider: r.provider, model: r.model, ...(photo ? { photo_id: photo.id } : {}) } },
      });
      created++;
      detected.push({ ...base, item: hydrateItem(db, it, { suppliers: false }) });
    }
    if (opts.dry) return;
    for (const i of gone) deleteItem(db, i.id);
    if (photo) {
      // read afresh: the count starts again from what the photo stands for now; otherwise it only grows
      const left = contentsItems(ctx, photo.id).length;
      const earlier = all<{ added: number }>(db, 'SELECT added FROM photos WHERE id = ?', photo.id)[0]?.added ?? 0;
      setPhotoAdded(ctx, photo.id, opts.replace ? left : Math.max(earlier + created, left));
      notePhotoRead(ctx, photo.id, { provider: r.provider, model: r.model, found: r.candidates.length, added: created, ...(opts.replace ? { removed } : {}) });
    }
  });
  apply();
  return { detected, created, ...(opts.replace ? { removed } : {}), photo, provider: r.provider, model: r.model, usage: r.usage };
}
