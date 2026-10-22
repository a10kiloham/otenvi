/**
 * HTTP layer for supplier scraping.
 *
 * `fetchImpersonated` shells out to curl-impersonate when a binary is on PATH and otherwise falls
 * back to Node `fetch` with a Chrome header set. Two curl flavours are understood:
 *   - lexiforest `curl-impersonate` (the Docker image, v2.x): driven with `--impersonate <profile>`
 *     (`scrape_tls_profile`, default = newest `chrome*` wrapper shipped next to the binary). Custom
 *     headers given with -H replace the profile's defaults instead of being sent twice.
 *   - legacy lwthiker `curl-impersonate-chrome` / `curl_chrome*` wrappers: the raw binary is driven
 *     with the Chrome 116 TLS flags and our own complete header set. (Running the wrapper script
 *     itself would send its hard-coded `Accept: text/html,…` *and* a caller's `accept:
 *     application/json`; Nexar rejects such a request with HTTP 400.)
 * The user agent comes from the `scrape_user_agent` setting (default: current Chrome on Windows 11);
 * client-hint headers carry the same major version so a request never contradicts itself.
 *
 * Nothing here throws for HTTP-level failures: callers get a `FetchResult` with `ok`, `blocked`
 * (403/429/captcha/Cloudflare/Akamai challenge) and the body. `makeSupplierFetch` wraps it with a
 * per-supplier queue (concurrency 1, >= 1.5 s spacing, 8 s timeout) and marks the supplier's
 * cooldown in `supplier_status` on a block.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Ctx } from '../context.js';
import { getSetting } from '../services/settings.js';
import { markCooldown, markError } from './status.js';
import type { AdapterId, SupplierFetch } from './types.js';

export interface FetchOptions {
  method?: 'GET' | 'POST' | 'PUT';
  headers?: Record<string, string>;
  body?: string | Buffer;
  timeoutMs?: number;
  /** skip the queue spacing (used for API-mode calls that are not rate-limited by bot protection) */
  noSpacing?: boolean;
  /** User-Agent to send (default: `scrape_user_agent` setting via makeSupplierFetch, else DEFAULT_USER_AGENT) */
  userAgent?: string;
  /** curl-impersonate target such as `chrome150`; blank = newest Chrome profile available */
  tlsProfile?: string;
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

/** Chrome on Windows 11 (Chrome reports "Windows NT 10.0" for both). Bump the major as Chrome moves on. */
export const DEFAULT_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36';

const HTML_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7';

/** Full Chrome navigation header set for a given user agent (client hints match its major version). */
export function chromeHeaders(userAgent: string = DEFAULT_USER_AGENT): Record<string, string> {
  const major = userAgent.match(/Chrome\/(\d+)/)?.[1];
  const platform = /Windows/.test(userAgent) ? 'Windows' : /Mac OS X/.test(userAgent) ? 'macOS' : /Android/.test(userAgent) ? 'Android' : 'Linux';
  const h: Record<string, string> = {};
  if (major) { h['sec-ch-ua'] = `"Not_A Brand";v="24", "Chromium";v="${major}", "Google Chrome";v="${major}"`; h['sec-ch-ua-mobile'] = /Mobile/.test(userAgent) ? '?1' : '?0'; h['sec-ch-ua-platform'] = `"${platform}"`; }
  h['upgrade-insecure-requests'] = '1';
  h['user-agent'] = userAgent;
  h.accept = HTML_ACCEPT;
  h['sec-fetch-site'] = 'none'; h['sec-fetch-mode'] = 'navigate'; h['sec-fetch-user'] = '?1'; h['sec-fetch-dest'] = 'document';
  h['accept-language'] = 'en-GB,en;q=0.9';
  return h;
}
/** @deprecated kept for callers/tests that import the old constant */
export const CHROME_HEADERS: Record<string, string> = chromeHeaders();

export interface CurlInfo {
  binary: string;
  /** lexiforest build: supports `--impersonate <target>` and merges custom headers properly */
  impersonate: boolean;
  /** targets available (`chrome150`, `firefox147`, …) — read from the wrapper scripts next to the binary */
  profiles: string[];
}

