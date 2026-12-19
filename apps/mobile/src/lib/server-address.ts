/**
 * Which of the server's addresses the app talks to (pure).
 *
 * The server can be reached two ways. The home address works on the home network; from anywhere else
 * the proxy in front of it asks for a sign-in, which the app cannot do. The Tailscale address works
 * wherever the phone has Tailscale switched on, and nowhere else. The app uses whichever answers and
 * changes over by itself, so the person never has to retype an address when they leave the house.
 */

/** `signin`: the proxy in front of the server refused the app. `network`: no answer at all. */
export type Failure = 'network' | 'signin';

export interface Addresses {
  home: string;
  /** empty or null: there is only the home address */
  tailscale?: string | null;
}

const tidy = (u: string | null | undefined) => (u ?? '').trim().replace(/\/+$/, '');

/** The addresses there are, home first, without repeats. */
export function allAddresses(a: Addresses): string[] {
  return [tidy(a.home), tidy(a.tailscale)].filter((u, i, arr) => !!u && arr.indexOf(u) === i);
}

/** The addresses to try for a request: the one in use first, then the other. */
export function addressOrder(a: Addresses, inUse: string | null | undefined): string[] {
  const all = allAddresses(a);
  const cur = tidy(inUse);
  return cur && all.includes(cur) ? [cur, ...all.filter((u) => u !== cur)] : all;
}

/**
 * Whether a request that failed at one address may be sent again to the other.
 *
 * A sign-in refusal comes from the proxy, so the server never saw the request: sending it again is
 * safe whatever it was. With no answer at all, the server may still have acted on it, so only a read
 * is sent again; a save that might have happened is never repeated.
 */
export function mayResend(failure: Failure, method: string | undefined): boolean {
  if (failure === 'signin') return true;
  const m = (method ?? 'GET').toUpperCase();
  return m === 'GET' || m === 'HEAD';
}

/** What to report when no address got a request through: a sign-in refusal says more than silence. */
export function worstFailure(failures: Failure[]): Failure {
  return failures.includes('signin') ? 'signin' : 'network';
}

/** How an address is named to the person. */
export function addressName(a: Addresses, url: string | null | undefined): 'home' | 'tailscale' | null {
  const u = tidy(url);
  if (!u) return null;
  if (u === tidy(a.home)) return 'home';
  return u === tidy(a.tailscale) ? 'tailscale' : null;
}

/** An address as a row shows it: the host only ("https://inventory.example.com/" → "inventory.example.com"). */
export function hostOf(url: string | null | undefined): string {
  return tidy(url).replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/\/.*$/, '');
}

/** The line under "Server" in Settings: how the app is connected, then the address it talks to (the state first, so a long address is what gets cut). */
export function serverLine(a: Addresses, inUse: string | null | undefined, offline: boolean): string {
  const using = addressName(a, inUse) ? tidy(inUse) : tidy(a.home);
  if (!using) return 'No address set';
  const how = offline ? 'Not connected' : addressName(a, using) === 'tailscale' ? 'Connected by Tailscale' : 'Connected at home';
  return `${how} · ${hostOf(using)}`;
}
