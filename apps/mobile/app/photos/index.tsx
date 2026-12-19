/**
 * The gallery of the photos kept with containers: every one of them, by container, or the ones of a
 * single container (`?container=`, opened from that container's page), which is that container's
 * history in photos. They are the photos used for "Items from photo", photos added here only to be
 * kept ("Add photo", for one container), and the container's own photo.
 *
 * A tap opens a photo with the list of what was added from it. "Select" (or a long press) puts tick
 * marks on the photos; the bar at the bottom then deletes everything ticked, or has the AI read it
 * again. Both ask first, and deleting a photo never deletes the items that came from it.
 */
import { Image } from 'expo-image';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, View, useWindowDimensions } from 'react-native';
import type { ContentsPhoto } from '@inventory/shared';
import { errorMessage, thumbUrl } from '@/api/client';
import { imageHeaders } from '@/api/endpoints';
import { useContainer, useContainerKinds, useKeptPhotos } from '@/api/queries';
import { OfflineNote } from '@/components/OfflineNote';
import { HomeButton } from '@/components/HomeButton';
import { BottomBar, Button, Cell, Empty, Group, LinkButton, Loading, Row, Screen, SelectMark, Txt } from '@/components/ui';
import { usePhotoActions } from '@/hooks/usePhotoActions';
import { useSelection } from '@/hooks/useSelection';
import { byContainer, keptText, photoTileLine, photoWhen } from '@/lib/contents-photo';
import { haptic } from '@/lib/haptics';
import { listCode } from '@/lib/list-code';
import { choosePhotos } from '@/lib/pick-photo';
import { radius, space, useTheme } from '@/lib/theme';
import { checkNow, isOffline } from '@/store/reconnect';

const COLUMNS = 3;
const GAP = space.sm;

