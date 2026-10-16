import { z } from 'zod';
import type { Plugin } from './_util.js';
import { badRequest } from '../lib/errors.js';
import { configuredProviders, identifyImage } from '../ai/index.js';

const jsonBody = z.object({ image_base64: z.string().min(1), provider: z.string().nullable().optional(), hint: z.string().nullable().optional() }).loose();

export const identifyRoutes: Plugin = async (app, { ctx }) => {
  app.post('/api/identify', async (req) => {
    let buf: Buffer | null = null;
    let provider: string | null = null;
    let hint: string | null = null;
    if (req.isMultipart()) {
      for await (const part of req.parts()) {
        if (part.type === 'file') { if (!buf) buf = await part.toBuffer(); }
        else if (part.fieldname === 'provider') provider = String(part.value ?? '') || null;
        else if (part.fieldname === 'hint') hint = String(part.value ?? '') || null;
      }
    } else if (Buffer.isBuffer(req.body)) {
      buf = req.body;
    } else if (req.body && typeof (req.body as any).image_base64 === 'string') {
      const b = jsonBody.parse(req.body);
      buf = Buffer.from(b.image_base64.replace(/^data:[^;]+;base64,/, ''), 'base64');
      provider = b.provider ?? null; hint = b.hint ?? null;
    }
    if (!buf || !buf.length) throw badRequest('no image provided (multipart field "image" or JSON image_base64)');
    return identifyImage(ctx, buf, { provider, hint });
  });

  app.get('/api/identify/providers', async () => ({ configured: configuredProviders(ctx) }));
};
