/**
 * Photos: several per item, one per container; AI helpers that work from them (a name suggestion from
 * all of an item's photos, and creating items from everything visible in a photo of a container).
 * A photo that items were created from is kept with the container, with the items it produced.
 */
import fs from 'node:fs';
import type { DetectedItem, ItemsFromPhotoResponse, NameSuggestion } from '@inventory/shared';
import type { Plugin } from './_util.js';
import { p, q, readImageUpload } from './_util.js';
import { badRequest, notFound } from '../lib/errors.js';
import { all } from '../db/index.js';
import { getContainer } from '../services/containers.js';
import { createItem, getItem, hydrateItem } from '../services/items.js';
import { addPhoto, containerPhoto, deletePhoto, getPhotoRow, listContentsPhotos, listPhotos, photoBuffers, photoFile, setMainPhoto, setPhotoAdded } from '../services/photos.js';
import { detectItems, suggestNameFromPhotos } from '../ai/index.js';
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

  /* ----- containers (building / room / box, every level): one optional photo ----- */
  app.get('/api/containers/:id/photo', async (req) => ({ photo: containerPhoto(ctx, container(p(req, 'id')).id) }));
  app.post('/api/containers/:id/photo', async (req, reply) => {
    const c = container(p(req, 'id'));
    const { buf } = await readImageUpload(req);
    if (!buf) throw badRequest('no image provided (multipart file or JSON image_base64)');
    reply.status(201);
    return { photo: await addPhoto(ctx, 'container', c.id, buf) };
  });
  app.delete('/api/containers/:id/photo', async (req) => { const ph = containerPhoto(ctx, container(p(req, 'id')).id); if (ph) deletePhoto(ctx, ph.id); return { ok: true }; });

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

  // The photos this container's items were read from, newest first, each with what it produced.
  app.get('/api/containers/:id/contents-photos', async (req) => ({ photos: listContentsPhotos(ctx, container(p(req, 'id')).id) }));

  // AI: create an item for every distinct thing visible in a photo of the container. Repeat with more
  // photos: names already recorded in the container are passed to the model and never created twice.
  // The photo is kept with the container (not on a dry run), and each item remembers which photo it came from.
  app.post('/api/containers/:id/items-from-photo', async (req): Promise<ItemsFromPhotoResponse> => {
    const c = container(p(req, 'id'));
    const { buf, fields } = await readImageUpload(req);
    if (!buf) throw badRequest('no image provided (multipart file or JSON image_base64)');
    const dry = fields.dry_run === '1' || fields.dry_run === 'true' || q(req).dry_run === '1';
    const existing = all<{ name: string }>(db, "SELECT name FROM items WHERE container_id = ? AND status != 'archived' ORDER BY created_at", c.id).map((r) => r.name);
    const r = await detectItems(ctx, buf, { provider: fields.provider || null, hint: fields.hint || null, containerName: c.name, existing });
    const have = new Set(existing.map((n) => n.trim().toLowerCase()));
    const photo = dry ? null : await addPhoto(ctx, 'contents', c.id, buf);
    const detected: DetectedItem[] = [];
    let created = 0;
    for (const d of r.candidates) {
      const base = { name: d.name, category_path: d.category?.path ?? null, quantity: d.quantity, confidence: d.confidence, notes: d.notes };
      if (have.has(d.name.trim().toLowerCase())) { detected.push({ ...base, item: null, skipped: 'already in this container' }); continue; }
      if (dry) { detected.push({ ...base, item: null, skipped: 'dry run' }); continue; }
      have.add(d.name.trim().toLowerCase());
      const it = createItem(db, {
        name: d.name, name_auto: false, category_id: d.category?.id ?? null, params: d.params, manufacturer: d.manufacturer, mpn: d.mpn,
        quantity: d.quantity, container_id: c.id, source: 'photo', notes: d.notes || null,
        extra: { detected: { confidence: d.confidence, provider: r.provider, model: r.model, ...(photo ? { photo_id: photo.id } : {}) } },
      });
      created++;
      detected.push({ ...base, item: hydrateItem(db, it, { suppliers: false }) });
    }
    if (photo) setPhotoAdded(ctx, photo.id, created);
    return { detected, created, photo, provider: r.provider, model: r.model, usage: r.usage };
  });
};
