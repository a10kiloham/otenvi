import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../app.js';

export async function testApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-test-'));
  process.env.NODE_ENV = 'test';
  const { app, ctx } = await buildApp({ dataDir: dir, dbPath: path.join(dir, 'test.db'), secret: 'a'.repeat(64), env: 'test', webDist: null, logLevel: 'silent' });
  await app.ready();
  const close = async () => { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); };
  const api = async (method: string, url: string, body?: unknown) => {
    const res = await app.inject({ method: method as any, url, payload: body as any });
    let json: any = null;
    try { json = res.json(); } catch { json = res.body; }
    return { status: res.statusCode, body: json };
  };
  return { app, ctx, api, close };
}
