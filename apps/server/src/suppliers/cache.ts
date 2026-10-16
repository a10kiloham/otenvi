/**
 * Response cache in `supplier_cache`. Keyed by sha1(supplier|type|normalised query). Positive
 * results live 30 days, empty results 24 h. `fresh` bypasses reads (the write still happens).
 */
import { createHash } from 'node:crypto';
import type { DB } from '../db/index.js';
import { one, run } from '../db/index.js';
import { nowIso } from '../lib/time.js';

export const POSITIVE_TTL_MS = 30 * 24 * 3600 * 1000;
export const NEGATIVE_TTL_MS = 24 * 3600 * 1000;

export function cacheKey(supplier: string, type: string, query: string): string {
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
  return createHash('sha1').update(`${supplier}|${type}|${q}`).digest('hex');
}

export function isEmptyResult(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === 'object') return Object.keys(v as object).length === 0;
  return false;
}

export interface CacheOpts { fresh?: boolean; positiveTtlMs?: number; negativeTtlMs?: number }

export async function cached<T>(db: DB, supplier: string, type: string, query: string, producer: () => Promise<T>, opts: CacheOpts = {}): Promise<T> {
  const key = cacheKey(supplier, type, query);
  if (!opts.fresh) {
    const row = one<{ payload: string; expires_at: string }>(db, 'SELECT payload, expires_at FROM supplier_cache WHERE key = ?', key);
    if (row && new Date(row.expires_at).getTime() > Date.now()) {
      try { return JSON.parse(row.payload) as T; } catch { /* fall through and refetch */ }
    }
  }
  const value = await producer();
  const ttl = isEmptyResult(value) ? (opts.negativeTtlMs ?? NEGATIVE_TTL_MS) : (opts.positiveTtlMs ?? POSITIVE_TTL_MS);
  const now = Date.now();
  run(db, 'INSERT OR REPLACE INTO supplier_cache (key, supplier, payload, fetched_at, expires_at) VALUES (?, ?, ?, ?, ?)', key, supplier, JSON.stringify(value ?? null), nowIso(), new Date(now + ttl).toISOString());
  return value;
}

export function purgeExpired(db: DB): number {
  return run(db, 'DELETE FROM supplier_cache WHERE expires_at < ?', nowIso()).changes;
}
