/**
 * Raw TCP 9100 printing, media matching, batching, the send log, SSE progress and printer status.
 */
import net from 'node:net';
import { displayCode, newId, sameMedia } from '@inventory/shared';
import type { Printer, PrintJob } from '@inventory/shared';
import type { Ctx } from '../context.js';
import { all, one, run } from '../db/index.js';
import { HttpError, badRequest, notFound } from '../lib/errors.js';
import { nowIso } from '../lib/time.js';
import { logEvent } from './events.js';
import { getPrinter, listPrinters, recordPrinterResult } from './printers.js';
import { assertZplOk, buildZplFor, type LabelKind } from './labels.js';
import type { LabelSize } from '@inventory/shared';

export interface SendOptions { connectTimeoutMs?: number; totalTimeoutMs?: number; closeWaitMs?: number }
export interface SendResult { bytes: number; ms: number; closed: boolean }

/** Connect, write, end, wait for the printer to close (bounded). Rejects on connect/write errors or timeouts. */
export function sendZpl(host: string, port: number, zpl: string, opts: SendOptions = {}): Promise<SendResult> {
  const connectTimeoutMs = opts.connectTimeoutMs ?? 5000, totalTimeoutMs = opts.totalTimeoutMs ?? 20000, closeWaitMs = opts.closeWaitMs ?? 4000;
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const sock = new net.Socket();
    const payload = Buffer.from(zpl, 'utf8');
    let settled = false, wrote = false, closeTimer: NodeJS.Timeout | null = null;
    const finish = (err?: Error, closed = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(total); if (closeTimer) clearTimeout(closeTimer);
      sock.destroy();
      if (err) reject(err); else resolve({ bytes: payload.length, ms: Date.now() - started, closed });
    };
    const total = setTimeout(() => finish(wrote ? undefined : new Error(`printer ${host}:${port} timed out after ${totalTimeoutMs} ms`), false), totalTimeoutMs);
    sock.setNoDelay(true);
    sock.setTimeout(connectTimeoutMs, () => { if (!wrote) finish(new Error(`connect to ${host}:${port} timed out after ${connectTimeoutMs} ms`)); });
    sock.once('error', (e) => finish(wrote ? undefined : new Error(`printer ${host}:${port}: ${e.message}`), false));
    sock.once('close', () => finish(wrote ? undefined : new Error(`printer ${host}:${port} closed the connection before data was sent`), true));
    sock.connect(port, host, () => {
      sock.setTimeout(0);
      sock.write(payload, (err) => {
        if (err) return finish(new Error(`write to ${host}:${port} failed: ${err.message}`));
        wrote = true;
        sock.end();
        // Zebra printers usually answer our FIN with their own; don't hang forever if one doesn't.
        closeTimer = setTimeout(() => finish(undefined, false), closeWaitMs);
      });
    });
  });
}

export class MediaMismatchError extends HttpError {
  constructor(public printer: Printer, public loaded: LabelSize | null, public requested: LabelSize) {
    super(409, `Printer "${printer.name}" has ${loaded?.name ?? 'unknown'} media loaded but the label needs ${requested.name}`, 'media_mismatch', { printer, loaded, requested });
  }
}

export interface PrintRequest {
  targets: Array<{ kind: LabelKind; id: string }>;
  printer_id?: string | null;
  size_id?: string | null;
  copies?: number;
  confirm_mismatch?: boolean;
}
export interface PrintProgress { event: 'start' | 'batch' | 'progress' | 'done' | 'error'; data: Record<string, unknown> }
export interface PrintResult {
  job_ids: string[];
  printer: Printer;
  media_mismatch: boolean;
  sent: number;
  failed: number;
  total: number;
  batches: number;
  error?: string;
}

export const BATCH_SIZE = 50;

function sizeById(ctx: Ctx, id: string | null): LabelSize | null {
  return id ? (one<LabelSize>(ctx.db, 'SELECT * FROM label_sizes WHERE id = ?', id) ?? null) : null;
}

/**
 * Does the printer's loaded media fit `size`? Sizes match by physical dots, not by id, so 4x6 and
 * 4x6 landscape (same roll, rotated content) both match a printer loaded with either.
 */
