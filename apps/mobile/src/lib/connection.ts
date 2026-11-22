/**
 * Whether the app is getting through to the server (pure).
 *
 * Pages show what was last saved on the phone when a request fails, so a phone that cannot reach the
 * server looks as if it were working: lists open, forms fill in, and only saving fails. `noteRequest`
 * is told how each request ended and returns a sentence to show when reads start failing, so the
 * person hears about it before they try to change something.
 */

/** `signin`: something in front of the server (a login proxy) refused the app. `network`: no answer at all. */
export type ConnectionProblem = 'network' | 'signin';

/** After saying it once, stay quiet this long even if the connection comes and goes. */
export const QUIET_MS = 2 * 60_000;

let problem: ConnectionProblem | null = null;
let toldAt = Number.NEGATIVE_INFINITY;
const listeners = new Set<(p: ConnectionProblem | null) => void>();

/** Be told when the app loses the server, when the reason changes, and when it has the server again (`null`). */
export function onConnectionChange(fn: (p: ConnectionProblem | null) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** `tailscale`: the app also has a Tailscale address for the server, and that did not answer either. */
export interface ProblemContext { tailscale?: boolean }

/** Why a request did not get through, as shown for the action that failed. */
export function problemText(p: ConnectionProblem, ctx: ProblemContext = {}): string {
  if (p !== 'signin') return 'Cannot reach the server';
  if (ctx.tailscale) return 'The phone is away from the home network and Tailscale is not connected. Turn Tailscale on and try again.';
  return 'The server asked for a sign-in, which the app cannot do. The phone is probably not on the home network.';
}

/** A 401 or 403 is never the server's own answer (it asks for no sign-in): it comes from the proxy in front of it. */
export function isSignInRefusal(status: number): boolean {
  return status === 401 || status === 403;
}

/** A 502 or 503 is the proxy saying the server behind it is not running (it is restarting): no answer from the server either. */
export function isServerDown(status: number): boolean {
  return status === 502 || status === 503;
}

/**
 * Record how a request ended (`null`: the server answered). Returns what to tell the person, or null.
 * Only a failed read (`announce`) is announced: an action that fails says so itself.
 */
export function noteRequest(outcome: ConnectionProblem | null, opts: { announce?: boolean; now?: number } & ProblemContext = {}): string | null {
  const was = problem;
  problem = outcome;
  if (outcome !== was) for (const l of [...listeners]) l(outcome);
  if (!outcome || outcome === was || !opts.announce) return null;
  const now = opts.now ?? Date.now();
  if (now - toldAt < QUIET_MS) return null;
  toldAt = now;
  if (outcome !== 'signin') return 'Not connected: cannot reach the server, so you are seeing what was saved on this phone.';
  if (opts.tailscale) return 'Not connected: the phone is away from the home network and Tailscale is not connected, so you are seeing what was saved on this phone. Turn Tailscale on to connect.';
  return 'Not connected: the server is asking for a sign-in, so you are seeing what was saved on this phone. It is probably not on the home network.';
}

/** The current problem, if the last request did not get through. */
export function connectionProblem(): ConnectionProblem | null {
  return problem;
}

/** For tests. */
export function resetConnection() {
  problem = null;
  toldAt = Number.NEGATIVE_INFINITY;
  listeners.clear();
}