let curlInfo: CurlInfo | null | undefined;

function describe(binary: string): CurlInfo {
  const dir = path.dirname(binary);
  let profiles: string[] = [];
  try { profiles = fs.readdirSync(dir).filter((n) => /^curl_(chrome|edge|firefox|safari|tor)[0-9a-z_]+$/.test(n)).map((n) => n.slice(5)).sort(); } catch { /* unreadable dir */ }
  return { binary, impersonate: path.basename(binary) === 'curl-impersonate', profiles };
}

/** Locate curl-impersonate (cached). Set CURL_IMPERSONATE=/path/to/binary to force one. */
export function findCurlImpersonate(): CurlInfo | null {
  if (curlInfo !== undefined) return curlInfo;
  const forced = process.env.CURL_IMPERSONATE;
  if (forced) { curlInfo = fs.existsSync(forced) ? describe(forced) : null; return curlInfo; }
  const names = ['curl-impersonate', 'curl-impersonate-chrome', 'curl_chrome116', 'curl_chrome124', 'curl_chrome120', 'curl_chrome110', 'curl_chrome104', 'curl_chrome101', 'curl_chrome100', 'curl_chrome99'];
  const dirs = (process.env.PATH ?? '').split(path.delimiter).concat(['/usr/local/bin', '/usr/bin']);
  for (const n of names) for (const d of dirs) {
    const full = path.join(d, n);
    try { fs.accessSync(full, fs.constants.X_OK); curlInfo = describe(full); return curlInfo; } catch { /* keep looking */ }
  }
  curlInfo = null;
  return null;
}
/** test hook: a path (described on the spot), null (no curl) or undefined (re-detect) */
export function _setCurlBinary(p: string | null | undefined): void { curlInfo = p ? describe(p) : p === null ? null : undefined; }

/** Newest Chrome target among the available profiles unless a valid one is requested. */
export function pickProfile(info: CurlInfo, wanted?: string | null): string {
  const w = (wanted ?? '').trim();
  if (w && (info.profiles.length === 0 || info.profiles.includes(w))) return w;
  const chrome = info.profiles.filter((p) => /^chrome\d+$/.test(p)).sort((a, b) => parseInt(b.slice(6), 10) - parseInt(a.slice(6), 10));
  return chrome[0] ?? 'chrome131';
}

/** Chrome 116 TLS/HTTP2 flags of the legacy lwthiker wrapper, used with its raw binary. */
const LEGACY_TLS_ARGS = [
  '--ciphers', 'TLS_AES_128_GCM_SHA256,TLS_AES_256_GCM_SHA384,TLS_CHACHA20_POLY1305_SHA256,ECDHE-ECDSA-AES128-GCM-SHA256,ECDHE-RSA-AES128-GCM-SHA256,ECDHE-ECDSA-AES256-GCM-SHA384,ECDHE-RSA-AES256-GCM-SHA384,ECDHE-ECDSA-CHACHA20-POLY1305,ECDHE-RSA-CHACHA20-POLY1305,ECDHE-RSA-AES128-SHA,ECDHE-RSA-AES256-SHA,AES128-GCM-SHA256,AES256-GCM-SHA384,AES128-SHA,AES256-SHA',
  '--http2', '--http2-no-server-push', '--tlsv1.2', '--alps', '--tls-permute-extensions', '--cert-compression', 'brotli',
];

const BLOCK_RE = /<title>\s*(?:Access Denied|Just a moment|Attention Required|Pardon Our Interruption|Security Check|Please verify|Access to this page has been denied)[^<]*<\/title>|cf-browser-verification|cf_chl_|challenge-platform|_Incapsula_Resource|px-captcha|captcha-delivery|hcaptcha\.com|recaptcha\/api|errors\.edgesuite\.net|akamai.*bot|ak_bmsc|Request unsuccessful\. Incapsula/i;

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

/** Lower-case the caller's header names so overrides and defaults merge by key. */
function lower(h: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h ?? {})) out[k.toLowerCase()] = v;
  return out;
}

