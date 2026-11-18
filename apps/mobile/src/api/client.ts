/**
 * Thin fetch wrapper. Base URL and optional `X-Inventory-Key` header come from the settings store
 * so every request picks up changes immediately.
 */
import { isSignInRefusal, noteRequest, problemText, type ConnectionProblem } from '@/lib/connection';
import { toast } from '@/lib/toast';
import { settingsStore } from '@/store/settings';

/**
 * Keep track of whether requests get through. Pages fall back to what was saved on the phone, so the
 * first read that fails is the only moment to say the phone is not connected.
 */
function connection(outcome: ConnectionProblem | null, method: string | undefined) {
  const say = noteRequest(outcome, { announce: !method || method.toUpperCase() === 'GET' });
  if (say) toast(say, { kind: 'error' });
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

export function baseUrl(): string {
  return settingsStore.get().serverUrl.replace(/\/+$/, '');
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

export async function api<T = unknown>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { body, timeoutMs = 20000, signal, headers, ...rest } = opts;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true });
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(baseUrl() + path, {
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
    if (e?.name === 'AbortError') throw new ApiError(0, 'aborted', signal?.aborted ? 'Request cancelled' : 'The server took too long to answer');
    // only a real transport failure is "cannot reach the server"; anything else (a body that could not be built) keeps its own message
    const m = String(e?.message ?? 'Network error');
    const network = /network|internet|connect|offline|timed out|host|ssl|tls/i.test(m);
    if (network) connection('network', rest.method);
    throw new ApiError(0, network ? 'network' : 'request', m);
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
  const refused = !res.ok && isSignInRefusal(res.status) && !json?.error;
  connection(refused ? 'signin' : null, rest.method);
  if (refused) throw new ApiError(res.status, 'signin', problemText('signin'));
  if (!res.ok) {
    const code = json?.code ?? (res.status === 404 ? 'not_found' : `http_${res.status}`);
    const msg = json?.error ?? json?.message ?? `${res.status} ${res.statusText}`;
    throw new ApiError(res.status, code, msg, json);
  }
  return (json ?? (text as unknown)) as T;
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
