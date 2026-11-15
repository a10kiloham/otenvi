import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { Ctx } from '../context.js';
import { z } from 'zod';

export type Plugin = FastifyPluginAsync<{ ctx: Ctx }>;

export function p(req: FastifyRequest, key: string): string {
  return (req.params as Record<string, string>)[key];
}
export function q(req: FastifyRequest): Record<string, string | undefined> {
  return req.query as Record<string, string | undefined>;
}
export const zStrN = z.string().nullable().optional();
export const zNumN = z.number().nullable().optional();

/**
 * An uploaded image from any of the accepted shapes: multipart (first file; other parts as text fields),
 * a raw image body, or JSON `{ image_base64, ...fields }`.
 */
export async function readImageUpload(req: FastifyRequest): Promise<{ buf: Buffer | null; fields: Record<string, string> }> {
  const fields: Record<string, string> = {};
  let buf: Buffer | null = null;
  if ((req as any).isMultipart?.()) {
    for await (const part of (req as any).parts()) {
      if (part.type === 'file') { const b = await part.toBuffer(); if (!buf) buf = b; }
      else if (typeof part.value === 'string') fields[part.fieldname] = part.value;
    }
  } else if (Buffer.isBuffer(req.body)) buf = req.body as Buffer;
  else if (req.body && typeof req.body === 'object') {
    for (const [k, v] of Object.entries(req.body as Record<string, unknown>)) if (typeof v === 'string' && k !== 'image_base64') fields[k] = v;
    const b64 = (req.body as any).image_base64;
    if (typeof b64 === 'string') buf = Buffer.from(b64.replace(/^data:[^;]+;base64,/, ''), 'base64');
  }
  return { buf: buf && buf.length ? buf : null, fields };
}
