/**
 * "Items from photo" for a container: the list of what the photos gave. Each photo (taken with the
 * camera that stays open, `PhotoBurst`, or chosen from the library) goes to the server, which creates
 * one item per distinct thing it sees (best guess or category when unsure) and skips names the
 * container already has; several photos are read side by side (`useItemsFromPhoto`), and the list
 * fills in as they come back. The sheet lets the user remove a wrong item, open one to fix it, and
 * add more photos, also while others are still being read. The server keeps every photo with the
 * container before it reads it, so the list can be checked against it later, and a photo whose
 * reading failed is not lost: it can be read again from the photos (`app/photos`).
 */
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { BottomSheet } from '@/components/BottomSheet';
import { Button, IconButton, LinkButton, Row, Txt } from '@/components/ui';
import type { ItemsFromPhoto } from '@/hooks/useItemsFromPhoto';
import { readingLine } from '@/lib/photo-burst';
import { space, useTheme } from '@/lib/theme';

/** What the sheet says about the photos once they have been sent: they are kept, read or not. */
function keptText(read: number, unread: number, containerName: string): string {
  const n = read + unread;
  const kept = `${n === 1 ? 'The photo is' : 'The photos are'} kept with ${containerName}`;
  if (!unread) return `${kept}, to check this list against later.`;
  if (!read) return `${kept}. ${n === 1 ? 'It was' : 'They were'} not read: open ${n === 1 ? 'it' : 'them'} to read ${n === 1 ? 'it' : 'them'} again.`;
  return `${kept}. ${unread === 1 ? 'One was' : `${unread} were`} not read: open ${unread === 1 ? 'it' : 'them'} to read ${unread === 1 ? 'it' : 'them'} again.`;
}

export function ItemsFromPhotoSheet({ visible, reading, containerName, onClose, onMore, onSeePhotos }: { visible: boolean; /** the photos being read and what came of them */ reading: ItemsFromPhoto; containerName: string; onClose: () => void; /** take or choose more photos for the same list */ onMore: () => void; /** close the sheet and open the photos kept with this container */ onSeePhotos?: () => void }) {
  const t = useTheme();
  const router = useRouter();
  const { entries, pending, photosDone, error, keptUnread, remove } = reading;

  return (
    <BottomSheet visible={visible} onClose={onClose} title="Items from photo" height="80%">
      <View style={{ paddingHorizontal: space.lg, paddingTop: space.sm, gap: space.sm, flex: 1 }}>
        <Txt muted size={13}>
          {readingLine(reading, containerName)}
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
          {pending ? <Row style={{ paddingVertical: space.md, justifyContent: 'center' }}><ActivityIndicator color={t.accent} /><Txt muted size={13}>The photos are read side by side; each can take up to a minute</Txt></Row> : null}
        </ScrollView>
        <Row>
          <Button title="More photos" icon="camera-outline" onPress={onMore} style={{ flex: 1 }} />
          <Button title="Done" icon="checkmark" variant="primary" onPress={onClose} style={{ flex: 1 }} />
        </Row>
      </View>
    </BottomSheet>
  );
}
