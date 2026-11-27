/**
 * The server an install was using, from what it kept about it: the address of its last sync, else
 * the one in use. The app once came with its maker's server built in and stored the address only
 * when it was changed; `loadSettings` uses this so such an install keeps its server. Pure.
 */
export function addressKept(kept: { serverSync?: { serverUrl?: string } | null; addressInUse?: string | null }): string | null {
  const tidy = (u: unknown) => (typeof u === 'string' ? u.trim().replace(/\/+$/, '') : '');
  return tidy(kept.serverSync?.serverUrl) || tidy(kept.addressInUse) || null;
}
