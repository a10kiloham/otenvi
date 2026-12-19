/**
 * Database backups: a consistent snapshot of the SQLite file (taken with SQLite's online backup, so
 * the server keeps running), gzipped into the backup directory. A scheduler takes one every 24 hours
 * while `backup_enabled` is on, and old ones are thinned out grandfather-father-son style: every
 * backup of the last 7 days, then one per week for 5 weeks, then one per month up to 1 year.
 * The directory is `<data>/backups` unless BACKUP_DIR points somewhere else (another disk, a NAS mount).
 * Photos and images are plain files under the data directory and are not inside the snapshot. They are
 * mirrored beside it, in `<backup dir>/files`: each run compares the two folders by name, size and
 * time, copies what is new or changed and removes what was deleted, so a run with nothing new only
 * lists two folders. The mirror runs with every backup and on every scheduler tick in between.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createGzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import type { Ctx } from '../context.js';
import { getSetting } from './settings.js';

const NAME = /^inventory-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.db\.gz$/;
const DAY = 86_400_000;
export const BACKUP_EVERY_MS = DAY;

export interface BackupInfo { name: string; at: string; size: number }

export function backupDir(ctx: Ctx): string {
  const dir = process.env.BACKUP_DIR && ctx.config.env !== 'test' ? process.env.BACKUP_DIR : path.join(ctx.config.dataDir, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function timeOf(name: string): number | null {
  const m = NAME.exec(name);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : null;
}

export function isBackupName(name: string): boolean { return NAME.test(name); }

export function listBackups(ctx: Ctx): BackupInfo[] {
  const dir = backupDir(ctx);
  const out: BackupInfo[] = [];
  for (const name of fs.readdirSync(dir)) {
    const t = timeOf(name);
    if (t === null) continue;
    out.push({ name, at: new Date(t).toISOString(), size: fs.statSync(path.join(dir, name)).size });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/**
 * Which backups to delete. Kept: everything from the last 7 days; the newest of each week for the 5
 * weeks before that; the newest of each calendar month after that; nothing older than 366 days.
 */
export function backupsToDelete(names: string[], now: number): string[] {
  const del: string[] = [];
  const seen = new Set<string>();
  const sorted = names.map((n) => ({ n, t: timeOf(n) })).filter((x): x is { n: string; t: number } => x.t !== null).sort((a, b) => b.t - a.t);
  for (const { n, t } of sorted) {
    const age = now - t;
    if (age <= 7 * DAY) continue;
    if (age > 366 * DAY) { del.push(n); continue; }
    const d = new Date(t);
    const bucket = age <= 42 * DAY ? `w${Math.floor(t / (7 * DAY))}` : `m${d.getUTCFullYear()}-${d.getUTCMonth()}`;
    if (seen.has(bucket)) del.push(n); else seen.add(bucket); // newest first, so the first one seen is the keeper
  }
  return del;
}

/** The folders of plain files (under the data directory) that are mirrored into `<backup dir>/files`. */
const MIRRORED = ['photos', 'images'] as const;
const STATE = '.mirror.json';
export interface FilesMirror { at: string; files: number; size: number; added: number; removed: number }

function walk(dir: string, rel = ''): Array<{ rel: string; size: number; mtimeMs: number }> {
  const out: Array<{ rel: string; size: number; mtimeMs: number }> = [];
  let names: fs.Dirent[];
  try { names = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return out; }
  for (const d of names) {
    const r = rel ? `${rel}/${d.name}` : d.name;
    if (d.isDirectory()) out.push(...walk(dir, r));
    else if (d.isFile() && !d.name.startsWith('.')) { const st = fs.statSync(path.join(dir, r)); out.push({ rel: r, size: st.size, mtimeMs: st.mtimeMs }); }
  }
  return out;
}

/**
 * Make `<backup dir>/files/{photos,images}` equal to the folders in the data directory: copy files
 * that are new or changed (other size, or newer), remove files that are gone. Returns what it did.
 */
