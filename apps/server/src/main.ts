import { buildApp } from './app.js';
import { startLabelSummarySweeper } from './services/labelSummary.js';
import { startBackupScheduler } from './services/backup.js';

const { app, ctx } = await buildApp();
try {
  await app.listen({ port: ctx.config.port, host: ctx.config.host });
  startBackupScheduler(ctx); // daily database backup with rotation (Settings → General)
  startLabelSummarySweeper(ctx); // rewrites container label contents text after contents change
  app.log.info({ dataDir: ctx.config.dataDir, publicUrl: ctx.config.publicUrl, web: ctx.config.webDist ?? '(not built)' }, 'Workshop Inventory ready');
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { app.close().then(() => process.exit(0)); });
