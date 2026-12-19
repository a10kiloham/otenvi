/**
 * Labels & printing routes (docs/API.md "Labels & printing") plus the design/pictogram gallery
 * and the printer test/status endpoints.
 */
import { z } from 'zod';
import type { FastifyReply } from 'fastify';
import { buildLabel, chooseDesign, compose, designs, emptyFields, pictogramCatalog, renderSvg, lintZpl } from '@inventory/zpl';
import type { Primitive } from '@inventory/zpl';
import type { LabelFields, LabelSize } from '@inventory/shared';
import type { Plugin } from './_util.js';
import { p, q } from './_util.js';
import { all } from '../db/index.js';
import { badRequest, notFound } from '../lib/errors.js';
import { getPrinter } from '../services/printers.js';
import { getLabelSize, listLabelSizes } from '../services/labelSizes.js';
import { assertZplOk, buildZplFor, itemLabelsEnabled, labelFieldsCsv, labelFieldsFor, labelSvgFor, parseKind, parseTargets, previewPngFor, resolveSize, testSheetZpl } from '../services/labels.js';
import { MediaMismatchError, listJobs, printRaw, printTargets, printerStatus } from '../services/print.js';
import { subtreeIds } from '../services/categories.js';
import { containerSubtreeIds } from '../services/containers.js';
import { HttpError } from '../lib/errors.js';

const printBody = z.object({
  targets: z.array(z.object({ kind: z.string(), id: z.string() })).min(1),
  printer_id: z.string().nullable().optional(),
  size_id: z.string().nullable().optional(),
  copies: z.coerce.number().int().min(1).max(99).optional(),
  confirm_mismatch: z.coerce.boolean().optional(),
}).loose();

function sendMismatch(reply: FastifyReply, e: MediaMismatchError) {
  return reply.status(409).send({ error: e.message, code: 'media_mismatch', printer: e.printer, loaded: e.loaded, requested: e.requested });
}

/** Made-up label contents for the gallery, so a design can be shown without picking a real container. */
function sampleFields(kind: 'item' | 'container'): LabelFields {
  if (kind === 'item') return { ...emptyFields('item'), short_code: 'I-7KD3M', qr_url: 'https://example.com/q/7KD3M', name: 'Resistor 10 kΩ 1% 0603', primary_value: '10 kΩ', line2: '100 mW · 1% · 0603', line3: 'thick film', category_code: 'RES', category_name: 'Resistors', package: '0603', qty: '×50', printed_date: '2026-01-01' };
  return {
    ...emptyFields('container'), short_code: 'K-B012', qr_url: 'https://example.com/q/B012', name: 'SMD passives', container_kind: 'box', zone_code: 'B12', parent_path: 'Workshop > Shelf 1', printed_date: '2026-01-01',
    zone_cells: [{ label: 'shelf', code: 'S1' }, { label: 'box', code: 'B12' }],
    contents: [{ text: 'Resistors 0603/0805', qty: '12' }, { text: 'Capacitors 0603', qty: '7' }, { text: 'Ferrite beads 0805', qty: '3' }, { text: 'Schottky diodes SOD-123', qty: '2' }, { text: 'LDO regulators SOT-223', qty: '2' }],
  };
}
const sizeLike = (s: LabelSize) => ({ w: s.width_dots, h: s.height_dots, variant: s.variant, orientation: s.orientation ?? 'portrait' } as const);
/** Which kind of thing a size is meant for, and the design it gets. */
function designForSize(s: LabelSize): { kind: 'item' | 'container'; design: string } {
  const kind = s.variant === 'item' || s.variant === 'compartment' ? 'item' : 'container';
  const landscape = s.orientation === 'landscape';
  return { kind, design: chooseDesign({ w: landscape ? s.height_dots : s.width_dots, h: landscape ? s.width_dots : s.height_dots, variant: s.variant, orientation: s.orientation ?? 'portrait' }, kind).id };
}

