import fs from 'node:fs';
import { loadConfig } from '../config.js';
const cfg = loadConfig();
for (const f of [cfg.dbPath, cfg.dbPath + '-wal', cfg.dbPath + '-shm']) if (fs.existsSync(f)) fs.rmSync(f);
for (const sub of ['images', 'thumbs', 'previews']) { const d = `${cfg.dataDir}/${sub}`; if (fs.existsSync(d)) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); } }
console.log('database reset:', cfg.dbPath);