export function mediaMatches(ctx: Ctx, printer: Printer, size: LabelSize): boolean {
  if (!printer.loaded_label_size_id) return false;
  if (printer.loaded_label_size_id === size.id) return true;
  return sameMedia(sizeById(ctx, printer.loaded_label_size_id), size);
}

/** explicit → printer whose loaded media matches (by dots) → size's default printer → default printer (media_mismatch) */
export function selectPrinter(ctx: Ctx, printerId: string | null | undefined, size: LabelSize): { printer: Printer; mismatch: boolean } {
  const printers = listPrinters(ctx.db);
  if (!printers.length) throw new HttpError(400, 'No printers configured', 'no_printer');
  let printer: Printer | null = null;
  if (printerId) { printer = getPrinter(ctx.db, printerId); if (!printer) throw notFound('Printer not found'); }
  else printer = printers.find((p) => mediaMatches(ctx, p, size)) ?? (size.default_printer_id ? printers.find((p) => p.id === size.default_printer_id) : undefined) ?? printers.find((p) => p.is_default) ?? printers[0];
  const mismatch = !!printer.loaded_label_size_id && !mediaMatches(ctx, printer, size);
  return { printer, mismatch };
}

export function logJob(ctx: Ctx, j: Partial<PrintJob> & { target_kind: PrintJob['target_kind']; zpl: string }): string {
  const id = newId();
  run(ctx.db, 'INSERT INTO print_jobs (id, printer_id, target_kind, target_id, label_size_id, copies, zpl, status, error, created_at, sent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, j.printer_id ?? null, j.target_kind, j.target_id ?? null, j.label_size_id ?? null, j.copies ?? 1, j.zpl, j.status ?? 'queued', j.error ?? null, nowIso(), j.sent_at ?? null);
  return id;
}

export function listJobs(ctx: Ctx, limit = 50): PrintJob[] {
  // each job with the name and code of what it was for, so the list reads "US-B013 8L Works In Progress", not an id
  const rows = all<PrintJob & { item_name: string | null; item_code: string | null; box_name: string | null; box_code: string | null }>(ctx.db, `
    SELECT j.id, j.printer_id, j.target_kind, j.target_id, j.label_size_id, j.copies, j.status, j.error, j.created_at, j.sent_at, substr(j.zpl, 1, 200) AS zpl,
           i.name AS item_name, i.short_code AS item_code, c.name AS box_name, c.short_code AS box_code
    FROM print_jobs j
    LEFT JOIN items i ON j.target_kind = 'item' AND i.id = j.target_id
    LEFT JOIN containers c ON j.target_kind = 'container' AND c.id = j.target_id
    ORDER BY j.created_at DESC LIMIT ?`, limit);
  return rows.map(({ item_name, item_code, box_name, box_code, ...j }) => {
    const code = j.target_kind === 'item' ? item_code : j.target_kind === 'container' ? box_code : null;
    return { ...j, target_name: item_name ?? box_name ?? null, target_code: code && (j.target_kind === 'item' || j.target_kind === 'container') ? displayCode(j.target_kind, code) : null };
  });
}

/**
 * Build, lint, batch (50 labels per TCP connection) and send. Each target gets a print_jobs row,
 * label_printed_at and a label.printed event. `onProgress` feeds the SSE stream.
 */
export async function printTargets(ctx: Ctx, req: PrintRequest, onProgress?: (p: PrintProgress) => void): Promise<PrintResult> {
  if (!req.targets?.length) throw badRequest('targets is empty');
  const copies = Math.max(1, Math.min(99, Math.round(req.copies ?? 1)));
  // resolve sizes first so printer selection can use them
  const built = req.targets.map((t) => buildZplFor(ctx, t.kind, t.id, req.size_id ?? undefined, null, { copies }));
  const sizes = new Map(built.map((b) => [b.labelSize.id, b.labelSize]));
  const first = built[0].labelSize;
  const { printer, mismatch } = selectPrinter(ctx, req.printer_id, first);
  const loaded = sizeById(ctx, printer.loaded_label_size_id);
  const anyMismatch = mismatch || [...sizes.values()].some((s) => !!printer.loaded_label_size_id && !mediaMatches(ctx, printer, s));
  if (anyMismatch && !req.confirm_mismatch) throw new MediaMismatchError(printer, loaded, first);
  // re-emit with the chosen printer's darkness/speed/ascii settings and lint
  const labels = req.targets.map((t, i) => {
    const b = buildZplFor(ctx, t.kind, t.id, built[i].labelSize.id, printer, { copies });
    assertZplOk(b.zpl, b.labelSize);
    return { target: t, b };
  });
  const result: PrintResult = { job_ids: [], printer, media_mismatch: anyMismatch, sent: 0, failed: 0, total: labels.length, batches: Math.ceil(labels.length / BATCH_SIZE) };
  onProgress?.({ event: 'start', data: { total: labels.length, batches: result.batches, printer: printer.name, media_mismatch: anyMismatch } });
  for (let bi = 0; bi < labels.length; bi += BATCH_SIZE) {
    const batch = labels.slice(bi, bi + BATCH_SIZE);
    const zpl = batch.map((l) => l.b.zpl).join('');
    const ids = batch.map((l) => logJob(ctx, { printer_id: printer.id, target_kind: l.target.kind, target_id: l.b.fields.kind === 'item' ? l.target.id : l.target.id, label_size_id: l.b.labelSize.id, copies, zpl: l.b.zpl, status: 'queued' }));
    result.job_ids.push(...ids);
    try {
      const r = await sendZpl(printer.host, printer.port, zpl);
      const now = nowIso();
      const tx = ctx.db.transaction(() => {
        for (let i = 0; i < batch.length; i++) {
          const l = batch[i];
          run(ctx.db, "UPDATE print_jobs SET status = 'sent', sent_at = ? WHERE id = ?", now, ids[i]);
          const table = l.target.kind === 'item' ? 'items' : 'containers';
          const realId = one<{ id: string }>(ctx.db, `SELECT id FROM ${table} WHERE id = ? OR short_code = ?`, l.target.id, l.target.id)?.id ?? l.target.id;
          run(ctx.db, `UPDATE ${table} SET label_printed_at = ? WHERE id = ?`, now, realId);
          if (table === 'containers') run(ctx.db, "UPDATE containers SET extra = json_remove(extra, '$.label_was') WHERE id = ?", realId); // the label for an earlier code is no longer the one on it
          logEvent(ctx.db, 'label.printed', l.target.kind, realId, { printer_id: printer.id, printer: printer.name, size: l.b.labelSize.name, design: l.b.design.id, copies, job_id: ids[i] });
        }
      });
      tx();
      recordPrinterResult(ctx.db, printer.id, true);
      result.sent += batch.length;
      onProgress?.({ event: 'batch', data: { batch: Math.floor(bi / BATCH_SIZE) + 1, sent: result.sent, total: labels.length, bytes: r.bytes, ms: r.ms } });
    } catch (err: any) {
      const msg = err?.message ?? String(err);
      for (const id of ids) run(ctx.db, "UPDATE print_jobs SET status = 'failed', error = ? WHERE id = ?", msg, id);
      recordPrinterResult(ctx.db, printer.id, false, msg);
      result.failed += batch.length;
      result.error = msg;
      onProgress?.({ event: 'error', data: { batch: Math.floor(bi / BATCH_SIZE) + 1, error: msg, sent: result.sent, failed: result.failed, total: labels.length } });
      break; // the printer is down: don't hammer it with the remaining batches
    }
  }
  onProgress?.({ event: 'done', data: { sent: result.sent, failed: result.failed, total: result.total, job_ids: result.job_ids } });
  return result;
}

/** Send arbitrary ZPL (test sheet, raw debugging). Logged as a 'test' job. */
export async function printRaw(ctx: Ctx, printer: Printer, zpl: string, targetKind: PrintJob['target_kind'] = 'test', labelSizeId: string | null = null): Promise<{ job_id: string; bytes: number; ms: number }> {
  if (!/\^XA[\s\S]*\^XZ/.test(zpl)) throw badRequest('ZPL must contain ^XA ... ^XZ');
  if (/\^GF|~DG/.test(zpl)) throw badRequest('Bitmaps (^GF/~DG) are not allowed');
  const jobId = logJob(ctx, { printer_id: printer.id, target_kind: targetKind, label_size_id: labelSizeId, zpl, status: 'queued' });
  try {
    const r = await sendZpl(printer.host, printer.port, zpl);
    run(ctx.db, "UPDATE print_jobs SET status = 'sent', sent_at = ? WHERE id = ?", nowIso(), jobId);
    recordPrinterResult(ctx.db, printer.id, true);
    return { job_id: jobId, bytes: r.bytes, ms: r.ms };
  } catch (err: any) {
    const msg = err?.message ?? String(err);
    run(ctx.db, "UPDATE print_jobs SET status = 'failed', error = ? WHERE id = ?", msg, jobId);
    recordPrinterResult(ctx.db, printer.id, false, msg);
    throw new HttpError(502, msg, 'printer_unreachable', { job_id: jobId });
  }
}

/* ---------- status ---------- */

export interface HostStatus {
  paper_out: boolean; paused: boolean; head_up: boolean; ribbon_out: boolean; buffer_full: boolean; partial_format: boolean;
  under_temp: boolean; over_temp: boolean; thermal_transfer: boolean; labels_remaining: number; formats_in_buffer: number; label_length: number; raw: string[];
}

/** Parse the three ~HS strings (ZPL II guide, ~HS Host Status Return). Returns null when it does not look like one. */
export function parseHostStatus(text: string): HostStatus | null {
  const strings = [...text.matchAll(/\x02([^\x03]*)\x03/g)].map((m) => m[1].trim());
  if (strings.length < 2) return null;
  const s1 = strings[0].split(','), s2 = strings[1].split(',');
  if (s1.length < 12 || s2.length < 10) return null;
  const b = (v: string | undefined) => v === '1';
  return {
    paper_out: b(s1[1]), paused: b(s1[2]), label_length: parseInt(s1[3], 10) || 0, formats_in_buffer: parseInt(s1[4], 10) || 0, buffer_full: b(s1[5]), partial_format: b(s1[7]),
    under_temp: b(s1[10]), over_temp: b(s1[11]), head_up: b(s2[2]), ribbon_out: b(s2[3]), thermal_transfer: b(s2[4]), labels_remaining: parseInt(s2[8], 10) || 0, raw: strings,
  };
}

export interface PrinterStatus { printer_id: string; host: string; port: number; reachable: boolean; latency_ms: number | null; host_status: HostStatus | null; error: string | null; checked_at: string }

/** TCP connect probe; then ~HS and parse the reply if the printer answers within `replyMs`. */
export function printerStatus(ctx: Ctx, printer: Printer, opts: { connectTimeoutMs?: number; replyMs?: number } = {}): Promise<PrinterStatus> {
  const connectTimeoutMs = opts.connectTimeoutMs ?? 5000, replyMs = opts.replyMs ?? 2000;
  return new Promise((resolve) => {
    const started = Date.now();
    const sock = new net.Socket();
    let latency: number | null = null, buf = '', done = false;
    const finish = (reachable: boolean, error: string | null) => {
      if (done) return; done = true;
      sock.destroy();
      const hs = buf ? parseHostStatus(buf) : null;
      recordPrinterResult(ctx.db, printer.id, reachable, error ?? undefined);
      resolve({ printer_id: printer.id, host: printer.host, port: printer.port, reachable, latency_ms: latency, host_status: hs, error, checked_at: nowIso() });
    };
    sock.setTimeout(connectTimeoutMs, () => finish(latency !== null, latency !== null ? null : 'connect timeout'));
    sock.once('error', (e) => finish(latency !== null, latency !== null ? null : e.message));
    sock.on('data', (d) => { buf += d.toString('latin1'); if ((buf.match(/\x03/g) ?? []).length >= 3) finish(true, null); });
    sock.once('close', () => finish(latency !== null, latency !== null ? null : 'closed'));
    sock.connect(printer.port, printer.host, () => {
      latency = Date.now() - started;
      sock.setTimeout(replyMs, () => finish(true, null));
      sock.write('~HS');
    });
  });
}
