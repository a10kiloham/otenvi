/**
 * The photos a container's items were read from ("Items from photo"), kept so the list can be checked
 * against them later and corrected by hand.
 *
 * `ContentsPhotos` is the section on a container's page: a strip of thumbnails, newest first. Opening
 * one shows the photo (pinch to zoom, to read a label) above the list of what was added from it;
 * tapping a row opens that item so it can be renamed, moved or deleted.
 *
 * `AddedFromPhoto` is the other way round, on an item's page: the photo that item was added from.
 */
import { Image } from 'expo-image';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ContentsPhoto, Item } from '@inventory/shared';
import { absUrl, errorMessage, thumbUrl } from '@/api/client';
import { endpoints, imageHeaders } from '@/api/endpoints';
import { keys, useContentsPhotos } from '@/api/queries';
import { Button, Card, Cell, Group, LinkButton, Row, Section, Txt } from '@/components/ui';
import { photoGoneText, photoItemLine, photoListTitle, photoWhen, sourcePhotoId } from '@/lib/contents-photo';
import { radius, space, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';

const TILE = 84;

/** One photo that can be pinched to zoom: reading a label is what it is kept for, so it is not scaled down first. */
function ZoomPhoto({ url, width, height }: { url: string; width: number; height: number }) {
  return (
    <ScrollView
      style={{ width, height, flexGrow: 0, flexShrink: 0, backgroundColor: '#000' }}
      contentContainerStyle={{ width, height }}
      maximumZoomScale={8}
      minimumZoomScale={1}
      bouncesZoom
      centerContent
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
    >
      <Image source={{ uri: absUrl(url) ?? undefined, headers: imageHeaders() }} style={{ width, height }} contentFit="contain" allowDownscaling={false} cachePolicy="memory-disk" />
    </ScrollView>
  );
}

/** The heading of a photo page: what it is, a muted line, and Done. */
function PhotoHeader({ title, line, onDone }: { title: string; line?: string; onDone: () => void }) {
  return (
    <Row gap={space.md} style={{ paddingHorizontal: space.lg, paddingVertical: space.md, justifyContent: 'space-between' }}>
      <View style={{ flex: 1 }}>
        <Txt weight="700" size={17} numberOfLines={1}>{title}</Txt>
        {line ? <Txt muted size={12} numberOfLines={1}>{line}</Txt> : null}
      </View>
      <LinkButton title="Done" onPress={onDone} hitSlop={14} />
    </Row>
  );
}

export function ContentsPhotos({ containerId, containerName }: { containerId: string; containerName: string }) {
  const t = useTheme();
  const qc = useQueryClient();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const photos = useContentsPhotos(containerId);
  const [openId, setOpenId] = useState<string | null>(null);
  const list = photos.data ?? [];
  if (!list.length) return null;
  const at = list.findIndex((p) => p.id === openId);
  const photo: ContentsPhoto | null = at >= 0 ? list[at]! : null;
  const close = () => setOpenId(null);
  const openItem = (id: string) => {
    close();
    router.push({ pathname: '/item/[id]', params: { id } });
  };
  // the items added from a photo are not touched when the photo is deleted
  const remove = (ph: ContentsPhoto) => {
    const n = ph.items.length;
    Alert.alert('Delete this photo?', n ? `${n === 1 ? 'The item' : `The ${n} items`} added from it ${n === 1 ? 'stays' : 'stay'} in the list.` : undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          const next = list[at + 1] ?? list[at - 1] ?? null; // stay in the photos while there are any
          void endpoints
            .deletePhoto(ph.id)
            .then(() => {
              setOpenId(next?.id ?? null);
              void qc.invalidateQueries({ queryKey: keys.contentsPhotos(containerId) });
              toast('Photo deleted');
            })
            .catch((e) => toast(errorMessage(e), { kind: 'error' }));
        },
      },
    ]);
  };
  const gone = photo ? photoGoneText(photo) : null;

  return (
    <Section title={`Photos of the contents · ${list.length}`}>
      <Card style={{ gap: space.sm }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          {list.map((ph) => (
            <Pressable key={ph.id} onPress={() => setOpenId(ph.id)} accessibilityRole="imagebutton" accessibilityLabel={`Photo taken ${photoWhen(ph.created_at)}`} style={({ pressed }) => ({ width: TILE, height: TILE, borderRadius: radius.md, overflow: 'hidden', backgroundColor: t.elevated, opacity: pressed ? 0.7 : 1 })}>
              <Image source={{ uri: thumbUrl(ph.url, 240) ?? undefined, headers: imageHeaders() }} style={{ width: '100%', height: '100%' }} contentFit="cover" cachePolicy="memory-disk" />
            </Pressable>
          ))}
        </ScrollView>
        <Txt muted size={12}>Kept from "Items from photo". Open one to check the list against it.</Txt>
      </Card>

      <Modal visible={!!photo} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        {photo ? (
          <View style={{ flex: 1, backgroundColor: t.bg }}>
            <PhotoHeader title={`Photo of ${containerName}`} line={[list.length > 1 ? `${at + 1} of ${list.length}` : null, photoWhen(photo.created_at)].filter(Boolean).join(' · ')} onDone={close} />
            <ZoomPhoto key={photo.id} url={photo.url} width={width} height={Math.round(height * 0.42)} />
            <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: insets.bottom + space.xl }}>
              <Txt muted size={12} style={{ paddingHorizontal: 4 }}>Pinch the photo to zoom in. Tap an item to correct it.</Txt>
              {list.length > 1 ? (
                <Row gap={space.sm} style={{ marginTop: space.md }}>
                  <Button title="Newer" icon="chevron-back" small disabled={at === 0} onPress={() => setOpenId(list[at - 1]!.id)} style={{ flex: 1 }} />
                  <Button title="Older" icon="chevron-forward" small disabled={at === list.length - 1} onPress={() => setOpenId(list[at + 1]!.id)} style={{ flex: 1 }} />
                </Row>
              ) : null}
              <Section title={photoListTitle(photo)}>
                {photo.items.length ? (
                  <Group inset={14}>
                    {photo.items.map((it) => (
                      <Cell key={it.id} title={it.name} titleLines={2} subtitle={photoItemLine(it, containerId) || null} onPress={() => openItem(it.id)} />
                    ))}
                  </Group>
                ) : null}
                {gone ? <Txt muted size={13} style={{ marginTop: photo.items.length ? space.sm : 0, paddingHorizontal: 4 }}>{gone}</Txt> : null}
              </Section>
              <Button title="Delete photo" icon="trash-outline" variant="destructive" onPress={() => remove(photo)} style={{ marginTop: space.xl }} />
            </ScrollView>
          </View>
        ) : null}
      </Modal>
    </Section>
  );
}

/** On an item's page: the photo it was added from, when it came from "Items from photo" and the photo is still kept. */
export function AddedFromPhoto({ item }: { item: Pick<Item, 'name' | 'extra'> }) {
  const t = useTheme();
  const { width, height } = useWindowDimensions();
  const id = sourcePhotoId(item);
  const [gone, setGone] = useState(false); // the photo has been deleted since
  const [open, setOpen] = useState(false);
  if (!id || gone) return null;
  const url = `/api/photos/${id}`;
  return (
    <>
      <Group style={{ marginTop: space.md }}>
        <Cell
          title="Photo it was added from"
          subtitle="Check the name against it"
          left={<Image source={{ uri: thumbUrl(url, 160) ?? undefined, headers: imageHeaders() }} style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: t.elevated }} contentFit="cover" cachePolicy="memory-disk" onError={() => setGone(true)} />}
          onPress={() => setOpen(true)}
        />
      </Group>
      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, backgroundColor: t.bg }}>
          <PhotoHeader title={item.name} line="The photo it was added from. Pinch to zoom in." onDone={() => setOpen(false)} />
          <ZoomPhoto url={url} width={width} height={Math.round(height * 0.72)} />
        </View>
      </Modal>
    </>
  );
}
