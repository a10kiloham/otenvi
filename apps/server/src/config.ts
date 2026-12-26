import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';

export interface Config {
  port: number;
  host: string;
  dataDir: string;
  dbPath: string;
  publicUrl: string;
  secret: string;
  logLevel: string;
  webDist: string | null;
  env: 'development' | 'production' | 'test';
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const env = (process.env.NODE_ENV as Config['env']) || 'development';
  const dataDir = overrides.dataDir ?? process.env.DATA_DIR ?? (env === 'production' ? '/data' : path.resolve(process.cwd(), '../../data'));
  fs.mkdirSync(dataDir, { recursive: true });
  for (const sub of ['images', 'photos', 'thumbs', 'imgcache', 'previews', 'backups', 'tmp', 'identify']) fs.mkdirSync(path.join(dataDir, sub), { recursive: true });
  let secret = overrides.secret ?? process.env.INVENTORY_SECRET ?? '';
  if (!secret) {
    // No secret given: make one on first start and keep it in the data directory, so a plain
    // `docker compose up` works. Setting INVENTORY_SECRET keeps the secret out of the data directory
    // (and so out of any copy of it), which is the better arrangement.
    const kept = path.join(dataDir, env === 'production' ? '.secret' : '.dev-secret');
    if (fs.existsSync(kept)) secret = fs.readFileSync(kept, 'utf8').trim();
    if (!secret) {
      secret = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(kept, secret, { mode: 0o600 });
    }
  }
  const candidates = [path.resolve(process.cwd(), 'web'), path.resolve(process.cwd(), '../web/dist'), path.resolve(process.cwd(), 'apps/web/dist'), '/app/web'];
  const webDist = overrides.webDist ?? candidates.find((p) => fs.existsSync(path.join(p, 'index.html'))) ?? null;
  return {
    port: overrides.port ?? parseInt(process.env.PORT ?? '4949', 10),
    host: overrides.host ?? process.env.HOST ?? '0.0.0.0',
    dataDir,
    dbPath: overrides.dbPath ?? path.join(dataDir, 'inventory.db'),
    publicUrl: (overrides.publicUrl ?? process.env.PUBLIC_URL ?? `http://localhost:${overrides.port ?? parseInt(process.env.PORT ?? '4949', 10)}`).replace(/\/+$/, ''),
    secret,
    logLevel: overrides.logLevel ?? process.env.LOG_LEVEL ?? 'info',
    webDist,
    env,
  };
}
