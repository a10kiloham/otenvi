import { z } from 'zod';
import type { Plugin } from './_util.js';
import { p, q, zStrN, zNumN } from './_util.js';
import { adjustQuantity, createItem, deleteItem, deleteItemSupplier, getItem, hydrateItem, itemSuppliers, listItems, moveItem, updateItem } from '../services/items.js';
import { subtreeIds } from '../services/categories.js';
import { containerSubtreeIds } from '../services/containers.js';
import { notFound, badRequest } from '../lib/errors.js';
import { itemImagePath, storeItemImage } from '../services/images.js';
import { formHints } from '../services/fields.js';
import { effectiveSchema } from '../services/categories.js';
import { one } from '../db/index.js';

const supplierSchema = z.object({ supplier: z.string(), supplier_part_number: zStrN, url: zStrN, unit_price: zNumN, currency: zStrN, price_qty: zNumN, stock_hint: zStrN, raw: z.any().optional() }).loose();

export const itemBody = z.object({
  name: zStrN, name_auto: z.boolean().optional(), category_id: zStrN, category_code: zStrN, description: zStrN, manufacturer: zStrN, mpn: zStrN, package: zStrN,
  quantity: z.coerce.number().optional(), quantity_unit: z.string().optional(), pack_quantity: z.coerce.number().nullable().optional(), min_quantity: z.coerce.number().nullable().optional(),
  container_id: zStrN, datasheet_url: zStrN, notes: zStrN, tags: z.array(z.string()).optional(), params: z.record(z.string(), z.unknown()).optional(), primary_value: zStrN,
  status: z.enum(['active', 'depleted', 'archived']).optional(), source: z.string().optional(), extra: z.record(z.string(), z.unknown()).optional(), suppliers: z.array(supplierSchema).optional(),
}).loose();

