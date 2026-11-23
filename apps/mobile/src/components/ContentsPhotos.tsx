/**
 * The photos kept with a container: the ones its items were read from ("Items from photo"), the ones
 * added only to be kept, and its own photo. They are its history in photos, to look at later, to
 * check the list against, or to have read (again).
 *
 * `ContainerPhotos` is the section on every container's page, below its items, that shows them; the
 * full gallery (`app/photos`) is where a photo is added, and one photo opens with the list of what
 * was added from it.
 *
 * `AddedFromPhoto` is the other way round, on an item's page: the photo that item was added from.
 *
 * `ZoomPhoto` is the photo itself, as the photo page shows it.
 */
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import type { Item } from '@inventory/shared';
import { absUrl, thumbUrl } from '@/api/client';
import { imageHeaders } from '@/api/endpoints';
import { useContentsPhotos } from '@/api/queries';
import { Card, Cell, Group, LinkButton, Section, Txt } from '@/components/ui';
import { photoTileLine, sourcePhotoId } from '@/lib/contents-photo';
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

/** How many photos the section on a container's page shows before "See all". */
const SHOWN = 6;
const COLUMNS = 3;

/**
 * On every container's page, below its items: the photos kept with it, newest first, as a small
 * gallery. A tap opens a photo with what was added from it; "See all" opens the full gallery, where
 * photos are added, ticked, deleted or read again. Shown also when there are none yet.
 */
export function ContainerPhotos({ containerId }: { containerId: string }) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const t = useTheme();
  const photos = useContentsPhotos(containerId);
  const list = photos.data ?? [];
  const n = list.length;
  const tile = Math.floor((width - space.lg * 2 - space.sm * (COLUMNS - 1)) / COLUMNS);
  const all = () => router.push({ pathname: '/photos', params: { container: containerId } });
  return (
    <Section title={n ? `Photos · ${n}` : 'Photos'} right={<LinkButton title={n > SHOWN ? `See all ${n}` : n ? 'See all' : 'Add'} onPress={all} />}>
      {n ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          {list.slice(0, SHOWN).map((ph) => (
            <Pressable key={ph.id} onPress={() => router.push({ pathname: '/photos/[id]', params: { id: ph.id } })} accessibilityRole="imagebutton" accessibilityLabel={`Photo, ${photoTileLine(ph)}`} style={({ pressed }) => ({ width: tile, opacity: pressed ? 0.7 : 1 })}>
              <Image source={{ uri: thumbUrl(ph.url, 360) ?? undefined, headers: imageHeaders() }} style={{ width: tile, height: tile, borderRadius: 10, backgroundColor: t.elevated }} contentFit="cover" cachePolicy="memory-disk" />
              <Txt muted size={11} numberOfLines={1} style={{ marginTop: 4 }}>{photoTileLine(ph)}</Txt>
            </Pressable>
          ))}
        </View>
      ) : (
        <Card><Txt muted size={14} style={{ textAlign: 'center', paddingVertical: space.sm }}>{photos.data ? 'No photos yet. Every photo used for "Items from photo" is kept here.' : photos.isLoading ? 'Loading…' : 'Shown when connected to the server.'}</Txt></Card>
      )}
    </Section>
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
