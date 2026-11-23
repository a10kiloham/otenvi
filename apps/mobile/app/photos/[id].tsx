/**
 * One photo kept with a container (used for "Items from photo", added only to be kept, or the
 * container's own): the photo (pinch to zoom, to read a label) above the list
 * of what was added from it. A tap on a row opens that item to correct it; coming back lands here
 * again, on the same photo.
 *
 * "Read again" has the AI read the photo once more (it asks first how), "Delete photo" removes it and
 * leaves its items. The two arrows walk through the photos of the same container, newest first, or
 * through all of them when the photo was opened from the gallery of everything (`scope=all`).
 */
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorMessage } from '@/api/client';
import { useKeptPhotos } from '@/api/queries';
import { ZoomPhoto } from '@/components/ContentsPhotos';
import { OfflineNote } from '@/components/OfflineNote';
import { Button, Cell, Empty, Group, IconButton, Loading, Row, Screen, Section, Txt } from '@/components/ui';
import { usePhotoActions } from '@/hooks/usePhotoActions';
import { lastReadText, photoGoneText, photoItemLine, photoKeptOnly, photoListTitle, photoUnread, photoWhen } from '@/lib/contents-photo';
import { space, useTheme } from '@/lib/theme';

export default function PhotoScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { id, scope } = useLocalSearchParams<{ id: string; scope?: string }>();
  const kept = useKeptPhotos();
  const act = usePhotoActions();
  // an item opened from here may have been renamed, moved or deleted
  const refetch = kept.refetch;
  useFocusEffect(useCallback(() => { void refetch(); }, [refetch]));

  const all = kept.data ?? [];
  const photo = all.find((p) => p.id === id) ?? null;
  if (!photo) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'Photo' }} />
        {!kept.data && kept.isLoading ? <Loading /> : <Empty icon="image-outline" title={kept.data ? 'This photo is no longer kept' : 'The photo could not be loaded'} hint={kept.data ? 'It has been deleted. The items added from it are still in their lists.' : kept.error ? errorMessage(kept.error) : undefined} />}
      </Screen>
    );
  }
  const list = scope === 'all' ? all : all.filter((p) => p.owner_id === photo.owner_id);
  const at = list.findIndex((p) => p.id === photo.id);
  const go = (to: string) => router.setParams({ id: to });
  const reading = act.reading?.id === photo.id;
  const gone = photoUnread(photo) ? null : photoGoneText(photo);
  const read = lastReadText(photo);
  const keptOnly = photoKeptOnly(photo);
  // stay in the photos while there are any: the next older one, else the next newer one, else back to where this was opened from
  const remove = () =>
    act.remove([photo], () => {
      const next = list[at + 1] ?? list[at - 1] ?? null;
      if (next) go(next.id);
      else router.back();
    });

  return (
    <Screen padded={false}>
      <Stack.Screen options={{ title: 'Photo' }} />
      <ZoomPhoto key={photo.id} url={photo.url} width={width} height={Math.round(height * 0.38)} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: insets.bottom + space.xl }}>
        <OfflineNote style={{ marginBottom: space.md }} />
        <Row gap={space.sm}>
          <View style={{ flex: 1, minWidth: 0, gap: 2, paddingHorizontal: 4 }}>
            <Txt weight="700" size={17} numberOfLines={2}>{photo.container_name ? `Photo of ${photo.container_name}` : 'Photo'}</Txt>
            <Txt muted size={13} numberOfLines={1}>{[list.length > 1 ? `${at + 1} of ${list.length}` : null, photoWhen(photo.created_at), photo.is_main ? 'main photo' : null].filter(Boolean).join(' · ')}</Txt>
          </View>
          {/* the one before and the one after, in the order of the gallery (newest first) */}
          {list.length > 1 ? (
            <Row gap={space.sm}>
              <IconButton name="chevron-back" bg={t.elevated} onPress={at > 0 ? () => go(list[at - 1]!.id) : undefined} style={{ opacity: at > 0 ? 1 : 0.35 }} />
              <IconButton name="chevron-forward" bg={t.elevated} onPress={at < list.length - 1 ? () => go(list[at + 1]!.id) : undefined} style={{ opacity: at < list.length - 1 ? 1 : 0.35 }} />
            </Row>
          ) : null}
        </Row>

        <Row gap={space.sm} style={{ marginTop: space.md }}>
          <Button title="Delete photo" icon="trash-outline" variant="destructive" disabled={!!act.reading} onPress={remove} style={{ flex: 1 }} />
          <Button title={reading ? 'Reading…' : keptOnly ? 'Read with AI' : 'Read again'} icon="refresh" loading={reading} disabled={!!act.reading} onPress={() => act.readAgain([photo])} style={{ flex: 1 }} />
        </Row>
        {reading ? <Txt muted size={12} style={{ marginTop: 6, paddingHorizontal: 4 }}>The AI is reading the photo. This can take up to a minute.</Txt> : read ? <Txt muted size={12} style={{ marginTop: 6, paddingHorizontal: 4 }}>{read}</Txt> : null}

        <Section title={photoListTitle(photo)}>
          {photo.items.length ? (
            <Group inset={14}>
              {photo.items.map((it) => (
                <Cell key={it.id} title={it.name} titleLines={2} subtitle={photoItemLine(it, photo.owner_id) || null} onPress={() => router.push({ pathname: '/item/[id]', params: { id: it.id } })} />
              ))}
            </Group>
          ) : null}
          {gone ? <Txt muted size={13} style={{ marginTop: photo.items.length ? space.sm : 0, paddingHorizontal: 4 }}>{gone}</Txt> : null}
          {!photo.items.length && !gone ? <Txt muted size={13} style={{ paddingHorizontal: 4 }}>{keptOnly ? 'Nothing: this photo is kept to look at.' : 'Nothing yet. Read the photo again to add what is in it.'}</Txt> : null}
        </Section>
        <Txt muted size={12} style={{ marginTop: space.lg, paddingHorizontal: 4 }}>Pinch the photo to zoom in. Tap an item to correct it; deleting the photo leaves the items.</Txt>
      </ScrollView>
    </Screen>
  );
}
