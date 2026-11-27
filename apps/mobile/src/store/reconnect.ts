/**
 * Being not connected, and getting connected again.
 *
 * The app is "not connected" from the moment a request gets no answer from the server
 * (`lib/connection.ts`). From then on it asks at intervals whether the server is back
 * (`lib/reconnect.ts` says when, and when to stop on a mobile connection), and asks at once when the
 * app comes back to the front, when the phone changes network, and when the person taps "Try again".
 * Once the server answers, everything shown from the phone's copy is loaded from the server again.
 */
import type { QueryClient } from '@tanstack/react-query';
import { AppState } from 'react-native';
import { baseUrl, hasServer, lookForServer, markUnreachable, onServerWrite } from '@/api/client';
import { onConnectionChange, type ConnectionProblem } from '@/lib/connection';
import { networkKind, onNetworkChange } from '@/lib/network-type';
import { nextCheckDelay, type NetworkKind } from '@/lib/reconnect';
import { createStore, useStore } from '@/lib/store';
import { toast } from '@/lib/toast';
import { refreshOfflineCopy, scheduleOfflineRefresh } from './offline';

export interface Reconnect {
  /** the server cannot be reached right now */
  offline: boolean;
  problem: ConnectionProblem | null;
  /** a check is under way */
  checking: boolean;
  /** when the next check comes (ms since 1970); null: none planned */
  nextCheckAt: number | null;
  /** the checks have stopped: not on Wi-Fi, and not connected for a while */
  stopped: boolean;
  network: NetworkKind;
}

export const reconnectStore = createStore<Reconnect>({ offline: false, problem: null, checking: false, nextCheckAt: null, stopped: false, network: 'unknown' });

export function useReconnect<R = Reconnect>(selector?: (s: Reconnect) => R): R {
  return useStore(reconnectStore, selector);
}

/** How long the app must have been not connected before "Connected again" is worth saying. */
const WORTH_SAYING_MS = 3000;
/** Coming to the front: how long the phone gets to rejoin its network before a missed check counts. */
const REJOIN_MS = 2500;
/** While connected and open, see now and then whether the catalogue changed elsewhere (the web page). */
const COPY_EVERY_MS = 10 * 60_000;

let since = 0; // when the connection was lost, or the checks were started again
let lostAt = 0;
let checks = 0;
let plans = 0; // only the newest plan sets a timer
let timer: ReturnType<typeof setTimeout> | null = null;

function clear() {
  plans++;
  if (timer) clearTimeout(timer);
  timer = null;
}

function restart() {
  since = Date.now();
  checks = 0;
}

async function plan(): Promise<void> {
  clear();
  const mine = plans;
  const network = await networkKind();
  if (mine !== plans || !reconnectStore.get().offline || AppState.currentState === 'background') return;
  const delay = nextCheckDelay(checks, Date.now() - since, network);
  if (delay === null) {
    reconnectStore.set({ nextCheckAt: null, stopped: true, network });
    return;
  }
  reconnectStore.set({ nextCheckAt: Date.now() + delay, stopped: false, network });
  timer = setTimeout(() => void check(), delay);
}

/**
 * Ask every address whether the server is there. `patient`: the app has just come to the front and
 * was connected before; the phone often needs a moment to rejoin its network, so one miss is not yet
 * "not connected" and is tried once more.
 */
async function check(patient = false): Promise<boolean> {
  if (!hasServer()) return false; // a fresh install: there is nothing to look for yet
  clear();
  reconnectStore.set({ checking: true, nextCheckAt: null });
  let r = await lookForServer();
  if (!r.url && patient) {
    await new Promise((done) => setTimeout(done, REJOIN_MS));
    r = await lookForServer();
  }
  checks++;
  reconnectStore.set({ checking: false });
  if (r.url) return true;
  markUnreachable(r.failure ?? 'network'); // the listener in startReconnect plans the next check if this is news
  if (reconnectStore.get().offline) void plan();
  return false;
}

/** "Try again": check now, and start the intervals over. */
export async function checkNow(): Promise<boolean> {
  restart();
  reconnectStore.set({ stopped: false });
  return check();
}

/** Whether the app knows it is not connected. */
export function isOffline(): boolean {
  return reconnectStore.get().offline;
}

/** Start watching the connection. Called once, when the app starts; returns how to stop. */
export function startReconnect(qc: QueryClient): () => void {
  const offConnection = onConnectionChange((p) => {
    const was = reconnectStore.get().offline;
    if (p) {
      reconnectStore.set({ offline: true, problem: p });
      if (!was) { lostAt = Date.now(); restart(); void plan(); }
      return;
    }
    clear();
    reconnectStore.set({ offline: false, problem: null, nextCheckAt: null, stopped: false });
    if (!was) return;
    if (Date.now() - lostAt >= WORTH_SAYING_MS) toast('Connected again', { kind: 'success' });
    void qc.invalidateQueries(); // what was shown from the phone's copy is loaded from the server again
    void refreshOfflineCopy();
  });

  let was = AppState.currentState;
  const appState = AppState.addEventListener('change', (now) => {
    // nothing runs while the app is away; coming back starts over
    if (now === 'background') { clear(); reconnectStore.set({ nextCheckAt: null }); }
    if (now === 'active' && was === 'background') {
      const before = baseUrl();
      const wasOffline = reconnectStore.get().offline;
      restart();
      void check(!wasOffline).then((ok) => {
        if (!ok || wasOffline) return; // found again after being lost: the listener above has reloaded everything
        // the page in front was loaded through the other address: load it again through this one
        if (baseUrl() !== before) void qc.invalidateQueries({ type: 'active' });
        void refreshOfflineCopy();
      });
    }
    if (now === 'active' || now === 'background') was = now;
  });

  // joining Wi-Fi or getting signal back is the moment to look again (only a build that can tell reports it)
  const offNetwork = onNetworkChange((kind) => {
    reconnectStore.set({ network: kind });
    if (reconnectStore.get().offline && kind !== 'none' && AppState.currentState !== 'background') void checkNow();
  });

  const offWrite = onServerWrite(() => scheduleOfflineRefresh());
  const every = setInterval(() => {
    if (!reconnectStore.get().offline && AppState.currentState === 'active') void refreshOfflineCopy();
  }, COPY_EVERY_MS);
  void networkKind().then((network) => reconnectStore.set({ network }));

  return () => {
    offConnection();
    appState.remove();
    offNetwork();
    offWrite();
    clearInterval(every);
    clear();
  };
}
