/**
 * Whether the phone is on Wi-Fi or on a mobile connection.
 *
 * This needs the `expo-network` part of the app, which is only in builds made after 2026-11-22. In
 * an older build the answer is `unknown`, and the app is as careful as on a mobile connection.
 * The part is looked up by name: importing `expo-network` itself would stop an older build at start-up.
 */
import { requireOptionalNativeModule } from 'expo';
import { networkKindOf, type NetworkKind } from './reconnect';

interface NativeNetwork {
  getNetworkStateAsync?: () => Promise<{ type?: string; isConnected?: boolean }>;
  addListener?: (event: string, fn: (s: { type?: string; isConnected?: boolean }) => void) => { remove: () => void };
}

let native: NativeNetwork | null | undefined;
function mod(): NativeNetwork | null {
  if (native === undefined) {
    try { native = requireOptionalNativeModule<NativeNetwork>('ExpoNetwork'); } catch { native = null; }
  }
  return native ?? null;
}

export async function networkKind(): Promise<NetworkKind> {
  try {
    const m = mod();
    return m?.getNetworkStateAsync ? networkKindOf(await m.getNetworkStateAsync()) : 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Told each time the phone changes network (joins Wi-Fi, loses signal). Nothing happens in a build that cannot tell. */
export function onNetworkChange(fn: (kind: NetworkKind) => void): () => void {
  try {
    const sub = mod()?.addListener?.('onNetworkStateChanged', (s) => fn(networkKindOf(s)));
    return () => { try { sub?.remove(); } catch { /* already gone */ } };
  } catch {
    return () => {};
  }
}
