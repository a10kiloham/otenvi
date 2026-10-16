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
