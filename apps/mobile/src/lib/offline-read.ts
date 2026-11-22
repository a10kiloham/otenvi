/**
 * Not connected: where a read gets its answer from, and what the app says about it (pure).
 */
import { relTime } from './format';
import { untilText } from './reconnect';

export interface ReadFrom<IX> {
  /** the phone's own copy of the catalogue, if it has one */
  index: IX | null;
  /** the app knows it is not connected */
  offline: boolean;
  /** whether an error means the request got no answer from the server */
  unreachable: (e: unknown) => boolean;
}

/**
 * A read the phone can answer itself. While the app knows it is not connected the answer comes from
 * the copy at once (no waiting for a request that cannot get through); otherwise the server is asked,
 * and the copy answers if the request does not get through. `local` returns null for what the copy
 * does not hold: then the server is asked whatever the state, and its failure is the failure.
 */
export async function readThroughWith<T, IX>(from: ReadFrom<IX>, fetcher: () => Promise<T>, local: (ix: IX) => T | null | undefined): Promise<T> {
  const ix = from.index;
  if (ix && from.offline) {
    const v = local(ix);
    if (v !== null && v !== undefined) return v;
  }
  try {
    return await fetcher();
  } catch (e) {
    if (ix && from.unreachable(e)) {
      const v = local(ix);
      if (v !== null && v !== undefined) return v;
    }
    throw e;
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The line on a page shown from the copy. `checkedAt`: when the copy was last the same as the server's (null: no copy). */
export function offlineNoteText(checkedAt: string | null): string {
  return checkedAt ? `Not connected. Showing what was saved on this phone ${relTime(checkedAt)}.` : 'Not connected, and nothing is saved on this phone yet.';
}

/** Settings: what is saved, in one sentence. */
export function copyText(copy: { checkedAt: string | null; items: number; containers: number }): string {
  if (!copy.checkedAt) return 'Nothing is saved on this phone yet.';
  return `${plural(copy.items, 'item')} and ${plural(copy.containers, 'container')} are saved on this phone (${relTime(copy.checkedAt)}).`;
}

/** Settings: where the connection stands, in one sentence. */
export function connectionText(r: { offline: boolean; checking: boolean; nextCheckAt: number | null; stopped: boolean }, now: number): string {
  if (!r.offline) return 'Connected. The copy is kept up to date by itself, so Find and Places still work when the server cannot be reached.';
  if (r.checking) return 'Not connected. Looking for the server now.';
  if (r.nextCheckAt) return `Not connected. The app looks for the server again ${untilText(r.nextCheckAt - now)}.`;
  if (r.stopped) return 'Not connected. The app has stopped looking by itself; it looks again when you come back to it.';
  return 'Not connected.';
}
