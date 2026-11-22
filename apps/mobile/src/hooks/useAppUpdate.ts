/**
 * Keeping the app up to date without the person having to think about it.
 *
 * A newer version is fetched in the background when the app is started from nothing (expo-updates
 * does that itself) and, added here, each time the app comes back to the front. Once a newer version
 * is on the phone a pop-up offers to restart into it. The app never restarts unasked: a form may be
 * half filled in. "Later" is fine too; the new version is then used the next time the app starts.
 *
 * `useAppUpdate` is mounted once, at the root. `usePendingUpdate` tells a page (Settings) whether a
 * newer version is waiting.
 */
import * as Updates from 'expo-updates';
import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import { dueForCheck, shouldOffer } from '@/lib/app-update';
import { useForeground } from './useForeground';

/** Restart into the version that has been downloaded. */
export function restartIntoUpdate(): void {
  void Updates.reloadAsync().catch(() => {});
}

/** Whether a newer version is on the phone, waiting for a restart. */
export function usePendingUpdate(): boolean {
  return Updates.useUpdates().isUpdatePending;
}

export function useAppUpdate(): void {
  const { isUpdatePending, downloadedUpdate, isStartupProcedureRunning } = Updates.useUpdates();
  const offered = useRef<string | null>(null);
  // the start-up look counts as a look: the first one of our own waits a little
  const lastLook = useRef<number | null>(Date.now());
  const looking = useRef(false);
  const starting = useRef(isStartupProcedureRunning);
  starting.current = isStartupProcedureRunning;

  useForeground(() => {
    if (!Updates.isEnabled || __DEV__ || looking.current || starting.current) return;
    if (!dueForCheck(Date.now(), lastLook.current)) return;
    looking.current = true;
    lastLook.current = Date.now();
    void (async () => {
      try {
        const r = await Updates.checkForUpdateAsync();
        if (r.isAvailable) await Updates.fetchUpdateAsync(); // `isUpdatePending` turns true when it is on the phone
      } catch {
        /* no connection, or Expo not reachable: look again next time */
      } finally {
        looking.current = false;
      }
    })();
  });

  const updateId = downloadedUpdate?.updateId;
  useEffect(() => {
    if (!shouldOffer(isUpdatePending, updateId, offered.current)) return;
    offered.current = updateId ?? 'pending';
    Alert.alert('Update ready', 'A newer version of Otenvi has been downloaded. Restart now to use it?\n\nAnything typed on this page and not yet saved would be lost.', [
      { text: 'Later', style: 'cancel' },
      { text: 'Restart', onPress: restartIntoUpdate },
    ]);
  }, [isUpdatePending, updateId]);
}
