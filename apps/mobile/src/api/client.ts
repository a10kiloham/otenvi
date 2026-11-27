/**
 * Thin fetch wrapper. The server's address and the optional `X-Inventory-Key` header come from the
 * settings store, so every request picks up changes immediately.
 *
 * The server has two addresses (home, and over Tailscale: `lib/server-address.ts`). A request goes to
 * the one that last worked; when that does not get through it is sent to the other, and whichever
 * answers is used from then on.
 */
import { isServerDown, isSignInRefusal, noteRequest, problemText, type ConnectionProblem } from '@/lib/connection';
import { addressOrder, allAddresses, mayResend, worstFailure, type Addresses } from '@/lib/server-address';
import { toast } from '@/lib/toast';
import { settingsStore, updateSettings } from '@/store/settings';

function addresses(): Addresses {
  const s = settingsStore.get();
  return { home: s.serverUrl, tailscale: s.tailscaleUrl };
}

/** Whether the app has been told where its server is (a fresh install has not: `components/Setup.tsx`). */
export function hasServer(): boolean {
  return allAddresses(addresses()).length > 0;
}

/** Whether there is a second address to fall back on. */
function hasTailscale(): boolean {
  return allAddresses(addresses()).length > 1;
}

/**
 * Keep track of whether requests get through. Pages fall back to what was saved on the phone, so the
 * first read that fails is the only moment to say the phone is not connected.
 */
function connection(outcome: ConnectionProblem | null, method: string | undefined) {
  const say = noteRequest(outcome, { announce: !method || method.toUpperCase() === 'GET', tailscale: hasTailscale() });
  if (say) toast(say, { kind: 'error' });
}

const isWrite = (method: string | undefined) => !!method && !['GET', 'HEAD'].includes(method.toUpperCase());
const writeListeners = new Set<(path: string) => void>();

/** Be told after each change the app made on the server (the phone's own copy of the catalogue is then out of date). */
export function onServerWrite(fn: (path: string) => void): () => void {
  writeListeners.add(fn);
  return () => { writeListeners.delete(fn); };
}

/** Whether an error means the request got no answer from the server (not: the server said no). */
export function isUnreachable(e: unknown): boolean {
  return e instanceof ApiError && (e.code === 'network' || e.code === 'signin' || e.code === 'timeout');
}

export class ApiError extends Error {
  status: number;
  code: string;
  body: any;
  constructor(status: number, code: string, message: string, body?: any) {
    super(message);
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

/** The address requests go to now: the one that last worked, the home one until that is known. */
export function baseUrl(): string {
  return addressOrder(addresses(), settingsStore.get().addressInUse)[0] ?? settingsStore.get().serverUrl.replace(/\/+$/, '');
}

/** Remember which address works (kept across restarts, so the next start does not begin with a miss). */
function switchTo(url: string) {
  if (settingsStore.get().addressInUse !== url) void updateSettings({ addressInUse: url });
}

export function authHeaders(): Record<string, string> {
  const key = settingsStore.get().apiKey;
  return key ? { 'X-Inventory-Key': key } : {};
}

/** Make a server-relative path (`/api/items/x/image`) absolute; leave absolute URLs alone. */
export function absUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  return baseUrl() + (path.startsWith('/') ? path : '/' + path);
}

/** Thumbnail URL (`?w=160`) for an item/supplier image path. */
export function thumbUrl(path: string | null | undefined, w = 160): string | null {
  const u = absUrl(path);
  if (!u) return null;
  return u + (u.includes('?') ? '&' : '?') + `w=${w}`;
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** AbortSignal for cancellation (search) */
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** How one try at one address ended. `failure` set: it did not get through to the server at all. */
type Attempt<T> = { ok: true; value: T } | { ok: false; error: ApiError; failure: ConnectionProblem | null };

async function attempt<T>(base: string, path: string, opts: RequestOptions): Promise<Attempt<T>> {
  const { body, timeoutMs = 20000, signal, headers, ...rest } = opts;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true });
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(base + path, {
      ...rest,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : {}),
        ...authHeaders(),
        ...(headers as Record<string, string> | undefined),
      },
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    });
  } catch (e: any) {
    clearTimeout(timer);
    if (e?.name === 'AbortError') {
      // cancelled by the page (a newer search): not a failure. No answer in time: the address did not get through.
      if (signal?.aborted) return { ok: false, error: new ApiError(0, 'aborted', 'Request cancelled'), failure: null };
      return { ok: false, error: new ApiError(0, 'timeout', 'The server took too long to answer'), failure: 'network' };
    }
    // only a real transport failure is "cannot reach the server"; anything else (a body that could not be built) keeps its own message
    const m = String(e?.message ?? 'Network error');
    const network = /network|internet|connect|offline|timed out|host|ssl|tls|failed to fetch|load failed/i.test(m); // the last two: a browser's words for it
    return { ok: false, error: new ApiError(0, network ? 'network' : 'request', m), failure: network ? 'network' : null };
  }
  clearTimeout(timer);
  const text = await res.text();
  let json: any = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  // the server asks for no sign-in itself: a 401/403 without its own error text is the proxy in front of it refusing the app
  if (!res.ok && isSignInRefusal(res.status) && !json?.error) return { ok: false, error: new ApiError(res.status, 'signin', problemText('signin')), failure: 'signin' };
  // likewise a 502 or 503 without the server's own error text: the proxy answering for a server that is not running (a restart)
  if (!res.ok && isServerDown(res.status) && !json?.error) return { ok: false, error: new ApiError(res.status, 'network', problemText('network')), failure: 'network' };
  if (!res.ok) {
    const code = json?.code ?? (res.status === 404 ? 'not_found' : `http_${res.status}`);
    const msg = json?.error ?? json?.message ?? `${res.status} ${res.statusText}`;
    return { ok: false, error: new ApiError(res.status, code, msg, json), failure: null };
  }
  return { ok: true, value: (json ?? (text as unknown)) as T };
}

