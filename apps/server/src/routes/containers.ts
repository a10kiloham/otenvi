import { z } from 'zod';
import type { Plugin } from './_util.js';
import { p, q, zStrN } from './_util.js';
import { kindHasLabel, containerSummary, containerTree, createContainer, deleteContainer, deleteKind, getContainer, listContainers, listKinds, moveContainer, updateContainer, upsertKind, containerCrumbs, containerSubtreeIds } from '../services/containers.js';
import { listItems, reindexItemsInContainers } from '../services/items.js';
import { notFound } from '../lib/errors.js';
import { one } from '../db/index.js';
import { containerPhoto, releaseContainerPhotos } from '../services/photos.js';

const body = z.object({ name: z.string().optional(), kind: z.string().optional(), parent_id: zStrN, description: zStrN, content_hint: zStrN, label_size_id: zStrN, zone_code: zStrN, sort_order: z.coerce.number().optional(), tags: z.array(z.string()).optional(), extra: z.record(z.string(), z.unknown()).optional() }).loose();

export const containerRoutes: Plugin = async (app, { ctx }) => {
  const { db } = ctx;
  const reindex = (ids: Array<string | null>) => reindexItemsInContainers(db, ids);

  app.get('/api/containers', async (req) => {
    const qs = q(req);
    if (qs.parent_id !== undefined) return listContainers(db, { parent_id: qs.parent_id === 'null' || qs.parent_id === '' ? null : qs.parent_id });
    return listContainers(db);
  });
  app.get('/api/containers/tree', async () => containerTree(db));
  app.get('/api/containers/kinds', async () => listKinds(db));
  app.post('/api/containers/kinds', async (req) => upsertKind(db, z.object({ id: z.string().optional(), name: z.string(), default_label_size_id: zStrN, icon: zStrN, sort_order: z.coerce.number().optional(), has_label: z.coerce.boolean().optional() }).parse(req.body)));
  app.delete('/api/containers/kinds/:id', async (req) => { deleteKind(db, p(req, 'id')); return { ok: true }; });

  app.post('/api/containers', async (req, reply) => {
    const b = body.extend({ name: z.string().min(1) }).parse(req.body ?? {});
    reply.status(201);
    return createContainer(db, b as any, reindex);
  });
  app.get('/api/containers/:id', async (req) => {
    const c = getContainer(db, p(req, 'id'));
    if (!c) throw notFound('Container not found');
    return { ...c, crumbs: containerCrumbs(db, c.id), summary: containerSummary(db, c.id), photo: containerPhoto(ctx, c.id), has_label: kindHasLabel(db, c.kind) };
  });
  app.patch('/api/containers/:id', async (req) => updateContainer(db, p(req, 'id'), body.parse(req.body ?? {}) as any, reindex));
  app.delete('/api/containers/:id', async (req) => {
    const qs = q(req);
    const id = p(req, 'id');
    const moveTo = qs.move_to === undefined ? undefined : (qs.move_to === 'null' ? null : qs.move_to);
    const was = getContainer(db, id);
    deleteContainer(db, id, { moveContentsTo: moveTo, force: qs.force === '1' }, reindex);
    // the photos its contents were read from follow the contents
    releaseContainerPhotos(ctx, id, moveTo === undefined ? was?.parent_id ?? null : moveTo);
    return { ok: true };
  });
  app.post('/api/containers/:id/move', async (req) => {
    const b = z.object({ parent_id: z.string().nullable() }).parse(req.body ?? {});
    const c = moveContainer(db, p(req, 'id'), b.parent_id, reindex);
    const ev = one<any>(db, "SELECT id FROM events WHERE kind = 'container.moved' AND target_id = ? ORDER BY at DESC LIMIT 1", c.id);
    return { ...c, event_id: ev?.id ?? null };
  });
  app.get('/api/containers/:id/contents', async (req) => {
    const id = p(req, 'id');
    const c = getContainer(db, id);
    if (!c) throw notFound('Container not found');
    const qs = q(req);
    const children = listContainers(db, { parent_id: id });
    const items = listItems(db, { container_id: id, limit: qs.limit ? parseInt(qs.limit, 10) : 500, sort: qs.sort ?? 'name' }, undefined, qs.subtree === '1' ? containerSubtreeIds(db, id) : undefined);
    return { container: c, crumbs: containerCrumbs(db, id), children, ...items };
  });
  app.get('/api/containers/:id/summary', async (req) => containerSummary(db, p(req, 'id')));
};
