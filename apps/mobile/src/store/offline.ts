/**
 * The phone's own copy of the catalogue: every item and where it is, kept so the app can search and
 * show things when it cannot reach the server (`@inventory/shared` `offline.ts` answers from it).
 *
 * The copy is fetched when the app starts and comes back to the front, two seconds after the app
 * changed something, and now and then while the app is open. The server only sends it again when
 * something changed. It is stored on the phone and read back at start-up.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { OFFLINE_VERSION, indexOffline, offlineCounts, type OfflineIndex, type OfflineSnapshot, type OfflineUnchanged } from '@inventory/shared';
import { api, isUnreachable } from '@/api/client';
import { connectionProblem } from '@/lib/connection';
import { readThroughWith } from '@/lib/offline-read';
import { createStore, useStore } from '@/lib/store';
import { settingsStore } from './settings';

const COPY_KEY = 'inventory.offline.copy.v1';
const META_KEY = 'inventory.offline.meta.v1';

export interface OfflineCopy {
  index: OfflineIndex | null;
  rev: string | null;
  /** when the copy was last the same as the server's catalogue */
  checkedAt: string | null;
  /** the server it is a copy of (its home address) */
  server: string | null;
  items: number;
  containers: number;
  refreshing: boolean;
}

const EMPTY: OfflineCopy = { index: null, rev: null, checkedAt: null, server: null, items: 0, containers: 0, refreshing: false };
export const offlineStore = createStore<OfflineCopy>(EMPTY);

export function useOfflineCopy<R = OfflineCopy>(selector?: (s: OfflineCopy) => R): R {
  return useStore(offlineStore, selector);
}

const valid = (s: unknown): s is OfflineSnapshot => !!s && typeof s === 'object' && (s as OfflineSnapshot).v === OFFLINE_VERSION && Array.isArray((s as OfflineSnapshot).items) && Array.isArray((s as OfflineSnapshot).containers);

function use(snapshot: OfflineSnapshot, checkedAt: string, server: string) {
  offlineStore.set({ index: indexOffline(snapshot), rev: snapshot.rev, checkedAt, server, ...offlineCounts(snapshot) });
}

/** Read the stored copy at start-up (after the settings: a copy of another server is not used). */
export async function loadOfflineCopy(): Promise<void> {
  try {
    const [raw, metaRaw] = await Promise.all([AsyncStorage.getItem(COPY_KEY), AsyncStorage.getItem(META_KEY)]);
    if (!raw) return;
    const snapshot: unknown = JSON.parse(raw);
    const meta = metaRaw ? (JSON.parse(metaRaw) as { rev?: string; checkedAt?: string; server?: string }) : null;
    const server = settingsStore.get().serverUrl;
    if (!valid(snapshot) || (meta?.server && meta.server !== server)) return;
    use(snapshot, meta?.rev === snapshot.rev && meta.checkedAt ? meta.checkedAt : snapshot.at, server);
  } catch {
    /* a copy that cannot be read is no copy: it is fetched again */
  }
}

export type RefreshResult = 'updated' | 'unchanged' | 'failed';
let running: Promise<RefreshResult> | null = null;

/** Bring the copy up to date with the server. Only one runs at a time. */
export function refreshOfflineCopy(): Promise<RefreshResult> {
  running ??= (async (): Promise<RefreshResult> => {
    const server = settingsStore.get().serverUrl;
    // the address was changed in Settings: what is here is a copy of another server
    if (offlineStore.get().server && offlineStore.get().server !== server) offlineStore.set({ ...EMPTY });
    offlineStore.set({ refreshing: true });
    try {
      const have = offlineStore.get().rev;
      const r = await api<OfflineSnapshot | OfflineUnchanged>(`/api/offline${have ? `?have=${encodeURIComponent(have)}` : ''}`, { timeoutMs: 45000 });
      const checkedAt = new Date().toISOString();
      const meta = JSON.stringify({ rev: r.rev, checkedAt, server });
      if ('unchanged' in r) {
        offlineStore.set({ checkedAt });
        await AsyncStorage.setItem(META_KEY, meta);
        return 'unchanged';
      }
      if (!valid(r)) return 'failed';
      use(r, checkedAt, server);
      await AsyncStorage.multiSet([[COPY_KEY, JSON.stringify(r)], [META_KEY, meta]]);
      return 'updated';
    } catch {
      return 'failed'; // not connected, or a server from before it had this: the copy stays as it is
    } finally {
      offlineStore.set({ refreshing: false });
      running = null;
    }
  })();
  return running;
}

let timer: ReturnType<typeof setTimeout> | null = null;

/** Bring the copy up to date shortly: called after each change the app makes, so several changes in a row cost one fetch. */
export function scheduleOfflineRefresh(delayMs = 2000): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    // one that is under way may have read the catalogue before the change: let it finish, then fetch
    void (running ?? Promise.resolve()).then(() => { if (!connectionProblem()) void refreshOfflineCopy(); });
  }, delayMs);
}

/** Forget the copy (the server's address was changed). */
export async function clearOfflineCopy(): Promise<void> {
  offlineStore.set({ ...EMPTY });
  try { await AsyncStorage.multiRemove([COPY_KEY, META_KEY]); } catch { /* nothing stored */ }
}

/** A read the phone can answer itself when the server cannot be reached (`lib/offline-read.ts` says how). */
export function readThrough<T>(fetcher: () => Promise<T>, local: (ix: OfflineIndex) => T | null | undefined): Promise<T> {
  return readThroughWith({ index: offlineStore.get().index, offline: !!connectionProblem(), unreachable: isUnreachable }, fetcher, local);
}