export const itemRoutes: Plugin = async (app, { ctx }) => {
  const { db } = ctx;

  app.get('/api/items', async (req) => {
    const qs = q(req);
    const f = { category_id: qs.category_id, container_id: qs.container_id, status: qs.status, unprinted: qs.unprinted === '1', q: qs.q, limit: qs.limit ? parseInt(qs.limit, 10) : 100, offset: qs.offset ? parseInt(qs.offset, 10) : 0, sort: qs.sort, created_after: qs.created_after, low_stock: qs.low_stock === '1' };
    const catTree = qs.category_id && qs.subtree !== '0' ? subtreeIds(db, qs.category_id) : undefined;
    const contTree = qs.container_id && qs.container_id !== 'none' && qs.subtree === '1' ? containerSubtreeIds(db, qs.container_id) : undefined;
    return listItems(db, f, catTree, contTree);
  });

  app.post('/api/items', async (req, reply) => {
    const body = itemBody.parse(req.body ?? {});
    const it = createItem(db, body as any);
    // optional remote image (e.g. a supplier card's /api/img/<hash> or any URL): fetched server-side
    const imageUrl = (req.body as any)?.image_url as string | undefined;
    if (imageUrl) {
      try {
        const buf = await fetchImageBuffer(imageUrl);
        if (buf) await storeItemImage(ctx, it.id, buf);
      } catch (e) { req.log.warn({ err: (e as Error).message }, 'image_url fetch failed'); }
    }
    reply.status(201);
    return hydrateItem(db, getItem(db, it.id)!);
  });

  async function fetchImageBuffer(url: string): Promise<Buffer | null> {
    const m = url.match(/\/api\/img\/([0-9a-f]{40})/);
    if (m) {
      const { cachedImageThumb } = await import('../services/images.js');
      let pth = await cachedImageThumb(ctx, m[1]);
      if (!pth) {
        // not fetched yet: ask the img route's resolver by hitting our own handler via inject
        const res = await app.inject({ method: 'GET', url: `/api/img/${m[1]}` });
        if (res.statusCode === 200) return Buffer.from(res.rawPayload);
        return null;
      }
      const fs = await import('node:fs');
      return fs.readFileSync(pth);
    }
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  }

  app.get('/api/items/:id', async (req) => {
    const it = getItem(db, p(req, 'id'));
    if (!it) throw notFound('Item not found');
    const hydrated = hydrateItem(db, it);
    const schema = effectiveSchema(db, it.category_id);
    return { ...hydrated, schema, form: formHints(db, it.category_id, schema) };
  });

  app.patch('/api/items/:id', async (req) => {
    const body = itemBody.partial().parse(req.body ?? {});
    return hydrateItem(db, updateItem(db, p(req, 'id'), body as any));
  });

  app.delete('/api/items/:id', async (req) => {
    deleteItem(db, p(req, 'id'));
    return { ok: true };
  });

  app.post('/api/items/:id/move', async (req) => {
    const body = z.object({ container_id: z.string().nullable() }).parse(req.body ?? {});
    const it = hydrateItem(db, moveItem(db, p(req, 'id'), body.container_id));
    const ev = one<any>(db, "SELECT id FROM events WHERE kind = 'item.moved' AND target_id = ? ORDER BY at DESC LIMIT 1", it.id);
    return { ...it, event_id: ev?.id ?? null };
  });

  app.post('/api/items/:id/quantity', async (req) => {
    const body = z.object({ delta: z.coerce.number().optional(), set: z.coerce.number().optional() }).parse(req.body ?? {});
    if (body.delta === undefined && body.set === undefined) throw badRequest('delta or set required');
    return hydrateItem(db, adjustQuantity(db, p(req, 'id'), body));
  });

  app.post('/api/items/:id/duplicate', async (req) => {
    const it = getItem(db, p(req, 'id'));
    if (!it) throw notFound('Item not found');
    const body = z.object({ clear_primary: z.boolean().optional(), quantity: z.coerce.number().optional() }).parse(req.body ?? {});
    const params = { ...it.params };
    if (body.clear_primary) {
      const schema = effectiveSchema(db, it.category_id);
      for (const d of schema) if (d.showOnLabel === 1) delete params[d.key];
    }
    const copy = createItem(db, { category_id: it.category_id, manufacturer: it.manufacturer, mpn: body.clear_primary ? null : it.mpn, package: it.package, quantity: body.quantity ?? it.quantity, quantity_unit: it.quantity_unit, container_id: it.container_id, params, tags: it.tags, notes: it.notes, source: 'manual' });
    return hydrateItem(db, copy);
  });

  app.get('/api/items/:id/suppliers', async (req) => itemSuppliers(db, p(req, 'id')));
  app.delete('/api/items/:id/suppliers/:sid', async (req) => { deleteItemSupplier(db, p(req, 'id'), p(req, 'sid')); return { ok: true }; });

  app.post('/api/items/:id/image', async (req) => {
    const it = getItem(db, p(req, 'id'));
    if (!it) throw notFound('Item not found');
    let buf: Buffer | null = null;
    if (req.isMultipart()) {
      const file = await req.file();
      if (file) buf = await file.toBuffer();
    } else if (Buffer.isBuffer(req.body)) buf = req.body as Buffer;
    else if (req.body && typeof (req.body as any).image_base64 === 'string') buf = Buffer.from((req.body as any).image_base64.replace(/^data:[^;]+;base64,/, ''), 'base64');
    else if (req.body && typeof (req.body as any).image_token === 'string') {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const tok = (req.body as any).image_token.replace(/[^a-zA-Z0-9_-]/g, '');
      const pth = path.join(ctx.config.dataDir, 'identify', `${tok}.jpg`);
      if (fs.existsSync(pth)) buf = fs.readFileSync(pth);
    }
    if (!buf) throw badRequest('no image provided');
    await storeItemImage(ctx, it.id, buf);
    return hydrateItem(db, getItem(db, it.id)!);
  });

  app.delete('/api/items/:id/image', async (req) => {
    const { run } = await import('../db/index.js');
    run(db, 'UPDATE items SET image_path = NULL WHERE id = ?', p(req, 'id'));
    return { ok: true };
  });

  app.get('/api/items/:id/image', async (req, reply) => {
    const w = q(req).w ? parseInt(q(req).w!, 10) : undefined;
    const pth = await itemImagePath(ctx, p(req, 'id'), w);
    if (!pth) throw notFound('No image');
    const fs = await import('node:fs');
    reply.type('image/jpeg').header('cache-control', 'public, max-age=86400');
    return reply.send(fs.createReadStream(pth));
  });
};
