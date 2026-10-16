import type { FastifyBaseLogger } from 'fastify';
import type { DB } from './db/index.js';
import type { Config } from './config.js';
import type { SecretBox } from './lib/crypto.js';

export interface Ctx {
  db: DB;
  config: Config;
  secrets: SecretBox;
  log: FastifyBaseLogger;
}
