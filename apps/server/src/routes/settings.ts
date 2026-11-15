import fs from 'node:fs';
import path from 'node:path';
import { backupDir, backupStatus, isBackupName, runBackup } from '../services/backup.js';
import { z } from 'zod';
import type { Plugin } from './_util.js';
import { p, q, zStrN } from './_util.js';
import { deleteSetting, getSetting, listSettingsPublic, setSetting, SETTING_DEFS } from '../services/settings.js';
import { createPrinter, deletePrinter, getPrinter, listPrinters, updatePrinter } from '../services/printers.js';
import { deleteLabelSize, listLabelSizes, upsertLabelSize } from '../services/labelSizes.js';
import { notFound, badRequest } from '../lib/errors.js';
import { aiSpendSummary } from '../services/spend.js';

const printerBody = z.object({ name: z.string().optional(), host: z.string().optional(), port: z.coerce.number().optional(), dpi: z.coerce.number().optional(), loaded_label_size_id: zStrN, darkness: z.coerce.number().min(0).max(30).optional(), print_speed_ips: z.coerce.number().min(1).max(14).optional(), is_default: z.boolean().optional(), ascii_safe: z.boolean().optional(), extra: z.record(z.string(), z.unknown()).optional() }).loose();

export const settingsRoutes: Plugin = async (app, { ctx }) => {
  const { db } = ctx;

  app.get('/api/settings', async () => ({ settings: listSettingsPublic(ctx), defs: SETTING_DEFS.map(({ key, secret, group, label }) => ({ key, secret, group, label })), spend: aiSpendSummary(db) }));
  app.patch('/api/settings', async (req) => {
    const body = z.record(z.string(), z.string().nullable()).parse(req.body ?? {});
    for (const [k, v] of Object.entries(body)) {
      if (v === null || v === '') deleteSetting(ctx, k); else setSetting(ctx, k, v);
    }
    return { settings: listSettingsPublic(ctx) };
  });
  app.delete('/api/settings/:key', async (req) => { deleteSetting(ctx, p(req, 'key')); return { ok: true }; });

  app.post('/api/settings/test/:provider', async (req) => {
    const provider = p(req, 'provider');
    const t0 = Date.now();
    try {
      const ai = await import('../ai/index.js');
      if (ai.isProviderId(provider)) {
        const r = await ai.testProvider(ctx, provider);
        return { ok: true, ms: Date.now() - t0, ...r };
      }
      if (['digikey', 'mouser', 'octopart', 'lcsc', 'rs'].includes(provider)) {
        const { testSupplier } = await import('../suppliers/index.js');
        const r = await testSupplier(ctx, provider as any);
        return { ok: true, ms: Date.now() - t0, ...r };
      }
      if (provider === 'labelary') {
        const res = await fetch('https://api.labelary.com/v1/printers/12dpmm/labels/1x1/0/', { method: 'POST', body: '^XA^FO20,20^A0N,30,30^FDtest^FS^XZ', headers: { accept: 'image/png' }, signal: AbortSignal.timeout(8000) });
        return { ok: res.ok, ms: Date.now() - t0, status: res.status };
      }
      throw badRequest('unknown provider');
    } catch (e: any) {
      return { ok: false, ms: Date.now() - t0, error: e.message };
    }
  });

  app.get('/api/printers', async () => listPrinters(db));
  app.post('/api/printers', async (req, reply) => { reply.status(201); return createPrinter(db, printerBody.extend({ name: z.string().min(1), host: z.string().min(1) }).parse(req.body ?? {}) as any); });
  app.get('/api/printers/:id', async (req) => { const pr = getPrinter(db, p(req, 'id')); if (!pr) throw notFound('Printer not found'); return pr; });
  app.patch('/api/printers/:id', async (req) => updatePrinter(db, p(req, 'id'), printerBody.parse(req.body ?? {}) as any));
  app.delete('/api/printers/:id', async (req) => { deletePrinter(db, p(req, 'id')); return { ok: true }; });

  // ?offered=1 → only sizes not flagged hidden (what pickers show); the Settings tab lists everything
  app.get('/api/label-sizes', async (req) => { const { offered } = q(req); return listLabelSizes(db, { offered: offered === '1' || offered === 'true' }); });
  const sizeBody = { name: z.string().optional(), width_in: z.coerce.number().optional(), height_in: z.coerce.number().optional(), variant: z.string().optional(), default_printer_id: zStrN, sort_order: z.coerce.number().optional(), orientation: z.enum(['portrait', 'landscape']).optional(), hidden: z.union([z.boolean(), z.coerce.number()]).optional() };
  app.post('/api/label-sizes', async (req, reply) => { reply.status(201); return upsertLabelSize(db, z.object({ ...sizeBody, name: z.string(), width_in: z.coerce.number(), height_in: z.coerce.number() }).parse(req.body) as any); });
  app.patch('/api/label-sizes/:id', async (req) => {
    const cur = listLabelSizes(db).find((s) => s.id === p(req, 'id'));
    if (!cur) throw notFound('Label size not found');
    const b = z.object(sizeBody).parse(req.body ?? {});
    return upsertLabelSize(db, { ...cur, ...b } as any, cur.id);
  });
  app.delete('/api/label-sizes/:id', async (req) => { deleteLabelSize(db, p(req, 'id')); return { ok: true }; });

  app.get('/api/ai/spend', async () => aiSpendSummary(db));
  // model catalogue with prices for the Settings → AI autocomplete (OpenRouter needs no key; Anthropic/Google list with one)
  app.get('/api/ai/models/:provider', async (req) => {
    const provider = p(req, 'provider');
    const ai = await import('../ai/index.js');
    if (!ai.isProviderId(provider)) throw badRequest('unknown provider');
    const { listModels } = await import('../ai/models.js');
    return listModels(ctx, provider, ai.providerKey(ctx, provider));
  });
  void getSetting;

  /* ---------- backups ---------- */
  app.get('/api/backups', async () => backupStatus(ctx));
  app.post('/api/backups', async () => { const backup = await runBackup(ctx); return { backup, ...backupStatus(ctx) }; });
  app.get('/api/backups/:name', async (req, reply) => {
    const name = (req.params as { name: string }).name;
    const file = path.join(backupDir(ctx), name);
    if (!isBackupName(name) || !fs.existsSync(file)) throw notFound('Backup not found');
    reply.header('Content-Type', 'application/gzip').header('Content-Disposition', `attachment; filename="${name}"`);
    return reply.send(fs.createReadStream(file));
  });
};
