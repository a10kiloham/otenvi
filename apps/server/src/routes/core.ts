import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { normaliseShortCode } from '@inventory/shared';
import type { Plugin } from './_util.js';
import { q, p } from './_util.js';
import { search } from '../services/search.js';
import { getItemByCode, getItem, hydrateItem, moveItem } from '../services/items.js';
import { getContainerByCode, getContainer, moveContainer } from '../services/containers.js';
import { listEvents } from '../services/events.js';
import { moveMany } from '../services/move.js';
import { deleteMany } from '../services/deleteMany.js';
import { releaseContainerPhotos } from '../services/photos.js';
import { one, run } from '../db/index.js';
import { notFound, badRequest } from '../lib/errors.js';
import { reindexItemsInContainers } from '../services/items.js';
import { parseJson } from '../lib/json.js';
import { nowIso } from '../lib/time.js';
import { gzipSync } from 'node:zlib';
import { offlineSnapshot } from '../services/offline.js';
import { itemLabelsEnabled } from '../services/labels.js';

/** The server's version: APP_VERSION when given, else the version in its package.json (beside `dist` in the image, the package folder in development). */
const VERSION: string = (() => {
  if (process.env.APP_VERSION) return process.env.APP_VERSION;
  try {
    return (JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')) as { version?: string }).version ?? 'dev';
  } catch {
    return 'dev';
  }
})();

export const coreRoutes: Plugin = async (app, { ctx }) => {
  const { db } = ctx;

  app.get('/api/health', async () => {
    const counts = one<any>(db, "SELECT (SELECT COUNT(*) FROM items) items, (SELECT COUNT(*) FROM containers) containers, (SELECT COUNT(*) FROM categories) categories");
    return { ok: true, version: VERSION, time: nowIso(), publicUrl: ctx.config.publicUrl, counts };
  });

  app.get('/api/search', async (req) => {
    const qs = q(req);
    const res = search(db, qs.q ?? '', { category: qs.category || undefined, container: qs.container || undefined, limit: qs.limit ? parseInt(qs.limit, 10) : undefined, status: qs.status || undefined });
    return res;
  });

  // the whole catalogue for the phone to keep (`?have=<rev>`: only said to be unchanged when it is)
  app.get('/api/offline', async (req, reply) => {
    const snap = offlineSnapshot(db);
    if (q(req).have === snap.rev) return { v: snap.v, rev: snap.rev, at: snap.at, unchanged: true };
    const body = JSON.stringify(snap);
    reply.type('application/json; charset=utf-8');
    // it is fetched again after every change, also over a mobile connection: send it small
    if (!/\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) return reply.send(body);
    return reply.header('content-encoding', 'gzip').header('vary', 'Accept-Encoding').send(gzipSync(body));
  });

  app.get('/api/parse', async (req) => {
    const { parseQuery } = await import('@inventory/shared');
    const { parseOptions } = await import('../services/categories.js');
    return parseQuery(q(req).q ?? '', parseOptions(db));
  });

  const resolve = (raw: string) => {
    const code = normaliseShortCode(raw);
    const it = getItemByCode(db, code);
    if (it) return { kind: 'item' as const, id: it.id, short_code: it.short_code, name: it.name };
    const c = getContainerByCode(db, code);
    if (c) return { kind: 'container' as const, id: c.id, short_code: c.short_code, name: c.name };
    return null;
  };

  app.get('/api/resolve/:code', async (req) => {
    const r = resolve(p(req, 'code'));
    if (!r) throw notFound('Unknown code');
    return r;
  });

  app.get('/q/:code', async (req, reply) => {
    const r = resolve(p(req, 'code'));
    if (!r) return reply.redirect(`/?q=${encodeURIComponent(p(req, 'code'))}`, 302);
    return reply.redirect(r.kind === 'item' ? `/items/${r.id}` : `/containers/${r.id}`, 302);
  });

  app.get('/.well-known/apple-app-site-association', async (_req, reply) => {
    // Only the publisher of an iOS build can make label links open it: the file names their team and bundle id.
    const teamId = (process.env.APPLE_TEAM_ID ?? '').trim();
    const bundleId = (process.env.IOS_BUNDLE_ID ?? '').trim();
    if (!teamId || !bundleId) throw notFound('No iOS app is associated with this server');
    reply.type('application/json');
    return { applinks: { apps: [], details: [{ appIDs: [`${teamId}.${bundleId}`], components: [{ '/': '/q/*', comment: 'Label QR codes' }] }] }, webcredentials: { apps: [] } };
  });

  app.get('/api/events', async (req) => {
    const qs = q(req);
    return listEvents(db, qs.limit ? parseInt(qs.limit, 10) : 50, qs.before);
  });

  // several items and/or containers into one place in a single step (the phone's select-and-move)
  app.post('/api/move', async (req) => {
    const ids = z.array(z.string()).max(1000).optional();
    const b = z.object({ to: z.string().nullable(), items: ids, containers: ids }).parse(req.body ?? {});
    return moveMany(db, b, (cids) => reindexItemsInContainers(db, cids));
  });

  // several items and/or containers deleted in a single step (the phone's select-and-delete)
  app.post('/api/delete', async (req) => {
    const ids = z.array(z.string()).max(1000).optional();
    const b = z.object({ items: ids, containers: ids }).parse(req.body ?? {});
    const r = deleteMany(db, b, (cids) => reindexItemsInContainers(db, cids));
    // files go only once the rows are really gone (a refused request must leave the photos alone)
    for (const c of r.containers) releaseContainerPhotos(ctx, c.id, c.from); // in the order they were deleted
    return r;
  });

  app.post('/api/events/:id/undo', async (req) => {
    const ev = one<any>(db, 'SELECT * FROM events WHERE id = ?', p(req, 'id'));
    if (!ev) throw notFound('Event not found');
    if (ev.undone) throw badRequest('Already undone');
    const data = parseJson<any>(ev.data, {});
    if (ev.kind === 'item.moved') {
      moveItem(db, ev.target_id, data.from ?? null);
    } else if (ev.kind === 'container.moved') {
      moveContainer(db, ev.target_id, data.from ?? null, (ids) => reindexItemsInContainers(db, ids));
    } else if (ev.kind === 'item.qty') {
      const { adjustQuantity } = await import('../services/items.js');
      adjustQuantity(db, ev.target_id, { set: data.from });
    } else throw badRequest('Only moves and quantity changes can be undone');
    run(db, 'UPDATE events SET undone = 1 WHERE id = ?', ev.id);
    return { ok: true };
  });

  app.get('/api/stats', async () => {
    return {
      items: one<any>(db, "SELECT COUNT(*) c FROM items WHERE status != 'archived'")?.c ?? 0,
      containers: one<any>(db, 'SELECT COUNT(*) c FROM containers')?.c ?? 0,
      unplaced: one<any>(db, "SELECT COUNT(*) c FROM items WHERE container_id IS NULL AND status != 'archived'")?.c ?? 0,
      // labels still to print: items count only while item labels are offered, and places never get one
      unprinted_items: itemLabelsEnabled(ctx) ? one<any>(db, "SELECT COUNT(*) c FROM items WHERE label_printed_at IS NULL AND status != 'archived'")?.c ?? 0 : 0,
      unprinted_containers: one<any>(db, 'SELECT COUNT(*) c FROM containers WHERE label_printed_at IS NULL AND kind NOT IN (SELECT id FROM container_kinds WHERE has_label = 0)')?.c ?? 0,
      low_stock: one<any>(db, "SELECT COUNT(*) c FROM items WHERE min_quantity IS NOT NULL AND quantity <= min_quantity AND status != 'archived'")?.c ?? 0,
      depleted: one<any>(db, "SELECT COUNT(*) c FROM items WHERE status = 'depleted'")?.c ?? 0,
    };
  });

  // convenience for the mobile app: item/container by code with full hydration
  app.get('/api/by-code/:code', async (req) => {
    const r = resolve(p(req, 'code'));
    if (!r) throw notFound('Unknown code');
    if (r.kind === 'item') return { kind: 'item', item: hydrateItem(db, getItem(db, r.id)!) };
    return { kind: 'container', container: getContainer(db, r.id) };
  });

  void z;
};
