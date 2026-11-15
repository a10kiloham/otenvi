import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import path from 'node:path';
import fs from 'node:fs';
import { ZodError } from 'zod';
import { loadConfig, type Config } from './config.js';
import { openDb } from './db/index.js';
import { SecretBox } from './lib/crypto.js';
import { HttpError } from './lib/errors.js';
import type { Ctx } from './context.js';
import { seedBase } from './services/seed.js';
import { coreRoutes } from './routes/core.js';
import { itemRoutes } from './routes/items.js';
import { containerRoutes } from './routes/containers.js';
import { taxonomyRoutes } from './routes/taxonomy.js';
import { settingsRoutes } from './routes/settings.js';
import { ioRoutes } from './routes/io.js';
import { labelRoutes } from './routes/labels.js';
import { lookupRoutes } from './routes/lookup.js';
import { identifyRoutes } from './routes/identify.js';
import { photoRoutes } from './routes/photos.js';

export async function buildApp(overrides: Partial<Config> = {}) {
  const config = loadConfig(overrides);
  const app = Fastify({
    logger: config.env === 'test' ? false : { level: config.logLevel, transport: config.env === 'development' ? { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' } } : undefined, redact: ['req.headers.authorization', 'req.headers.cookie'] },
    bodyLimit: 25 * 1024 * 1024,
    trustProxy: true,
    disableRequestLogging: config.env !== 'development',
  });
  const db = openDb(config.dbPath);
  const ctx: Ctx = { db, config, secrets: new SecretBox(config.secret), log: app.log };
  app.decorate('ctx', ctx);
  seedBase(ctx);

  await app.register(cors, { origin: '*', methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'] });
  await app.register(multipart, { limits: { fileSize: 25 * 1024 * 1024, files: 2 } });

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message, code: err.code, details: err.details });
    if (err instanceof ZodError) return reply.status(400).send({ error: 'Validation failed', code: 'validation', details: err.issues });
    if (err.validation) return reply.status(400).send({ error: err.message, code: 'validation' });
    if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ error: err.message, code: err.code ?? 'error' });
    req.log.error({ err }, 'unhandled error');
    return reply.status(500).send({ error: err.message ?? 'Internal error', code: 'internal' });
  });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'Not found', code: 'not_found' });
    if (config.webDist) return reply.type('text/html').send(fs.readFileSync(path.join(config.webDist, 'index.html')));
    return reply.status(404).type('text/plain').send('Web UI not built. Run `pnpm --filter @inventory/web build` or `pnpm dev`.');
  });

  await app.register(coreRoutes, { ctx });
  await app.register(itemRoutes, { ctx });
  await app.register(containerRoutes, { ctx });
  await app.register(taxonomyRoutes, { ctx });
  await app.register(settingsRoutes, { ctx });
  await app.register(ioRoutes, { ctx });
  await app.register(labelRoutes, { ctx });
  await app.register(lookupRoutes, { ctx });
  await app.register(identifyRoutes, { ctx });
  await app.register(photoRoutes, { ctx });

  if (config.webDist) {
    await app.register(fastifyStatic, { root: config.webDist, prefix: '/', wildcard: true, index: ['index.html'], maxAge: '1h', immutable: false, setHeaders: (res, p) => { if (p.includes('/assets/')) res.setHeader('cache-control', 'public, max-age=31536000, immutable'); } });
  }

  app.addHook('onClose', async () => { db.close(); });
  return { app, ctx };
}

declare module 'fastify' {
  interface FastifyInstance { ctx: Ctx }
}
