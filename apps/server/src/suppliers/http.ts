/**
 * HTTP layer for supplier scraping.
 *
 * `fetchImpersonated` shells out to a curl-impersonate binary (`curl_chrome116`, `curl_chrome*`)
 * when one is on PATH (the Docker image ships one) and otherwise falls back to Node `fetch` with a
 * realistic Chrome header set. Nothing here throws for HTTP-level failures: callers get a
 * `FetchResult` with `ok`, `blocked` (403/429/captcha/Cloudflare/Akamai challenge) and the body.
 *
 * `makeSupplierFetch` wraps it with a per-supplier queue (concurrency 1, >= 1.5 s spacing, 8 s
 * timeout) and marks the supplier's cooldown in `supplier_status` on a block.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Ctx } from '../context.js';
import { markCooldown, markError } from './status.js';
import type { AdapterId, SupplierFetch } from './types.js';

export interface FetchOptions {
  method?: 'GET' | 'POST' | 'PUT';
  headers?: Record<string, string>;
  body?: string | Buffer;
  timeoutMs?: number;
  /** skip the queue spacing (used for API-mode calls that are not rate-limited by bot protection) */
  noSpacing?: boolean;
}

export interface FetchResult {
  status: number;
  headers: Record<string, string>;
  body: string;
  buffer: Buffer;
  /** 2xx */
  ok: boolean;
  /** bot protection / rate limiting detected */
  blocked: boolean;
  /** transport-level failure message */
  error?: string;
  url: string;
  via: 'curl-impersonate' | 'fetch';
}

export const CHROME_HEADERS: Record<string, string> = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
  'accept-language': 'en-GB,en;q=0.9',
  'sec-ch-ua': '"Chromium";v="131", "Google Chrome";v="131", "Not_A Brand";v="24"',
  'sec-ch-ua-mobile': '?0',
  'sec-ch-ua-platform': '"Windows"',
  'sec-fetch-dest': 'document',
  'sec-fetch-mode': 'navigate',
  'sec-fetch-site': 'none',
  'sec-fetch-user': '?1',
  'upgrade-insecure-requests': '1',
};

let curlBinary: string | null | undefined;
/** Locate a curl-impersonate chrome binary on PATH (cached). Set CURL_IMPERSONATE=/path to force. */
export function findCurlImpersonate(): string | null {
  if (curlBinary !== undefined) return curlBinary;
  const forced = process.env.CURL_IMPERSONATE;
  if (forced) { curlBinary = fs.existsSync(forced) ? forced : null; return curlBinary; }
  const names = ['curl_chrome116', 'curl_chrome124', 'curl_chrome120', 'curl_chrome119', 'curl_chrome110', 'curl_chrome107', 'curl_chrome104', 'curl_chrome101', 'curl_chrome100', 'curl_chrome99', 'curl-impersonate-chrome'];
  const dirs = (process.env.PATH ?? '').split(path.delimiter).concat(['/usr/local/bin', '/usr/bin']);
  for (const d of dirs) for (const n of names) {
    const full = path.join(d, n);
    try { fs.accessSync(full, fs.constants.X_OK); curlBinary = full; return full; } catch { /* keep looking */ }
  }
  curlBinary = null;
  return null;
}
/** test hook */
export function _setCurlBinary(p: string | null | undefined): void { curlBinary = p; }

const BLOCK_RE = /<title>\s*(?:Access Denied|Just a moment|Attention Required|Pardon Our Interruption|Security Check|Please verify)[^<]*<\/title>|cf-browser-verification|cf_chl_|challenge-platform|_Incapsula_Resource|px-captcha|captcha-delivery|hcaptcha\.com|recaptcha\/api|errors\.edgesuite\.net|akamai.*bot|ak_bmsc|Request unsuccessful\. Incapsula/i;

export function looksBlocked(status: number, body: string, headers: Record<string, string> = {}): boolean {
  if (status === 403 || status === 429 || status === 503 && /cloudflare/i.test(headers.server ?? '')) return true;
  if (status >= 200 && status < 400 && body.length < 200_000 && BLOCK_RE.test(body.slice(0, 20_000))) return true;
  return false;
}

