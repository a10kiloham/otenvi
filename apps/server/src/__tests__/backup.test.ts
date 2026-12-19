import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testApp } from './helpers.js';
import { backupDir, backupIfDue, backupsToDelete, mirrorFiles } from '../services/backup.js';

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

describe('photos in the backup', () => {
  it('copies new photos, leaves unchanged ones alone and removes deleted ones', async () => {
    const photos = path.join(t.ctx.config.dataDir, 'photos');
    const copy = path.join(backupDir(t.ctx), 'files', 'photos');
    fs.writeFileSync(path.join(photos, 'a.jpg'), 'aaaa');
    fs.writeFileSync(path.join(photos, 'b.jpg'), 'bb');
    const first = mirrorFiles(t.ctx);
    expect(first).toMatchObject({ files: 2, size: 6, added: 2, removed: 0 });
    expect(fs.readFileSync(path.join(copy, 'a.jpg'), 'utf8')).toBe('aaaa');
    expect(mirrorFiles(t.ctx)).toMatchObject({ files: 2, added: 0, removed: 0 });
    fs.rmSync(path.join(photos, 'a.jpg'));
    fs.writeFileSync(path.join(photos, 'b.jpg'), 'changed');
    fs.writeFileSync(path.join(photos, 'c.jpg'), 'c');
    expect(mirrorFiles(t.ctx)).toMatchObject({ files: 2, added: 2, removed: 1 });
    expect(fs.readdirSync(copy).sort()).toEqual(['b.jpg', 'c.jpg']);
    expect(fs.readFileSync(path.join(copy, 'b.jpg'), 'utf8')).toBe('changed');
    // "Back up now" brings the copy up to date as well and reports it
    fs.writeFileSync(path.join(photos, 'd.jpg'), 'dd');
    const r = await t.api('POST', '/api/backups');
    expect(r.body.files).toMatchObject({ files: 3, added: 1, removed: 0 });
    expect(fs.existsSync(path.join(copy, 'd.jpg'))).toBe(true);
  });
});

describe('label gallery', () => {
  it('draws every offered size with the design it prints with', async () => {
    const d = (await t.api('GET', '/api/labels/designs')).body;
    expect(d.samples.length).toBeGreaterThanOrEqual(4);
    for (const x of d.samples) {
      const r = await t.app.inject({ method: 'GET', url: `/api/labels/designs/${x.design}.svg?size=${x.size_id}` });
      expect(r.statusCode).toBe(200);
      expect(r.headers['content-type']).toContain('image/svg+xml');
      expect(r.body).toContain('SMD');
    }
    expect((await t.app.inject({ method: 'GET', url: '/api/labels/designs/item-1x0.5.svg?size=ls_1x05' })).statusCode).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: '/api/labels/designs/nope.svg?size=ls_3x3' })).statusCode).toBe(404);
    expect((await t.app.inject({ method: 'GET', url: '/api/labels/designs/container-3x3.svg' })).statusCode).toBe(400);
  });
});

describe('places have no label', () => {
  it('keeps buildings and rooms out of the print queue and marks them has_label false', async () => {
    const b = (await t.api('POST', '/api/containers', { name: 'House', kind: 'building' })).body;
    const box = (await t.api('POST', '/api/containers', { name: 'Queue box', kind: 'box', parent_id: b.id })).body;
    const ids = (await t.api('GET', '/api/print/queue')).body.groups.flatMap((g: any) => g.containers).map((c: any) => c.id);
    expect(ids).toContain(box.id);
    // `all=1` lists every container that takes a label, printed or not, with when it was printed
    t.ctx.db.prepare("UPDATE containers SET label_printed_at = '2026-01-02T03:04:05.000Z' WHERE id = ?").run(box.id);
    const unprinted = (await t.api('GET', '/api/print/queue')).body.groups.flatMap((g: any) => g.containers).map((c: any) => c.id);
    expect(unprinted).not.toContain(box.id);
    const every = (await t.api('GET', '/api/print/queue?all=1')).body.groups.flatMap((g: any) => g.containers);
    expect(every.find((c: any) => c.id === box.id)?.label_printed_at).toBe('2026-01-02T03:04:05.000Z');
    expect(every.map((c: any) => c.id)).not.toContain(b.id);
    t.ctx.db.prepare('UPDATE containers SET label_printed_at = NULL WHERE id = ?').run(box.id);
    expect(ids).not.toContain(b.id);
    expect((await t.api('GET', `/api/containers/${b.id}`)).body.has_label).toBe(false);
    expect((await t.api('GET', `/api/containers/${box.id}`)).body.has_label).toBe(true);
  });
});