export async function api<T = unknown>(path: string, opts: RequestOptions = {}): Promise<T> {
  const order = addressOrder(addresses(), settingsStore.get().addressInUse);
  // no server named yet: nothing was tried, so this says nothing about the connection
  if (!order.length) throw new ApiError(0, 'no_server', 'No server has been set up yet');
  const failures: ConnectionProblem[] = [];
  let first: ApiError | null = null; // how it went at the address in use: that is the failure to report
  for (let i = 0; i < order.length; i++) {
    const r = await attempt<T>(order[i]!, path, opts);
    if (r.ok || !r.failure) {
      // cancelled by the page: says nothing about the connection
      if (!r.ok && r.error.code === 'aborted') throw r.error;
      // the server answered, if only with an error of its own: this address works
      if (r.ok || r.error.status > 0) { switchTo(order[i]!); connection(null, opts.method); }
      if (r.ok && isWrite(opts.method)) for (const l of [...writeListeners]) l(path);
      if (r.ok) return r.value;
      throw r.error;
    }
    failures.push(r.failure);
    first ??= r.error;
    if (!mayResend(r.failure, opts.method)) break;
  }
  // nothing got through. A save is not sent twice, so look for a working address now: the next try then goes there.
  if (failures.length < order.length) void findAddress();
  if (worstFailure(failures) === 'signin') {
    connection('signin', opts.method);
    throw new ApiError(401, 'signin', problemText('signin', { tailscale: hasTailscale() }));
  }
  // an answer that only took too long is said as that, and is not "not connected"
  if (first?.code !== 'timeout') connection('network', opts.method);
  throw first ?? new ApiError(0, 'network', 'Network error');
}

/** What one address says when asked whether the server is there. */
export type Probe = { ok: true; version: string; items: number; containers: number } | { ok: false; failure: ConnectionProblem };

/** Ask one address whether the server is there (a short wait: this runs when the app comes to the front). */
export async function probeAddress(url: string, timeoutMs = 5000): Promise<Probe> {
  const r = await attempt<{ version?: string; counts?: { items?: number; containers?: number } }>(url.replace(/\/+$/, ''), '/api/health', { timeoutMs });
  if (r.ok && r.value && typeof r.value === 'object') return { ok: true, version: String(r.value.version ?? '?'), items: r.value.counts?.items ?? 0, containers: r.value.counts?.containers ?? 0 };
  return { ok: false, failure: !r.ok && r.failure ? r.failure : 'network' };
}

let finding: Promise<{ url: string | null; failure: ConnectionProblem | null }> | null = null;

/**
 * Ask every address whether the server is there, the home one first (so the app goes back to it when
 * the phone is home again), and use the first that answers. An answer means the app is connected.
 * No answer is only reported (`failure`): the caller decides whether that makes the app "not connected".
 */
export function lookForServer(): Promise<{ url: string | null; failure: ConnectionProblem | null }> {
  finding ??= (async () => {
    try {
      const failures: ConnectionProblem[] = [];
      for (const url of allAddresses(addresses())) {
        const r = await probeAddress(url);
        if (r.ok) { switchTo(url); connection(null, 'GET'); return { url, failure: null }; }
        failures.push(r.failure);
      }
      return { url: null, failure: failures.length ? worstFailure(failures) : 'network' };
    } finally {
      finding = null;
    }
  })();
  return finding;
}

/**
 * Find the address that works from where the phone is now, and use it. Called after a save that did
 * not get through; `store/reconnect.ts` does the same at intervals while the app is not connected
 * and each time it comes back to the front.
 */
export function findAddress(): Promise<string | null> {
  return lookForServer().then((r) => r.url);
}

/** The server did not answer a check: the app is not connected, and says so if it has not yet. */
export function markUnreachable(failure: ConnectionProblem): void {
  connection(failure, 'GET');
}

export function isNotFound(e: unknown): boolean {
  return e instanceof ApiError && e.status === 404;
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 404) return 'Not available on this server yet (404)';
    if (e.code === 'network') return problemText('network');
    if (e.code === 'request') return `Could not send the request: ${e.message}`;
    return e.message;
  }
  return (e as Error)?.message ?? 'Something went wrong';
}
