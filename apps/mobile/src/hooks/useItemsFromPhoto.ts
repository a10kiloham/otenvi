/**
 * "Items from photo" for one container: photos go to the server, which keeps each one with the
 * container and creates an item per distinct thing the AI sees in it.
 *
 * Photos are read side by side, up to `AT_ONCE` at a time, and more can be added while others are
 * still being read: the camera stays open and each picture starts being read the moment it is taken.
 * The server never creates a name twice in one container, also when two photos that show the same
 * thing are read at the same moment.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';
import type { DetectedItem } from '@inventory/shared';
import { ApiError, errorMessage } from '@/api/client';
import { endpoints, imageFormData } from '@/api/endpoints';
import { invalidateContainers, invalidateItem, keys } from '@/api/queries';
import { haptic } from '@/lib/haptics';
import { createPool } from '@/lib/pool';
import { toast } from '@/lib/toast';
import { useSettings } from '@/store/settings';

/** How many photos the AI reads at the same time. */
export const AT_ONCE = 4;

export interface PhotoEntry extends DetectedItem { key: string; removed?: boolean }

export function useItemsFromPhoto(containerId: string) {
  const qc = useQueryClient();
  const provider = useSettings((s) => s.aiProvider);
  const [entries, setEntries] = useState<PhotoEntry[]>([]);
  const [pending, setPending] = useState(0);
  const [photosDone, setPhotosDone] = useState(0);
  const [cost, setCost] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [keptUnread, setKeptUnread] = useState(0); // photos the server kept although it could not read them
  const pool = useRef(createPool(AT_ONCE));
  const run = useRef(0); // a reset starts a new run: answers of the one before are no longer shown
  const seq = useRef(0);

  const readOne = useCallback(async (uri: string, mine: number) => {
    try {
      const fd = imageFormData(uri);
      if (provider) fd.append('provider', provider);
      const r = await endpoints.itemsFromPhoto(containerId, fd);
      invalidateContainers(qc, [containerId]);
      void qc.invalidateQueries({ queryKey: ['search'] });
      void qc.invalidateQueries({ queryKey: keys.keptPhotos });
      if (mine !== run.current) return;
      setEntries((cur) => [...cur, ...r.detected.map((d) => ({ ...d, key: `e${seq.current++}` }))]);
      setCost((c) => c + (r.usage?.cost_usd ?? 0));
      setPhotosDone((n) => n + 1);
      if (r.created) haptic.success();
    } catch (e) {
      // the photo is stored before it is read: when the reading failed, the server says it is kept
      const kept = e instanceof ApiError && !!e.body?.details?.photo_id;
      if (kept) { invalidateContainers(qc, [containerId]); void qc.invalidateQueries({ queryKey: keys.keptPhotos }); }
      if (mine !== run.current) return;
      setError(errorMessage(e));
      if (kept) setKeptUnread((n) => n + 1);
    } finally {
      if (mine === run.current) setPending((n) => Math.max(0, n - 1));
    }
  }, [containerId, provider, qc]);

  /** Send more photos; they are read side by side with the ones still being read. */
  const add = useCallback((uris: string[]) => {
    if (!uris.length) return;
    const mine = run.current;
    setError(null);
    setPending((n) => n + uris.length);
    for (const uri of uris) void pool.current.run(() => readOne(uri, mine));
  }, [readOne]);

  /** Start with an empty list (the sheet was closed). Photos still being read are finished and kept all the same. */
  const reset = useCallback(() => {
    run.current++;
    setEntries([]); setPending(0); setPhotosDone(0); setCost(0); setError(null); setKeptUnread(0);
  }, []);

  /** Delete an item that was just created (a wrong one). */
  const remove = useCallback(async (e: PhotoEntry) => {
    if (!e.item) return;
    try {
      await endpoints.deleteItem(e.item.id);
      setEntries((cur) => cur.map((x) => (x.key === e.key ? { ...x, removed: true } : x)));
      invalidateItem(qc, e.item.id, [containerId]);
    } catch (err) { toast(errorMessage(err), { kind: 'error' }); }
  }, [containerId, qc]);

  const created = entries.filter((e) => e.item && !e.removed).length;
  const skipped = entries.filter((e) => !e.item).length;
  return { entries, pending, photosDone, cost, error, keptUnread, created, skipped, sent: pending + photosDone + keptUnread, add, reset, remove };
}

export type ItemsFromPhoto = ReturnType<typeof useItemsFromPhoto>;
