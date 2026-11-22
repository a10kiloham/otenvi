/**
 * "Items from photo" for a container: each photo (camera or library, several in a row) goes to the
 * server, which creates one item per distinct thing it sees (best guess or category when unsure) and
 * skips names the container already has. The sheet lists what was created, lets the user remove a
 * wrong one, open an item to fix it, and add another photo. The server keeps every photo with the
 * container before it reads it, so the list can be checked against it later, and a photo whose
 * reading failed is not lost: it can be read again from the photos (`app/photos`).
 */
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import type { DetectedItem } from '@inventory/shared';
import { ApiError, errorMessage } from '@/api/client';
import { endpoints, imageFormData } from '@/api/endpoints';
import { invalidateContainers, invalidateItem, keys } from '@/api/queries';
import { BottomSheet } from '@/components/BottomSheet';
import { Button, IconButton, LinkButton, Row, Txt } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { choosePhotos } from '@/lib/pick-photo';
import { space, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { useSettings } from '@/store/settings';

interface Entry extends DetectedItem { key: string; removed?: boolean }

/** What the sheet says about the photos once they have been sent: they are kept, read or not. */
function keptText(read: number, unread: number, containerName: string): string {
  const n = read + unread;
  const kept = `${n === 1 ? 'The photo is' : 'The photos are'} kept with ${containerName}`;
  if (!unread) return `${kept}, to check this list against later.`;
  if (!read) return `${kept}. ${n === 1 ? 'It was' : 'They were'} not read: open ${n === 1 ? 'it' : 'them'} to read ${n === 1 ? 'it' : 'them'} again.`;
  return `${kept}. ${unread === 1 ? 'One was' : `${unread} were`} not read: open ${unread === 1 ? 'it' : 'them'} to read ${unread === 1 ? 'it' : 'them'} again.`;
}

export function ItemsFromPhotoSheet({ containerId, containerName, uris, onClose, onSeePhotos }: { containerId: string; containerName: string; uris: string[] | null; onClose: () => void; /** close the sheet and open the photos kept with this container */ onSeePhotos?: () => void }) {
  const t = useTheme();
  const qc = useQueryClient();
  const router = useRouter();
  const provider = useSettings((s) => s.aiProvider);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [pending, setPending] = useState(0);
  const [photosDone, setPhotosDone] = useState(0);
  const [cost, setCost] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [keptUnread, setKeptUnread] = useState(0); // photos the server kept although it could not read them
  const started = useRef<string[] | null>(null);

  const run = useCallback(async (list: string[]) => {
    setError(null);
    setPending((n) => n + list.length);
    for (const uri of list) {
      try {
        const fd = imageFormData(uri);
        if (provider) fd.append('provider', provider);
        const r = await endpoints.itemsFromPhoto(containerId, fd);
        setEntries((cur) => [...cur, ...r.detected.map((d, i) => ({ ...d, key: `${Date.now()}-${i}-${d.name}` }))]);
        setCost((c) => c + (r.usage?.cost_usd ?? 0));
        setPhotosDone((n) => n + 1);
        if (r.created) haptic.success();
        if (!r.detected.length) toast('Nothing recognisable in that photo', { kind: 'info' });
        invalidateContainers(qc, [containerId]);
        void qc.invalidateQueries({ queryKey: ['search'] });
        void qc.invalidateQueries({ queryKey: keys.keptPhotos });
      } catch (e) {
        setError(errorMessage(e));
        // the photo is stored before it is read: when the reading failed, the server says it is kept
        if (e instanceof ApiError && e.body?.details?.photo_id) {
          setKeptUnread((n) => n + 1);
          invalidateContainers(qc, [containerId]);
          void qc.invalidateQueries({ queryKey: keys.keptPhotos });
        }
      }
      setPending((n) => Math.max(0, n - 1));
    }
  }, [containerId, provider, qc]);

  // a new batch of picked photos opens the sheet; closing resets it
  useEffect(() => {
    if (uris && uris !== started.current) { started.current = uris; setEntries([]); setPhotosDone(0); setCost(0); setKeptUnread(0); void run(uris); }
    if (!uris) started.current = null;
  }, [uris, run]);

  const remove = async (e: Entry) => {
    if (!e.item) return;
    try {
      await endpoints.deleteItem(e.item.id);
      setEntries((cur) => cur.map((x) => (x.key === e.key ? { ...x, removed: true } : x)));
      invalidateItem(qc, e.item.id, [containerId]);
    } catch (err) { toast(errorMessage(err), { kind: 'error' }); }
  };

  const created = entries.filter((e) => e.item && !e.removed).length;
  const skipped = entries.filter((e) => !e.item).length;

  return (
    <BottomSheet visible={!!uris} onClose={onClose} title="Items from photo" height="80%">
      <View style={{ paddingHorizontal: space.lg, paddingTop: space.sm, gap: space.sm, flex: 1 }}>
        <Txt muted size={13}>
          {pending ? `Reading ${pending} photo${pending === 1 ? '' : 's'} for ${containerName}…` : `${created} item${created === 1 ? '' : 's'} added to ${containerName} from ${photosDone} photo${photosDone === 1 ? '' : 's'}${skipped ? ` · ${skipped} already there` : ''}${cost ? ` · $${cost.toFixed(3)}` : ''}`}
        </Txt>
        {error ? <Txt size={13} color={t.danger}>{error}</Txt> : null}
        {(photosDone || keptUnread) && !pending ? (
          <Row gap={space.md} style={{ justifyContent: 'space-between' }}>
            <Txt muted size={12} style={{ flex: 1 }}>{keptText(photosDone, keptUnread, containerName)}</Txt>
            {onSeePhotos ? <LinkButton title="See photos" onPress={onSeePhotos} /> : null}
          </Row>
        ) : null}
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 2, paddingBottom: space.md }}>
          {entries.map((e) => (
            <Row key={e.key} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: t.border, opacity: e.removed || !e.item ? 0.45 : 1 }}>
              <Ionicons name={e.removed ? 'close-circle-outline' : e.item ? 'checkmark-circle' : 'remove-circle-outline'} size={20} color={e.item && !e.removed ? t.success : t.muted} />
              <View style={{ flex: 1 }}>
                <Txt weight="600" size={14} numberOfLines={2}>{e.name}{e.quantity > 1 ? `  ×${e.quantity}` : ''}</Txt>
                <Txt muted size={12} numberOfLines={2}>{[e.removed ? 'removed' : e.skipped, e.category_path ?? (e.item ? 'no category' : null), e.confidence < 0.5 && e.item ? 'best guess' : null].filter(Boolean).join(' · ')}</Txt>
              </View>
              {e.item && !e.removed ? (
                <Row gap={0}>
                  <IconButton name="create-outline" size={20} onPress={() => { const id = e.item!.id; onClose(); router.push({ pathname: '/item/[id]', params: { id } }); }} />
                  <IconButton name="trash-outline" size={20} color={t.danger} onPress={() => void remove(e)} />
                </Row>
              ) : null}
            </Row>
          ))}
          {pending ? <Row style={{ paddingVertical: space.md, justifyContent: 'center' }}><ActivityIndicator color={t.accent} /><Txt muted size={13}>This can take up to a minute per photo</Txt></Row> : null}
        </ScrollView>
        <Row>
          <Button title="Another photo" icon="camera-outline" disabled={pending > 0} onPress={() => choosePhotos(`More of ${containerName}`, (more) => void run(more), { multiple: true })} style={{ flex: 1 }} />
          <Button title="Done" icon="checkmark" variant="primary" onPress={onClose} style={{ flex: 1 }} />
        </Row>
      </View>
    </BottomSheet>
  );
}
