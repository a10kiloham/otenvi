/**
 * Supplier lookup as a stream of cards. Primary path: `GET /api/lookup/stream` over SSE
 * (react-native-sse, since RN's fetch does not expose a readable body). Fallback when the SSE
 * route is missing or errors before producing anything: `POST /api/lookup` and emit its cards.
 */
import type { LookupCard, LookupResponse } from '@inventory/shared';
import EventSource from 'react-native-sse';
import { authHeaders, baseUrl, errorMessage, isNotFound } from './client';
import { endpoints } from './endpoints';
import { parseJsonData } from './sse';

export { mergeCard, strongSingleMatch } from './lookup-cards';

export interface LookupHandlers {
  onDetected?: (d: LookupResponse['detected']) => void;
  onCard: (card: LookupCard) => void;
  onError?: (msg: string) => void;
  onDone: (info: { fallback: boolean; googleUrl?: string; supplierUrl?: string | null }) => void;
}

export interface LookupHandle {
  close(): void;
}

type LookupEvents = 'detected' | 'card' | 'error' | 'done';

export function startLookup(query: string, hint: string | undefined, h: LookupHandlers): LookupHandle {
  let closed = false;
  let gotAny = false;
  let fellBack = false;
  let es: EventSource<LookupEvents> | null = null;

  const fallback = async () => {
    if (closed || fellBack) return;
    fellBack = true;
    try {
      const res = await endpoints.lookup(query, hint);
      if (closed) return;
      h.onDetected?.(res.detected);
      for (const c of res.cards) h.onCard(c);
      for (const e of res.errors ?? []) h.onError?.(`${e.supplier}: ${e.error}`);
      h.onDone({ fallback: true, googleUrl: res.googleUrl, supplierUrl: res.supplierUrl ?? null });
    } catch (e) {
      if (closed) return;
      h.onError?.(isNotFound(e) ? 'Supplier lookup is not available on this server yet' : errorMessage(e));
      h.onDone({ fallback: true });
    }
  };

  const qs = new URLSearchParams({ q: query });
  if (hint) qs.set('hint', hint);
  const url = `${baseUrl()}/api/lookup/stream?${qs}`;

  try {
    es = new EventSource<LookupEvents>(url, { headers: { Accept: 'text/event-stream', ...authHeaders() }, timeout: 60000, pollingInterval: 0 });
  } catch {
    void fallback();
    return { close: () => (closed = true) };
  }

  const finish = () => {
    es?.removeAllEventListeners();
    es?.close();
  };

  es.addEventListener('detected', (ev) => {
    const d = parseJsonData<LookupResponse['detected']>(ev.data ?? '');
    if (d) h.onDetected?.(d);
  });
  es.addEventListener('card', (ev) => {
    const c = parseJsonData<LookupCard>(ev.data ?? '');
    if (c) {
      gotAny = true;
      h.onCard(c);
    }
  });
  es.addEventListener('error', (ev) => {
    const anyEv = ev as { type: string; data?: string | null; message?: string; xhrStatus?: number };
    if (anyEv.data !== undefined) {
      // server-emitted `event: error` (one supplier failed)
      const d = parseJsonData<{ supplier?: string; error?: string }>(anyEv.data ?? '');
      h.onError?.(d ? `${d.supplier ?? 'lookup'}: ${d.error ?? 'failed'}` : String(anyEv.data));
      return;
    }
    // transport-level error: fall back to POST /api/lookup when nothing streamed yet
    finish();
    if (closed) return;
    if (!gotAny) void fallback();
    else {
      h.onError?.(anyEv.message || 'Stream interrupted');
      h.onDone({ fallback: false });
    }
  });
  es.addEventListener('done', (ev) => {
    const d = parseJsonData<{ googleUrl?: string; supplierUrl?: string | null }>(ev.data ?? '') ?? {};
    finish();
    if (!closed) h.onDone({ fallback: false, googleUrl: d.googleUrl, supplierUrl: d.supplierUrl ?? null });
  });
  es.addEventListener('close', () => {
    if (!closed && !gotAny) {
      // closed without events — server probably returned non-SSE (404) → fallback
      void fallback();
    }
  });

  return {
    close() {
      closed = true;
      finish();
    },
  };
}
