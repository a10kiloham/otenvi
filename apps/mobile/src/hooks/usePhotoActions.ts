/**
 * What can be done with the photos kept with containers, one or several ticked in the gallery:
 * delete them, or have the AI read them (again). Both ask first. Also: adding photos to a container
 * only to keep them.
 *
 * Reading again is one request per photo, one after the other (each can take a minute); `reading`
 * says how far it is, and `stopReading` ends it after the photo being read. There is one such run
 * for the whole app, so every page that shows the photo shows that it is being read, and the run
 * carries on when the page that started it is left.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { Alert, type AlertButton } from 'react-native';
import type { ContentsPhoto } from '@inventory/shared';
import { errorMessage } from '@/api/client';
import { endpoints, imageFormData } from '@/api/endpoints';
import { invalidateContainers, invalidateKeptPhotos, keys } from '@/api/queries';
import { deletePhotosQuestion, photosKeptText, readAgainQuestion, readAgainText, type ReadAgainResult } from '@/lib/contents-photo';
import { haptic } from '@/lib/haptics';
import { createStore, useStore } from '@/lib/store';
import { toast } from '@/lib/toast';
import { useSettings } from '@/store/settings';

export interface ReadingNow {
  /** the photo being read */
  id: string;
  /** how many are finished, of how many */
  done: number;
  total: number;
}

const readStore = createStore<{ reading: ReadingNow | null }>({ reading: null });
const setReading = (reading: ReadingNow | null) => readStore.set({ reading });
const busy = { current: false };
const stop = { current: false };

export function usePhotoActions() {
  const qc = useQueryClient();
  const provider = useSettings((s) => s.aiProvider);
  const reading = useStore(readStore, (s) => s.reading);

  const read = useCallback(
    async (photos: ContentsPhoto[], replace: boolean, onDone?: (r: ReadAgainResult) => void) => {
      if (busy.current) return;
      busy.current = true;
      stop.current = false;
      const res: ReadAgainResult = { photos: 0, created: 0, removed: 0, failed: 0, error: null };
      for (let i = 0; i < photos.length && !stop.current; i++) {
        const ph = photos[i]!;
        setReading({ id: ph.id, done: i, total: photos.length });
        res.photos++;
        try {
          const r = await endpoints.readPhotoAgain(ph.id, { provider, replace });
          res.created += r.created;
          res.removed += r.removed ?? 0;
        } catch (e) {
          res.failed++;
          res.error = errorMessage(e);
        }
        // after each photo, so the lists fill in while the rest are read
        invalidateKeptPhotos(qc, [ph.owner_id], { itemsChanged: true });
      }
      busy.current = false;
      setReading(null);
      const said = readAgainText(res);
      if (said.bad) toast(said.text, { kind: 'error' });
      else { haptic.success(); toast(said.text, { kind: 'success' }); }
      onDone?.(res);
    },
    [provider, qc],
  );

  /** Ask, then read. A photo with items still in its container can be read afresh, which may delete some of them. */
  const readAgain = useCallback(
    (photos: ContentsPhoto[], onDone?: (r: ReadAgainResult) => void) => {
      if (!photos.length || busy.current) return;
      const ask = readAgainQuestion(photos);
      const buttons: AlertButton[] = [{ text: ask.add, onPress: () => void read(photos, false, onDone) }];
      if (ask.afresh) buttons.push({ text: ask.afresh, style: 'destructive', onPress: () => void read(photos, true, onDone) });
      buttons.push({ text: 'Cancel', style: 'cancel' });
      Alert.alert(ask.title, ask.message, buttons);
    },
    [read],
  );

  /** Ask, then delete. The items the photos produced stay. */
  const remove = useCallback(
    (photos: ContentsPhoto[], onDeleted?: () => void) => {
      if (!photos.length) return;
      const ask = deletePhotosQuestion(photos);
      Alert.alert(ask.title, ask.message, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            endpoints
              .deleteKeptPhotos(photos.map((p) => p.id))
              .then((r) => {
                haptic.success();
                qc.setQueryData<ContentsPhoto[]>(keys.keptPhotos, (old) => old?.filter((p) => !r.deleted.includes(p.id)));
                invalidateKeptPhotos(qc, photos.map((p) => p.owner_id));
                // a container's own photo was among them: its page no longer shows it
                if (photos.some((p) => p.is_main)) invalidateContainers(qc, photos.filter((p) => p.is_main).map((p) => p.owner_id));
                toast(r.deleted.length === 1 ? 'Photo deleted' : `${r.deleted.length} photos deleted`);
                onDeleted?.();
              })
              .catch((e) => toast(errorMessage(e), { kind: 'error' })), // nothing was deleted: the ticks stay, to try again
        },
      ]);
    },
    [qc],
  );

  /** Add photos to a container only to keep them (no reading): one upload each, then say how it went. */
  const keep = useCallback(
    async (containerId: string, uris: string[]) => {
      let kept = 0;
      let failed = 0;
      let why: string | null = null;
      for (const uri of uris) {
        try { await endpoints.keepContainerPhoto(containerId, imageFormData(uri)); kept++; }
        catch (e) { failed++; why = errorMessage(e); }
      }
      if (kept) invalidateKeptPhotos(qc, [containerId]);
      const said = photosKeptText(kept, failed);
      if (said.bad) toast(why ?? said.text, { kind: 'error' });
      else { haptic.success(); toast(said.text, { kind: 'success' }); }
    },
    [qc],
  );

  const stopReading = useCallback(() => { stop.current = true; }, []);
  return { reading, readAgain, remove, keep, stopReading };
}

export type PhotoActions = ReturnType<typeof usePhotoActions>;