export default function PhotosScreen() {
  const t = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { container } = useLocalSearchParams<{ container?: string }>();
  const kept = useKeptPhotos();
  const kinds = useContainerKinds();
  const sel = useSelection();
  const act = usePhotoActions();
  const [refreshing, setRefreshing] = useState(false);
  const [adding, setAdding] = useState(false);
  const box = useContainer(container || undefined);
  const boxName = box.data?.name ?? 'this container';
  // items may have been renamed, moved or deleted while another page was in front
  const refetch = kept.refetch;
  useFocusEffect(useCallback(() => { void refetch(); }, [refetch]));

  const list = useMemo(() => (kept.data ?? []).filter((p) => !container || p.owner_id === container), [kept.data, container]);
  const groups = useMemo(() => byContainer(list), [list]);
  const ticked = sel.active ? list.filter((p) => sel.has(p.id)) : [];
  const tile = Math.floor((width - space.lg * 2 - GAP * (COLUMNS - 1)) / COLUMNS);

  const open = (ph: ContentsPhoto) => router.push({ pathname: '/photos/[id]', params: container ? { id: ph.id } : { id: ph.id, scope: 'all' } });
  const startSelecting = (id: string) => {
    if (sel.active) return;
    haptic.select();
    sel.start(id);
  };
  const refresh = async () => {
    setRefreshing(true);
    try { if (isOffline()) await checkNow(); await kept.refetch(); } finally { setRefreshing(false); }
  };
  // a photo only to keep: of the container, of what is in it, of anything worth looking at later. It is not read.
  const add = () =>
    choosePhotos(`Add a photo of ${boxName} to keep`, (uris) => { setAdding(true); void act.keep(container!, uris).finally(() => setAdding(false)); }, { multiple: true });
  const addButton = container && !sel.active ? <Button title="Add photo" icon="camera-outline" loading={adding} disabled={adding} onPress={add} /> : null;
  const all = ticked.length === list.length;
  const headerRight = () => (
    <Row gap={space.md}>
      <HomeButton />
      {!list.length ? null : !sel.active ? <LinkButton title="Select" onPress={() => sel.start()} hitSlop={14} /> : <LinkButton title={all ? 'Deselect all' : 'Select all'} onPress={() => sel.setAll(list.map((p) => p.id), !all)} hitSlop={14} />}
    </Row>
  );

  const grid = (photos: ContentsPhoto[]) => (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
      {photos.map((ph) => {
        const on = sel.active && sel.has(ph.id);
        const busy = act.reading?.id === ph.id;
        return (
          <Pressable
            key={ph.id}
            onPress={() => (sel.active ? sel.toggle(ph.id) : open(ph))}
            onLongPress={() => startSelecting(ph.id)}
            accessibilityRole="imagebutton"
            accessibilityLabel={`Photo taken ${photoWhen(ph.created_at)}`}
            accessibilityState={sel.active ? { selected: on } : undefined}
            style={({ pressed }) => ({ width: tile, opacity: pressed ? 0.7 : 1 })}
          >
            <View style={{ width: tile, height: tile, borderRadius: radius.md, overflow: 'hidden', backgroundColor: t.elevated }}>
              <Image source={{ uri: thumbUrl(ph.url, 360) ?? undefined, headers: imageHeaders() }} style={{ width: '100%', height: '100%', opacity: on ? 0.6 : 1 }} contentFit="cover" cachePolicy="memory-disk" />
              {sel.active ? <View style={{ position: 'absolute', top: 6, left: 6, borderRadius: 12, backgroundColor: t.card }}><SelectMark on={on} /></View> : null}
              {busy ? <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' }}><ActivityIndicator color="#fff" /></View> : null}
            </View>
            <Txt muted size={11} numberOfLines={1} style={{ marginTop: 4 }}>{photoTileLine(ph)}</Txt>
          </Pressable>
        );
      })}
    </View>
  );

  const body = () => {
    if (!kept.data) return kept.isLoading ? <Loading /> : <Empty icon="alert-circle-outline" title="The photos could not be loaded" hint={kept.error ? errorMessage(kept.error) : undefined} />;
    if (!list.length) {
      return (
        <>
          <Empty icon="images-outline" title="No photos kept" hint={container ? `Photos used for "Items from photo" on ${boxName} are kept here, and so is any photo you add.` : 'Photos used for "Items from photo" are kept here, and any photo added to a container to keep.'} />
          {addButton}
        </>
      );
    }
    return (
      <>
        {addButton ? <View style={{ marginBottom: space.md }}>{addButton}</View> : null}
        <Txt muted size={13} style={{ paddingHorizontal: 4 }}>{keptText(list)}, newest first. Deleting a photo leaves its items.</Txt>
        {container ? (
          <View style={{ marginTop: space.md }}>{grid(list)}</View>
        ) : (
          groups.map((g) => (
            <View key={g.id} style={{ marginTop: space.lg, gap: space.sm }}>
              <Group>
                <Cell
                  code={g.kind ? listCode({ short_code: g.code, kind: g.kind }, kinds.data) : null}
                  title={g.name}
                  subtitle={`${g.photos.length} photo${g.photos.length === 1 ? '' : 's'}`}
                  onPress={g.kind && !sel.active ? () => router.push({ pathname: '/container/[id]', params: { id: g.id } }) : undefined}
                />
              </Group>
              {grid(g.photos)}
            </View>
          ))
        )}
      </>
    );
  };

  const n = ticked.length;
  return (
    <Screen padded={false}>
      <Stack.Screen options={{ title: container && box.data ? `Photos of ${box.data.name}` : 'Photos', headerRight }} />
      <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={t.muted} />} contentContainerStyle={{ paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: 48 }}>
        <OfflineNote style={{ marginBottom: space.md }} />
        {body()}
      </ScrollView>
      {sel.active ? (
        <BottomBar>
          <Row gap={space.md} style={{ justifyContent: 'space-between', minHeight: 24 }}>
            <Txt muted size={14} numberOfLines={1} style={{ flex: 1 }}>
              {act.reading ? `Reading photo ${act.reading.done + 1} of ${act.reading.total}. This can take a minute each.` : n ? `${n} photo${n === 1 ? '' : 's'} selected` : 'Tap photos to select them'}
            </Txt>
            {act.reading ? (act.reading.total > 1 ? <LinkButton title="Stop" onPress={act.stopReading} hitSlop={14} /> : null) : <LinkButton title="Cancel" onPress={sel.stop} hitSlop={14} />}
          </Row>
          <Row gap={space.sm}>
            <Button title="Delete" icon="trash-outline" variant="destructive" disabled={!n || !!act.reading} onPress={() => act.remove(ticked, sel.stop)} style={{ flex: 1 }} />
            <Button title="Read with AI" icon="refresh" variant="primary" disabled={!n} loading={!!act.reading} onPress={() => act.readAgain(ticked, sel.stop)} style={{ flex: 1 }} />
          </Row>
        </BottomBar>
      ) : null}
    </Screen>
  );
}
