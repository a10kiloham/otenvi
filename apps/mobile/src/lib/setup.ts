/** Wording of the first page of a fresh install (`components/Setup.tsx`). Pure. */
import type { ConnectionProblem } from '@/lib/connection';

/** What to say when the address typed in did not lead to a server. */
export function setupFailureText(failure: ConnectionProblem, hasKey: boolean): string {
  if (failure === 'signin') {
    return hasKey
      ? 'Something in front of the server refused the app. Check the access key against the one your proxy expects.'
      : 'Something in front of the server asked for a sign-in. If your proxy expects an access key, enter it below.';
  }
  return 'No answer from that address. Check the spelling, and that this phone is on a network that can reach the server.';
}

/** What a server that answered is described as. */
export function setupFoundText(p: { version: string; items: number; containers: number }): string {
  const n = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;
  return `Connected: version ${p.version}, ${n(p.items, 'item')} in ${n(p.containers, 'container')}.`;
}
