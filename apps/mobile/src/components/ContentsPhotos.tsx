/**
 * The photos kept with a container: the ones its items were read from ("Items from photo"), the ones
 * added only to be kept, and its own photo. They are its history in photos, to look at later, to
 * check the list against, or to have read (again).
 *
 * `ContentsPhotosRow` is the row on every container's page that opens them (`app/photos`): the
 * gallery, where a photo can be added, and from there one photo with the list of what was added from it.
 *
 * `AddedFromPhoto` is the other way round, on an item's page: the photo that item was added from.
 *
 * `ZoomPhoto` is the photo itself, as the photo page shows it.
 */
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ScrollView } from 'react-native';
import type { Item } from '@inventory/shared';
import { absUrl, thumbUrl } from '@/api/client';
import { imageHeaders } from '@/api/endpoints';
import { useContentsPhotos } from '@/api/queries';
import { Cell, Group } from '@/components/ui';
import { Ionicons } from '@expo/vector-icons';
import { View } from 'react-native';
import { photosRowLine, sourcePhotoId } from '@/lib/contents-photo';
import { space, useTheme } from '@/lib/theme';

/** One photo that can be pinched to zoom: reading a label is what it is kept for, so it is not scaled down first. */
export function ZoomPhoto({ url, width, height }: { url: string; width: number; height: number }) {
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

/** A small square of a kept photo, in front of a row. */
function Thumb({ url }: { url: string }) {
  const t = useTheme();
  return <Image source={{ uri: thumbUrl(url, 160) ?? undefined, headers: imageHeaders() }} style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: t.elevated }} contentFit="cover" cachePolicy="memory-disk" />;
}

/** On every container's page: one row that opens the photos kept with it (also when there are none yet: that is where one is added). */
export function ContentsPhotosRow({ containerId }: { containerId: string }) {
  const t = useTheme();
  const router = useRouter();
  const photos = useContentsPhotos(containerId);
  const list = photos.data ?? [];
  return (
    <Group style={{ marginTop: space.sm }}>
      <Cell
        title="Photos"
        subtitle={photos.data ? photosRowLine(list) : photos.isLoading ? 'Loading…' : 'Shown when connected to the server'}
        left={list.length ? <Thumb url={list[0]!.url} /> : <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: t.elevated, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="images-outline" size={20} color={t.muted} /></View>}
        onPress={() => router.push({ pathname: '/photos', params: { container: containerId } })}
      />
    </Group>
  );
}

/** On an item's page: the photo it was added from, when it came from "Items from photo" and the photo is still kept. */
export function AddedFromPhoto({ item }: { item: Pick<Item, 'extra'> }) {
  const t = useTheme();
  const router = useRouter();
  const id = sourcePhotoId(item);
  const [gone, setGone] = useState(false); // the photo has been deleted since
  if (!id || gone) return null;
  return (
    <Group style={{ marginTop: space.md }}>
      <Cell
        title="Photo it was added from"
        subtitle="Check the name against it"
        left={<Image source={{ uri: thumbUrl(`/api/photos/${id}`, 160) ?? undefined, headers: imageHeaders() }} style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: t.elevated }} contentFit="cover" cachePolicy="memory-disk" onError={() => setGone(true)} />}
        onPress={() => router.push({ pathname: '/photos/[id]', params: { id } })}
      />
    </Group>
  );
}
