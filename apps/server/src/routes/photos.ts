/**
 * Photos: several per item, one per container; AI helpers that work from them (a name suggestion from
 * all of an item's photos, and creating items from everything visible in a photo of a container).
 * A photo that items were created from is kept with the container, with the items it produced, and
 * can be read again later.
 */
import fs from 'node:fs';
import { z } from 'zod';
import type { ItemsFromPhotoResponse, NameSuggestion } from '@inventory/shared';
import type { Plugin } from './_util.js';
import { p, q, readImageUpload } from './_util.js';
import { HttpError, badRequest, conflict, notFound } from '../lib/errors.js';
import { getContainer } from '../services/containers.js';
import { getItem, hydrateItem } from '../services/items.js';
import { addPhoto, containerPhoto, deleteContentsPhotos, deletePhoto, getPhotoRow, listContentsPhotos, listPhotos, photoBuffer, photoBuffers, photoFile, retireContainerPhoto, setMainPhoto } from '../services/photos.js';
import { itemsFromPhoto } from '../services/photoRead.js';
import { suggestNameFromPhotos } from '../ai/index.js';
import { contentsSnapshot, generateLabelSummary, storedSummary } from '../services/labelSummary.js';

export const photoRoutes: Plugin = async (app, { ctx }) => {
  const { db } = ctx;
  const item = (id: string) => { const it = getItem(db, id); if (!it) throw notFound('Item not found'); return it; };
  const container = (id: string) => { const c = getContainer(db, id); if (!c) throw notFound('Container not found'); return c; };

  app.get('/api/photos/:id', async (req, reply) => {
    const w = q(req).w ? parseInt(q(req).w!, 10) : undefined;
    const file = await photoFile(ctx, p(req, 'id'), Number.isFinite(w) ? w : undefined);
    if (!file) throw notFound('No photo');
    reply.type('image/jpeg').header('cache-control', 'public, max-age=31536000, immutable');
    return reply.send(fs.createReadStream(file));
  });
  app.delete('/api/photos/:id', async (req) => { if (!deletePhoto(ctx, p(req, 'id'))) throw notFound('No photo'); return { ok: true }; });

  /* ----- items: any number of photos ----- */
  app.get('/api/items/:id/photos', async (req) => listPhotos(ctx, 'item', item(p(req, 'id')).id));
  app.post('/api/items/:id/photos', async (req, reply) => {
    const it = item(p(req, 'id'));
    const { buf } = await readImageUpload(req);
    if (!buf) throw badRequest('no image provided (multipart file or JSON image_base64)');
    await addPhoto(ctx, 'item', it.id, buf);
    reply.status(201);
    return listPhotos(ctx, 'item', it.id);
  });
  app.post('/api/items/:id/photos/:pid/main', async (req) => {
    const it = item(p(req, 'id'));
    const row = getPhotoRow(ctx, p(req, 'pid'));
    if (!row || row.owner_id !== it.id || !setMainPhoto(ctx, row.id)) throw notFound('No photo');
    return listPhotos(ctx, 'item', it.id);
  });
  // AI: what should this item be called, judging by all of its stored photos? Nothing is changed.
  app.post('/api/items/:id/suggest-name', async (req): Promise<NameSuggestion> => {
    const it = hydrateItem(db, item(p(req, 'id')), { suppliers: false });
    const images = await photoBuffers(ctx, 'item', it.id, 6);
    const provider = (req.body as any)?.provider ?? q(req).provider ?? null;
    const r = await suggestNameFromPhotos(ctx, it, images, { provider });
    const same = !!r.suggested_name && r.suggested_name.trim().toLowerCase() === it.name.trim().toLowerCase();
    return { ...r, suggested_name: same ? null : r.suggested_name, reason: same ? `The photos support the current name. ${r.reason}`.trim() : r.reason, current_name: it.name, photos_used: images.length };
  });

  /* ----- containers (building / room / box, every level): one optional photo of its own, shown on its page.
     A new one replaces it there; the earlier one stays among the container's kept photos, and so does one taken off the page. ----- */
  app.get('/api/containers/:id/photo', async (req) => ({ photo: containerPhoto(ctx, container(p(req, 'id')).id) }));
  app.post('/api/containers/:id/photo', async (req, reply) => {
    const c = container(p(req, 'id'));
    const { buf } = await readImageUpload(req);
    if (!buf) throw badRequest('no image provided (multipart file or JSON image_base64)');
    reply.status(201);
    return { photo: await addPhoto(ctx, 'container', c.id, buf) };
  });
  app.delete('/api/containers/:id/photo', async (req) => ({ ok: true, kept: retireContainerPhoto(ctx, container(p(req, 'id')).id) }));

  // The AI-written contents text for the container's label (both lengths) and whether it matches the current contents.
  app.get('/api/containers/:id/label-summary', async (req) => {
    const c = container(p(req, 'id'));
    const s = storedSummary(ctx, c.id);
    return { summary: s, fresh: !!s && s.hash === contentsSnapshot(ctx, c).hash };
  });
  // Rewrite it now instead of waiting for the background sweep.
  app.post('/api/containers/:id/label-summary', async (req) => {
    const c = container(p(req, 'id'));
    const s = await generateLabelSummary(ctx, c.id);
    return { summary: s, fresh: !!s };
  });

  // The photos items were read from, newest first, each with what it produced: every one that is kept,
  // or one container's (`?container=`; the second route is the same thing under the container).
  app.get('/api/contents-photos', async (req) => ({ photos: listContentsPhotos(ctx, q(req).container ? container(q(req).container!).id : null) }));
  app.get('/api/containers/:id/contents-photos', async (req) => ({ photos: listContentsPhotos(ctx, container(p(req, 'id')).id) }));
  // A photo of the container added only to be kept: stored with it, not read. It can be read later like any other.
  app.post('/api/containers/:id/contents-photos', async (req, reply) => {
    const c = container(p(req, 'id'));
    const { buf } = await readImageUpload(req);
    if (!buf) throw badRequest('no image provided (multipart file or JSON image_base64)');
    const photo = await addPhoto(ctx, 'contents', c.id, buf, { keptOnly: true });
    reply.status(201);
    return { photo: listContentsPhotos(ctx, c.id).find((x) => x.id === photo.id) ?? photo };
  });
  // Several of them deleted in one step (ticked in the gallery). The items they produced stay.
  app.post('/api/contents-photos/delete', async (req) => {
    const body = z.object({ ids: z.array(z.string()).min(1).max(500) }).parse(req.body ?? {});
    return deleteContentsPhotos(ctx, body.ids);
  });

  // AI: create an item for every distinct thing visible in a photo of the container. Repeat with more
  // photos: names already recorded in the container are passed to the model and never created twice.
  // The photo is kept with the container (not on a dry run) before it is read, so it is there to be
  // read again when the reading fails; each item remembers which photo it came from.
  app.post('/api/containers/:id/items-from-photo', async (req): Promise<ItemsFromPhotoResponse> => {
    const c = container(p(req, 'id'));
    const { buf, fields } = await readImageUpload(req);
    if (!buf) throw badRequest('no image provided (multipart file or JSON image_base64)');
    const dry = fields.dry_run === '1' || fields.dry_run === 'true' || q(req).dry_run === '1';
    const photo = dry ? null : await addPhoto(ctx, 'contents', c.id, buf);
    try {
      return await itemsFromPhoto(ctx, c, buf, photo, { provider: fields.provider || null, hint: fields.hint || null, dry });
    } catch (e) {
      // tell the app that the photo is kept all the same
      if (photo && e instanceof HttpError) throw new HttpError(e.status, e.message, e.code, { ...(e.details && typeof e.details === 'object' ? e.details : {}), photo_id: photo.id });
      if (!photo) throw e;
      req.log.error({ err: e, photo: photo.id }, 'items from photo: the reading failed, the photo is kept');
      throw new HttpError(500, (e as Error).message || 'The photo could not be read', 'read_failed', { photo_id: photo.id });
    }
  });

  // AI: read a kept photo again. `replace`: read afresh, so that the list matches what the model sees
  // now (see services/photoRead.ts); otherwise only things not yet recorded are added.
  app.post('/api/photos/:id/read', async (req): Promise<ItemsFromPhotoResponse> => {
    const row = getPhotoRow(ctx, p(req, 'id'));
    if (!row || row.owner_kind === 'item') throw notFound('No photo');
    const body = z.object({ provider: z.string().nullable().optional(), hint: z.string().nullable().optional(), replace: z.boolean().optional(), dry_run: z.boolean().optional() }).parse(req.body ?? {});
    const c = getContainer(db, row.owner_id);
    if (!c) throw conflict('The container this photo was kept with no longer exists');
    const buf = photoBuffer(ctx, row.id);
    if (!buf) throw notFound('The photo file is missing');
    const photo = listContentsPhotos(ctx, c.id).find((x) => x.id === row.id) ?? null;
    return itemsFromPhoto(ctx, c, buf, photo, { provider: body.provider ?? null, hint: body.hint ?? null, replace: !!body.replace, dry: !!body.dry_run });
  });
};