export function mirrorFiles(ctx: Ctx, now = Date.now()): FilesMirror {
  const root = path.join(backupDir(ctx), 'files');
  const done: FilesMirror = { at: new Date(now).toISOString(), files: 0, size: 0, added: 0, removed: 0 };
  for (const sub of MIRRORED) {
    const src = path.join(ctx.config.dataDir, sub);
    const dst = path.join(root, sub);
    fs.mkdirSync(dst, { recursive: true });
    const have = new Map(walk(dst).map((f) => [f.rel, f]));
    for (const f of walk(src)) {
      const old = have.get(f.rel);
      have.delete(f.rel);
      done.files++; done.size += f.size;
      if (old && old.size === f.size && old.mtimeMs >= f.mtimeMs - 1) continue;
      const to = path.join(dst, f.rel);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(path.join(src, f.rel), to + '.part', fs.constants.COPYFILE_FICLONE); // a reflink where the disk can, so no second copy of the bytes
      fs.utimesSync(to + '.part', new Date(now), new Date(f.mtimeMs));
      fs.renameSync(to + '.part', to);
      done.added++;
    }
    for (const gone of have.keys()) { fs.rmSync(path.join(dst, gone), { force: true }); done.removed++; }
  }
  fs.writeFileSync(path.join(root, STATE), JSON.stringify(done));
  return done;
}

/** What the last mirror run found, or null when none has run yet. */
export function mirrorState(ctx: Ctx): FilesMirror | null {
  try { return JSON.parse(fs.readFileSync(path.join(backupDir(ctx), 'files', STATE), 'utf8')) as FilesMirror; } catch { return null; }
}

let running: Promise<BackupInfo> | null = null;

/** Take a backup now and thin out old ones. Concurrent callers share one run. */
export function runBackup(ctx: Ctx, now = Date.now()): Promise<BackupInfo> {
  running ??= (async () => {
    const dir = backupDir(ctx);
    const stamp = new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const name = `inventory-${stamp}.db.gz`;
    const tmp = path.join(dir, `.tmp-${stamp}.db`);
    try {
      await ctx.db.backup(tmp);
      await pipeline(fs.createReadStream(tmp), createGzip({ level: 6 }), fs.createWriteStream(path.join(dir, name + '.part')));
      fs.renameSync(path.join(dir, name + '.part'), path.join(dir, name));
    } finally { fs.rmSync(tmp, { force: true }); fs.rmSync(path.join(dir, name + '.part'), { force: true }); }
    for (const old of backupsToDelete(fs.readdirSync(dir), now)) fs.rmSync(path.join(dir, old), { force: true });
    try { mirrorFiles(ctx, now); } catch (e) { ctx.log.error({ err: (e as Error).message }, 'photo mirror failed'); } // the snapshot is written either way
    return { name, at: new Date(timeOf(name)!).toISOString(), size: fs.statSync(path.join(dir, name)).size };
  })().finally(() => { running = null; });
  return running;
}

export function backupEnabled(ctx: Ctx): boolean { const v = getSetting(ctx, 'backup_enabled'); return v === '1' || v === 'true'; }

export function backupStatus(ctx: Ctx) {
  const backups = listBackups(ctx);
  const enabled = backupEnabled(ctx);
  const last = backups[0]?.at ?? null;
  return { enabled, dir: backupDir(ctx), every_hours: 24, retention: 'all for 7 days, weekly for 5 weeks, monthly up to 1 year', last, next: enabled ? new Date(last ? Date.parse(last) + BACKUP_EVERY_MS : Date.now()).toISOString() : null, total_size: backups.reduce((n, b) => n + b.size, 0), backups, files: mirrorState(ctx), files_dir: path.join(backupDir(ctx), 'files') };
}

/** One scheduler tick: back up when enabled and the newest backup is 24 hours old (or there is none). */
export async function backupIfDue(ctx: Ctx, now = Date.now()): Promise<BackupInfo | null> {
  if (!backupEnabled(ctx)) return null;
  const last = listBackups(ctx)[0];
  if (last && now - Date.parse(last.at) < BACKUP_EVERY_MS) return null;
  return runBackup(ctx, now);
}

/** Scheduler for the running server (not started in tests). Returns a stop function. */
export function startBackupScheduler(ctx: Ctx, everyMs = 10 * 60_000): () => void {
  const tick = () => {
    void backupIfDue(ctx).then((b) => {
      if (b) return ctx.log.info({ backup: b.name, size: b.size }, 'backup written');
      // between two snapshots: keep the copy of the photos current (a backup run has just done it)
      if (backupEnabled(ctx)) { const m = mirrorFiles(ctx); if (m.added || m.removed) ctx.log.info({ added: m.added, removed: m.removed, files: m.files }, 'photos mirrored'); }
    }).catch((e) => ctx.log.error({ err: (e as Error).message }, 'backup failed'));
  };
  const first = setTimeout(tick, 60_000); first.unref?.();
  const timer = setInterval(tick, everyMs); timer.unref?.();
  return () => { clearTimeout(first); clearInterval(timer); };
}
