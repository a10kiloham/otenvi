/**
 * When to ask again whether the server can be reached, once it could not be (pure).
 *
 * The first check comes after a few seconds, each next one after twice as long, up to one every five
 * minutes. On Wi-Fi the checks go on at that rate for as long as the app is open. On a mobile
 * connection they stop about five minutes after the connection was lost: away from home the server
 * only comes back when the person does something (switches Tailscale on, walks back in), and the app
 * starts checking again by itself whenever it is opened or they ask.
 */

/** How the phone is connected, as far as the app can tell. `unknown`: this build of the app cannot tell. */
export type NetworkKind = 'wifi' | 'cellular' | 'none' | 'unknown';

/** What the phone's network part reports, read as one of the kinds above. */
export function networkKindOf(s: { type?: string | null; isConnected?: boolean | null } | null | undefined): NetworkKind {
  const type = String(s?.type ?? '').toUpperCase();
  if (type === 'NONE' || s?.isConnected === false) return 'none';
  if (type === 'WIFI' || type === 'ETHERNET') return 'wifi';
  if (type === 'CELLULAR') return 'cellular';
  return 'unknown';
}

/** Seconds to wait before each check; the last one repeats. */
export const CHECK_DELAYS_S = [5, 10, 20, 40, 80, 160, 300];

/** Not on Wi-Fi: no more checks once the connection has been lost for this long. */
export const MOBILE_LIMIT_MS = 5 * 60_000;

/** Whether the checks may go on without end. Only on Wi-Fi: anything else is treated as a mobile connection. */
export function keepsChecking(network: NetworkKind): boolean {
  return network === 'wifi';
}

/**
 * The wait before the next check, or `null` to stop checking.
 * `checksDone`: checks made since the connection was lost; `elapsedMs`: how long ago that was.
 */
export function nextCheckDelay(checksDone: number, elapsedMs: number, network: NetworkKind): number | null {
  if (!keepsChecking(network) && elapsedMs >= MOBILE_LIMIT_MS) return null;
  const s = CHECK_DELAYS_S[Math.min(Math.max(0, checksDone), CHECK_DELAYS_S.length - 1)]!;
  return s * 1000;
}

/** When every check falls (ms after the connection was lost) until they stop or `untilMs` is reached. */
export function checkTimes(network: NetworkKind, untilMs: number): number[] {
  const out: number[] = [];
  let at = 0;
  for (let n = 0; ; n++) {
    const d = nextCheckDelay(n, at, network);
    if (d === null || at + d > untilMs) return out;
    at += d;
    out.push(at);
  }
}

/** "in 40 s", "in 3 min": when the next check comes, for Settings. */
export function untilText(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  return s < 90 ? `in ${s} s` : `in ${Math.round(s / 60)} min`;
}
