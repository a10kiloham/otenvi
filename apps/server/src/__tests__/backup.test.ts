import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testApp } from './helpers.js';
import { backupDir, backupIfDue, backupsToDelete } from '../services/backup.js';

let t: Awaited<ReturnType<typeof testApp>>;
beforeAll(async () => { t = await testApp(); });
afterAll(async () => { await t.close(); });

const DAY = 86_400_000;
const name = (ms: number) => `inventory-${new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}.db.gz`;

describe('backups', () => {
  it('rotation keeps a week of dailies, then weeklies, then monthlies up to a year', () => {
    const now = Date.UTC(2026, 10, 15, 3);
    const names = Array.from({ length: 500 }, (_, i) => name(now - i * DAY));
    const del = new Set(backupsToDelete(names, now));
    const kept = names.filter((n) => !del.has(n));
    for (let i = 0; i <= 7; i++) expect(kept).toContain(name(now - i * DAY));
    expect(kept.length).toBeGreaterThanOrEqual(8 + 4 + 10);
    expect(kept.length).toBeLessThanOrEqual(8 + 6 + 12);
    expect(kept.every((n) => !names.slice(367).includes(n))).toBe(true);
    expect(backupsToDelete(['notes.txt', name(now)], now)).toEqual([]);
  });
  it('writes a restorable snapshot on demand, lists and downloads it, and runs daily only when due', async () => {
    await t.api('POST', '/api/items', { name: 'Backed up thing' });
    const r = await t.api('POST', '/api/backups');
    expect(r.status).toBe(200);
    expect(r.body.backups).toHaveLength(1);
    const file = path.join(backupDir(t.ctx), r.body.backup.name);
    const raw = gunzipSync(fs.readFileSync(file));
    expect(raw.subarray(0, 15).toString()).toBe('SQLite format 3');
    expect(raw.includes(Buffer.from('Backed up thing'))).toBe(true);
    expect((await t.app.inject({ method: 'GET', url: `/api/backups/${r.body.backup.name}` })).statusCode).toBe(200);
    expect((await t.api('GET', '/api/backups/..%2Ftest.db')).status).toBe(404);
    expect(await backupIfDue(t.ctx)).toBeNull(); // one exists and is fresh
    expect((await backupIfDue(t.ctx, Date.now() + DAY + 1000))?.name).toBeTruthy();
    await t.api('PATCH', '/api/settings', { backup_enabled: '0' });
    expect(await backupIfDue(t.ctx, Date.now() + 3 * DAY)).toBeNull();
  });
});

describe('places have no label', () => {
  it('keeps buildings and rooms out of the print queue and marks them has_label false', async () => {
    const b = (await t.api('POST', '/api/containers', { name: 'House', kind: 'building' })).body;
    const box = (await t.api('POST', '/api/containers', { name: 'Queue box', kind: 'box', parent_id: b.id })).body;
    const ids = (await t.api('GET', '/api/print/queue')).body.groups.flatMap((g: any) => g.containers).map((c: any) => c.id);
    expect(ids).toContain(box.id);
    expect(ids).not.toContain(b.id);
    expect((await t.api('GET', `/api/containers/${b.id}`)).body.has_label).toBe(false);
    expect((await t.api('GET', `/api/containers/${box.id}`)).body.has_label).toBe(true);
  });
});
