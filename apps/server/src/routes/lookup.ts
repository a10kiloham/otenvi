import fs from 'node:fs';
import { z } from 'zod';
import { parseBarcode } from '@inventory/shared';
import type { Plugin } from './_util.js';
import { p, q } from './_util.js';
import { badRequest, notFound } from '../lib/errors.js';
import { classifyPartFull, detect, lookup, lookupStream, refreshItemSuppliers, resetSupplier, resolveProxiedImage, supplierStatuses } from '../suppliers/index.js';
import { ADAPTER_IDS } from '../suppliers/types.js';
import { scrapeInfo } from '../suppliers/http.js';

const lookupBody = z.object({ query: z.string().trim().min(1), hint: z.string().nullable().optional(), fresh: z.boolean().optional() }).loose();
const partBody = z.object({
  supplier: z.string().default('other'), supplierPartNumber: z.string().default(''), mpn: z.string().nullable().optional(), manufacturer: z.string().nullable().optional(),
  description: z.string().default(''), categoryHints: z.array(z.string()).default([]), parameters: z.record(z.string(), z.string()).default({}),
  packaging: z.string().nullable().optional(), qtyPerPack: z.number().nullable().optional(), unitPrice: z.number().nullable().optional(), currency: z.string().nullable().optional(),
  stock: z.number().nullable().optional(), imageUrl: z.string().nullable().optional(), datasheetUrl: z.string().nullable().optional(), productUrl: z.string().nullable().optional(), score: z.number().default(0),
}).loose();

export const lookupRoutes: Plugin = async (app, { ctx }) => {
  app.post('/api/lookup', async (req) => {
    const b = lookupBody.parse(req.body ?? {});
    return lookup(ctx, b.query, b.hint ?? null, { fresh: b.fresh });
  });

  app.get('/api/lookup/stream', async (req, reply) => {
    const { q: query, hint, fresh } = q(req);
    if (!query?.trim()) throw badRequest('q is required');
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no', 'access-control-allow-origin': '*' });
    res.write(': connected\n\n');
    let closed = false;
    req.raw.on('close', () => { closed = true; });
    const ka = setInterval(() => { if (!closed) res.write(': keep-alive\n\n'); }, 10000);
    try {
      for await (const ev of lookupStream(ctx, query.trim(), hint ?? null, { fresh: fresh === '1' || fresh === 'true' })) {
        if (closed) break;
        res.write(`event: ${ev.event}\ndata: ${JSON.stringify(ev.data)}\n\n`);
      }
    } catch (e) {
      if (!closed) res.write(`event: error\ndata: ${JSON.stringify({ supplier: 'other', error: (e as Error).message })}\n\n`);
    } finally {
      clearInterval(ka);
      if (!closed) res.end();
    }
  });

  app.get('/api/suppliers/status', async () => supplierStatuses(ctx));
  app.get('/api/scrape/status', async () => scrapeInfo(ctx));
  app.post('/api/suppliers/:id/reset', async (req) => {
    const id = p(req, 'id');
    if (!ADAPTER_IDS.includes(id as any)) throw notFound('Unknown supplier');
    resetSupplier(ctx, id);
    return supplierStatuses(ctx).find((s) => s.id === id);
  });

  app.post('/api/items/:id/refresh-suppliers', async (req) => {
    const out = await refreshItemSuppliers(ctx, p(req, 'id'));
    if (!out) throw notFound('Item not found');
    return out;
  });

  app.post('/api/barcode/parse', async (req) => {
    const { raw } = z.object({ raw: z.string().min(1) }).loose().parse(req.body ?? {});
    const parsed = parseBarcode(raw);
    const det = detect(raw);
    return { ...parsed, detected: { kind: det.kind, supplier: det.supplier, value: det.value, mpn: det.mpn ?? null } };
  });

  app.post('/api/classify', async (req) => {
    const body = z.object({ part: partBody, llm: z.boolean().optional() }).loose().parse(req.body ?? {});
    return classifyPartFull(ctx, body.part as any, { llm: body.llm });
  });

  app.get('/api/img/:hash', async (req, reply) => {
    const hash = p(req, 'hash').toLowerCase();
    const w = q(req).w ? parseInt(q(req).w!, 10) : undefined;
    const file = await resolveProxiedImage(ctx, hash, w && isFinite(w) ? w : undefined);
    if (!file) throw notFound('Image not cached');
    reply.header('cache-control', 'public, max-age=604800, immutable').type('image/jpeg');
    return reply.send(fs.createReadStream(file));
  });
};