export const labelRoutes: Plugin = async (app, { ctx }) => {
  const db = ctx.db;

  /* ---------- single label ---------- */
  app.get('/api/labels/designs', async () => ({
    designs: Object.values(designs).map((d) => ({ id: d.id, kind: d.kind, label: d.label, nominal: d.nominal })),
    sizes: listLabelSizes(db, { offered: true }),
    // the design each offered size prints with, for the gallery
    samples: listLabelSizes(db, { offered: true }).map((s) => ({ size_id: s.id, ...designForSize(s) })),
    item_labels_enabled: itemLabelsEnabled(ctx),
    pictograms: pictogramCatalog,
    styles: ['solid', 'double-rule', 'outline', 'black-corner'],
  }));

  /** A design drawn with made-up contents: `?size=` a label size id (required). */
  app.get('/api/labels/designs/:design.svg', async (req, reply) => {
    const d = designs[p(req, 'design')];
    if (!d) throw notFound('No such label design');
    const s = getLabelSize(db, q(req).size ?? '');
    if (!s) throw badRequest('size is required: a label size id');
    const b = buildLabel(sampleFields(d.kind), sizeLike(s), { design: d.id, validate: false });
    reply.type('image/svg+xml').header('cache-control', 'no-store');
    return renderSvg(b.primitives, b.size, {});
  });

  app.get('/api/labels/gallery.svg', async (req, reply) => {
    const { pictogram, params, size, rev } = q(req);
    let parsed: Record<string, unknown> = {};
    if (params) {
      try { parsed = JSON.parse(params); } catch {
        for (const kv of params.split(',')) { const [k, ...v] = kv.split('='); if (k) parsed[k.trim()] = v.join('=').trim(); }
      }
    }
    const side = Math.max(40, Math.min(1200, parseInt(size ?? '400', 10) || 400));
    const prims: Primitive[] = [];
    if (rev === '1') prims.push({ t: 'box', x: 0, y: 0, w: side + 24, h: side + 24, th: side + 24 });
    prims.push(...compose(pictogram ?? null, parsed, { x: 12, y: 12, w: side, h: side }, { rev: rev === '1', code: typeof parsed.code === 'string' ? parsed.code : (pictogram ?? '?').slice(0, 4).toUpperCase() }));
    reply.type('image/svg+xml').header('cache-control', 'no-store');
    return renderSvg(prims, { w: side + 24, h: side + 24 }, { grid: true, outline: true, scale: 1 });
  });

  app.get('/api/labels/test-sheet.zpl', async (req, reply) => {
    const { size, printer_id } = q(req);
    const s = getLabelSize(db, size ?? 'ls_1x1');
    if (!s) throw badRequest(`Unknown label size ${size}`);
    const pr = printer_id ? getPrinter(db, printer_id) : null;
    reply.type('text/plain; charset=utf-8').header('content-disposition', `attachment; filename="test-sheet-${s.name}.zpl"`);
    return testSheetZpl(ctx, s, pr);
  });

  app.get('/api/labels/export.zpl', async (req, reply) => {
    const { ids, size, printer_id } = q(req);
    const targets = parseTargets(ids);
    if (!targets.length) throw badRequest('ids is required (item:ID,container:ID,...)');
    const pr = printer_id ? getPrinter(db, printer_id) : null;
    const zpl = targets.map((t) => buildZplFor(ctx, t.kind, t.id, size || undefined, pr).zpl).join('');
    reply.type('text/plain; charset=utf-8').header('content-disposition', `attachment; filename="labels-${targets.length}.zpl"`);
    return zpl;
  });

  app.get('/api/labels/export.csv', async (req, reply) => {
    const { ids, size } = q(req);
    const targets = parseTargets(ids);
    if (!targets.length) throw badRequest('ids is required (item:ID,container:ID,...)');
    const rows = targets.map((t) => labelFieldsFor(ctx, t.kind, t.id, size || undefined));
    reply.type('text/csv; charset=utf-8').header('content-disposition', `attachment; filename="labels-${targets.length}.csv"`);
    return labelFieldsCsv(rows);
  });

  app.get('/api/labels/:kind/:id.zpl', async (req, reply) => {
    const kind = parseKind(p(req, 'kind'));
    const { size, printer_id, copies } = q(req);
    const pr = printer_id ? getPrinter(db, printer_id) : null;
    const b = buildZplFor(ctx, kind, p(req, 'id'), size || undefined, pr, { copies: copies ? parseInt(copies, 10) : undefined });
    reply.type('text/plain; charset=utf-8').header('x-label-design', b.design.id).header('x-label-size', b.labelSize.name);
    return b.zpl;
  });

  app.get('/api/labels/:kind/:id.svg', async (req, reply) => {
    const kind = parseKind(p(req, 'kind'));
    const { size, grid } = q(req);
    reply.type('image/svg+xml').header('cache-control', 'no-store');
    return labelSvgFor(ctx, kind, p(req, 'id'), size || undefined, grid === '1');
  });

  app.get('/api/labels/:kind/:id/preview.png', async (req, reply) => {
    const kind = parseKind(p(req, 'kind'));
    const { size } = q(req);
    try {
      const r = await previewPngFor(ctx, kind, p(req, 'id'), size || undefined);
      reply.type('image/png').header('cache-control', 'no-store').header('x-preview-cached', r.cached ? '1' : '0');
      return r.png;
    } catch (e) {
      if (e instanceof HttpError && e.code === 'preview_unavailable') return reply.status(503).send({ error: e.message, code: 'preview_unavailable', zpl: (e.details as any)?.zpl });
      throw e;
    }
  });

  app.get('/api/labels/:kind/:id/fields', async (req) => {
    const kind = parseKind(p(req, 'kind'));
    const { size } = q(req);
    const fields = labelFieldsFor(ctx, kind, p(req, 'id'), size || undefined);
    const b = buildZplFor(ctx, kind, p(req, 'id'), size || undefined);
    return { fields, size: b.labelSize, design: b.design.id, problems: b.problems };
  });

  /* ---------- printing ---------- */
  app.post('/api/print', async (req, reply) => {
    const body = printBody.parse(req.body ?? {});
    const targets = body.targets.map((t) => ({ kind: parseKind(t.kind), id: t.id }));
    try {
      const r = await printTargets(ctx, { ...body, targets });
      return { job_ids: r.job_ids, printer: r.printer, media_mismatch: r.media_mismatch, sent: r.sent, failed: r.failed, total: r.total, batches: r.batches, error: r.error };
    } catch (e) {
      if (e instanceof MediaMismatchError) return sendMismatch(reply, e);
      throw e;
    }
  });

  app.post('/api/print/raw', async (req) => {
    const body = z.object({ zpl: z.string().min(4), printer_id: z.string() }).loose().parse(req.body ?? {});
    const pr = getPrinter(db, body.printer_id);
    if (!pr) throw notFound('Printer not found');
    const lint = lintZpl(body.zpl);
    if (!lint.ok) throw badRequest('ZPL failed lint: ' + lint.errors.join('; '), { errors: lint.errors });
    return printRaw(ctx, pr, body.zpl);
  });

  app.get('/api/print/jobs', async (req) => listJobs(ctx, Math.min(500, parseInt(q(req).limit ?? '50', 10) || 50)));

  // Items are queued only when `item_labels_enabled` is on (or `?items=1` asks for them): labels go on containers.
  app.get('/api/print/queue', async (req) => {
    const { category, container, created_after, items: itemsParam, all: allParam } = q(req);
    const everyContainer = allParam === '1' || allParam === 'true'; // also the containers whose label has been printed
    const wantItems = itemsParam === '1' || itemsParam === 'true' || (itemsParam === undefined && itemLabelsEnabled(ctx));
    const where: string[] = ['i.label_printed_at IS NULL', "i.status != 'archived'"];
    const args: unknown[] = [];
    if (category) { const ids = subtreeIds(db, category); where.push(`i.category_id IN (${ids.map(() => '?').join(',')})`); args.push(...ids); }
    let cids: string[] | null = null;
    if (container) { cids = containerSubtreeIds(db, container); where.push(`i.container_id IN (${cids.map(() => '?').join(',')})`); args.push(...cids); }
    if (created_after) { where.push('i.created_at >= ?'); args.push(created_after); }
    const items = wantItems ? all<any>(db, `SELECT i.id, i.short_code, i.name, i.primary_value, i.category_id, c.code AS category_code, c.path AS category_path, i.container_id, co.path AS container_path, i.created_at FROM items i LEFT JOIN categories c ON c.id = i.category_id LEFT JOIN containers co ON co.id = i.container_id WHERE ${where.join(' AND ')} ORDER BY c.path, i.created_at`, ...args) : [];
    const cwhere: string[] = ['kind NOT IN (SELECT id FROM container_kinds WHERE has_label = 0)']; // places get no label
    if (!everyContainer) cwhere.push('label_printed_at IS NULL');
    const cargs: unknown[] = [];
    if (cids) { cwhere.push(`id IN (${cids.map(() => '?').join(',')})`); cargs.push(...cids); }
    if (created_after) { cwhere.push('created_at >= ?'); cargs.push(created_after); }
    const containers = category ? [] : all<any>(db, `SELECT id, short_code, name, kind, kind AS container_kind, path, path AS container_path, zone_code, label_size_id, label_printed_at, created_at FROM containers WHERE ${cwhere.join(' AND ')} ORDER BY depth, path`, ...cargs);
    const groups = new Map<string, { size: any; items: any[]; containers: any[] }>();
    const grp = (sizeId: string) => { let g = groups.get(sizeId); if (!g) { g = { size: getLabelSize(db, sizeId), items: [], containers: [] }; groups.set(sizeId, g); } return g; };
    for (const it of items) grp(resolveSize(ctx, 'item', it.id).id).items.push(it);
    for (const c of containers) grp(resolveSize(ctx, 'container', c.id).id).containers.push(c);
    const out = [...groups.values()].sort((a, b) => (a.size?.sort_order ?? 0) - (b.size?.sort_order ?? 0));
    return { groups: out, total_items: items.length, total_containers: containers.length, item_labels_enabled: wantItems };
  });

  app.get('/api/print/stream', async (req, reply) => {
    const { targets: t, printer_id, size_id, copies, confirm_mismatch } = q(req);
    const targets = parseTargets(t);
    if (!targets.length) throw badRequest('targets is required (item:ID,container:ID,...)');
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'access-control-allow-origin': '*' });
    const send = (event: string, data: unknown) => { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
    try {
      const r = await printTargets(ctx, { targets, printer_id, size_id, copies: copies ? parseInt(copies, 10) : undefined, confirm_mismatch: confirm_mismatch === '1' || confirm_mismatch === 'true' }, (pr) => send(pr.event, pr.data));
      send('result', { job_ids: r.job_ids, sent: r.sent, failed: r.failed, total: r.total, media_mismatch: r.media_mismatch, printer: r.printer.name, error: r.error });
    } catch (e: any) {
      if (e instanceof MediaMismatchError) send('mismatch', { error: e.message, code: 'media_mismatch', printer: e.printer, loaded: e.loaded, requested: e.requested });
      else send('error', { error: e?.message ?? String(e), code: e?.code ?? 'error' });
    }
    res.end();
  });

  /* ---------- printers: test sheet + status ---------- */
  app.post('/api/printers/:id/test', async (req) => {
    const pr = getPrinter(db, p(req, 'id'));
    if (!pr) throw notFound('Printer not found');
    const { size } = q(req);
    const sizeId = size || pr.loaded_label_size_id || 'ls_3x3';
    const s = getLabelSize(db, sizeId);
    if (!s) throw badRequest(`Unknown label size ${sizeId}`);
    const zpl = testSheetZpl(ctx, s, pr);
    assertZplOk(zpl, s, { minQrMag: 3 });
    const r = await printRaw(ctx, pr, zpl, 'test', s.id);
    return { ...r, size: s.name, printer: pr.name };
  });

  app.get('/api/printers/:id/status', async (req) => {
    const pr = getPrinter(db, p(req, 'id'));
    if (!pr) throw notFound('Printer not found');
    return printerStatus(ctx, pr);
  });

  // convenience: the printer row with its last status in one call
  app.get('/api/printers/:id/jobs', async (req) => all(db, 'SELECT id, target_kind, target_id, label_size_id, copies, status, error, created_at, sent_at FROM print_jobs WHERE printer_id = ? ORDER BY created_at DESC LIMIT 50', p(req, 'id')));
};