function parseCurlOutput(stdout: Buffer): { status: number; headers: Record<string, string>; body: Buffer } {
  // curl writes headers (with -i) then body; last 3 bytes = status code via -w. Multiple header
  // blocks appear after redirects; take the last one.
  const codeStr = stdout.subarray(stdout.length - 3).toString('latin1');
  const status = parseInt(codeStr, 10) || 0;
  let rest = stdout.subarray(0, stdout.length - 3);
  const headers: Record<string, string> = {};
  // consume header blocks
  for (;;) {
    const sep = rest.indexOf('\r\n\r\n');
    if (sep < 0 || !/^HTTP\//.test(rest.subarray(0, 8).toString('latin1'))) break;
    const block = rest.subarray(0, sep).toString('latin1');
    rest = rest.subarray(sep + 4);
    for (const k of Object.keys(headers)) delete headers[k];
    for (const line of block.split('\r\n').slice(1)) {
      const i = line.indexOf(':');
      if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
    }
    if (status >= 100 && status < 200) continue;
  }
  return { status, headers, body: rest };
}

export async function fetchImpersonated(url: string, opts: FetchOptions = {}): Promise<FetchResult> {
  const timeoutMs = opts.timeoutMs ?? 8000;
  const headers = { ...CHROME_HEADERS, ...(opts.headers ?? {}) };
  const curl = findCurlImpersonate();
  if (curl) {
    const args = ['--silent', '--show-error', '--location', '--max-time', String(Math.ceil(timeoutMs / 1000)), '--include', '--compressed', '--max-redirs', '5', '-w', '%{http_code}'];
    // the curl_chrome* wrapper already sends Chrome's own header set; only add the caller's extras
    for (const [k, v] of Object.entries(opts.headers ?? {})) args.push('-H', `${k}: ${v}`);
    if (opts.method && opts.method !== 'GET') args.push('-X', opts.method);
    if (opts.body !== undefined) args.push('--data-binary', '@-');
    args.push(url);
    return new Promise<FetchResult>((resolve) => {
      const child = execFile(curl, args, { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024, timeout: timeoutMs + 2000 }, (err, stdout) => {
        const out = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout ?? '');
        if (err && out.length < 3) return resolve({ status: 0, headers: {}, body: '', buffer: Buffer.alloc(0), ok: false, blocked: false, error: err.message, url, via: 'curl-impersonate' });
        const { status, headers: h, body } = parseCurlOutput(out);
        const text = body.toString('utf8');
        resolve({ status, headers: h, body: text, buffer: body, ok: status >= 200 && status < 300, blocked: looksBlocked(status, text, h), url, via: 'curl-impersonate' });
      });
      if (opts.body !== undefined) child.stdin?.end(opts.body); else child.stdin?.end();
    });
  }
  try {
    const res = await fetch(url, { method: opts.method ?? 'GET', headers, body: opts.body as any, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs) });
    const buffer = Buffer.from(await res.arrayBuffer());
    const h: Record<string, string> = {};
    res.headers.forEach((v, k) => { h[k.toLowerCase()] = v; });
    const text = buffer.toString('utf8');
    return { status: res.status, headers: h, body: text, buffer, ok: res.ok, blocked: looksBlocked(res.status, text, h), url, via: 'fetch' };
  } catch (e) {
    return { status: 0, headers: {}, body: '', buffer: Buffer.alloc(0), ok: false, blocked: false, error: (e as Error).message, url, via: 'fetch' };
  }
}

/* ---------- per-supplier queue ---------- */

interface Lane { last: number; chain: Promise<unknown> }
const lanes = new Map<string, Lane>();
export const MIN_SPACING_MS = 1500;

function lane(id: string): Lane {
  let l = lanes.get(id);
  if (!l) { l = { last: 0, chain: Promise.resolve() }; lanes.set(id, l); }
  return l;
}

/** Serialise work per supplier with a minimum gap between starts. */
export function enqueue<T>(id: string, fn: () => Promise<T>, spacingMs = MIN_SPACING_MS): Promise<T> {
  const l = lane(id);
  const run = async () => {
    const wait = l.last + spacingMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    l.last = Date.now();
    return fn();
  };
  const p = l.chain.then(run, run);
  l.chain = p.catch(() => undefined);
  return p;
}
/** test hook */
export function _resetQueues(): void { lanes.clear(); }

export const COOLDOWN_MS = 10 * 60 * 1000;

/** Build the fetch function handed to one adapter. */
export function makeSupplierFetch(ctx: Ctx, supplier: AdapterId, impl: (url: string, opts?: FetchOptions) => Promise<FetchResult> = fetchImpersonated): SupplierFetch {
  return (url, opts = {}) => {
    const spacing = opts.noSpacing ? 0 : MIN_SPACING_MS;
    return enqueue(supplier, async () => {
      const r = await impl(url, { timeoutMs: 8000, ...opts });
      if (r.blocked) {
        const msg = `blocked (${r.status || 'challenge'}) at ${new URL(url).host}`;
        markCooldown(ctx.db, supplier, COOLDOWN_MS, msg);
        ctx.log.warn({ supplier, url, status: r.status }, 'supplier blocked; cooling down 10 min');
      } else if (r.error) {
        markError(ctx.db, supplier, r.error);
      }
      return r;
    }, spacing);
  };
}
