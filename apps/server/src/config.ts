import path from 'node:path';
import fs from 'node:fs';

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
    if (env === 'production') throw new Error('INVENTORY_SECRET is required (run scripts/gen-env.sh)');
    // dev convenience: persist a generated secret in the data dir so restarts keep working
    const devSecretPath = path.join(dataDir, '.dev-secret');
    if (fs.existsSync(devSecretPath)) secret = fs.readFileSync(devSecretPath, 'utf8').trim();
    else {
      secret = [...Array(64)].map(() => Math.floor(Math.random() * 16).toString(16)).join('');
      fs.writeFileSync(devSecretPath, secret, { mode: 0o600 });
    }
  }
  const candidates = [path.resolve(process.cwd(), 'web'), path.resolve(process.cwd(), '../web/dist'), path.resolve(process.cwd(), 'apps/web/dist'), '/app/web'];
  const webDist = overrides.webDist ?? candidates.find((p) => fs.existsSync(path.join(p, 'index.html'))) ?? null;
  return {
    port: overrides.port ?? parseInt(process.env.PORT ?? '4949', 10),
    host: overrides.host ?? process.env.HOST ?? '0.0.0.0',
    dataDir,
    dbPath: overrides.dbPath ?? path.join(dataDir, 'inventory.db'),
    publicUrl: (overrides.publicUrl ?? process.env.PUBLIC_URL ?? 'https://otenvi.example.com').replace(/\/+$/, ''),
    secret,
    logLevel: overrides.logLevel ?? process.env.LOG_LEVEL ?? 'info',
    webDist,
    env,
  };
}