/** The argv for curl: TLS profile flags + headers + method/body + url (exported for tests). */
export function curlArgs(info: CurlInfo, url: string, opts: FetchOptions): string[] {
  const timeoutMs = opts.timeoutMs ?? 8000;
  const ua = opts.userAgent || DEFAULT_USER_AGENT;
  const custom = lower(opts.headers);
  const args: string[] = [];
  let headers: Record<string, string>;
  if (info.impersonate) {
    args.push('--impersonate', pickProfile(info, opts.tlsProfile));
    // the profile carries Chrome's full header set; only send what differs from it
    const base = chromeHeaders(ua);
    headers = { 'user-agent': base['user-agent'], 'accept-language': base['accept-language'] };
    if (base['sec-ch-ua']) { headers['sec-ch-ua'] = base['sec-ch-ua']; headers['sec-ch-ua-platform'] = base['sec-ch-ua-platform']; }
    Object.assign(headers, custom);
  } else {
    args.push(...LEGACY_TLS_ARGS);
    headers = { ...chromeHeaders(ua), 'accept-encoding': 'gzip, deflate, br', ...custom };
  }
  args.push('--silent', '--show-error', '--location', '--max-redirs', '5', '--max-time', String(Math.ceil(timeoutMs / 1000)), '--include', '--compressed', '-w', '%{http_code}');
  for (const [k, v] of Object.entries(headers)) args.push('-H', `${k}: ${v}`);
  if (opts.method && opts.method !== 'GET') args.push('-X', opts.method);
  if (opts.body !== undefined) args.push('--data-binary', '@-');
  args.push(url);
  return args;
}

export async function fetchImpersonated(url: string, opts: FetchOptions = {}): Promise<FetchResult> {
  const timeoutMs = opts.timeoutMs ?? 8000;
  const curl = findCurlImpersonate();
  if (curl) {
    const args = curlArgs(curl, url, opts);
    return new Promise<FetchResult>((resolve) => {
      const child = execFile(curl.binary, args, { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024, timeout: timeoutMs + 2000 }, (err, stdout) => {
        const out = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout ?? '');
        if (err && out.length < 3) return resolve({ status: 0, headers: {}, body: '', buffer: Buffer.alloc(0), ok: false, blocked: false, error: err.message, url, via: 'curl-impersonate' });
        const { status, headers: h, body } = parseCurlOutput(out);
        const text = body.toString('utf8');
        resolve({ status, headers: h, body: text, buffer: body, ok: status >= 200 && status < 300, blocked: looksBlocked(status, text, h), url, via: 'curl-impersonate' });
      });
      if (opts.body !== undefined) child.stdin?.end(opts.body); else child.stdin?.end();
    });
  }
  const headers = { ...chromeHeaders(opts.userAgent || DEFAULT_USER_AGENT), ...lower(opts.headers) };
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

/** What the Settings page shows about the HTTP layer. */
export function scrapeInfo(ctx: Ctx): { curl: { available: boolean; binary: string | null; impersonate: boolean; profile: string | null; profiles: string[] }; userAgent: string; defaultUserAgent: string } {
  const info = findCurlImpersonate();
  return {
    curl: { available: !!info, binary: info?.binary ?? null, impersonate: info?.impersonate ?? false, profile: info ? pickProfile(info, getSetting(ctx, 'scrape_tls_profile')) : null, profiles: info?.profiles ?? [] },
    userAgent: getSetting(ctx, 'scrape_user_agent') || DEFAULT_USER_AGENT,
    defaultUserAgent: DEFAULT_USER_AGENT,
  };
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
      const r = await impl(url, { timeoutMs: 8000, userAgent: getSetting(ctx, 'scrape_user_agent') || undefined, tlsProfile: getSetting(ctx, 'scrape_tls_profile') || undefined, ...opts });
      if (r.blocked) {
        const msg = `blocked (${r.status || 'challenge'}) at ${new URL(url).host}`;
        markCooldown(ctx.db, supplier, COOLDOWN_MS, msg);
        ctx.log.warn({ supplier, url, status: r.status, via: r.via }, 'supplier blocked; cooling down 10 min');
      } else if (r.error) {
        markError(ctx.db, supplier, r.error);
      }
      return r;
    }, spacing);
  };
}
