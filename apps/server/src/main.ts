import { buildApp } from './app.js';

const { app, ctx } = await buildApp();
try {
  await app.listen({ port: ctx.config.port, host: ctx.config.host });
  app.log.info({ dataDir: ctx.config.dataDir, publicUrl: ctx.config.publicUrl, web: ctx.config.webDist ?? '(not built)' }, 'Workshop Inventory ready');
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { app.close().then(() => process.exit(0)); });
