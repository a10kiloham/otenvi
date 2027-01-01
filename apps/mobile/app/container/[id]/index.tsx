/**
 * One container: what it is, the two things people do here most, then what is inside, on the first
 * screen. Rows show a name and one muted line; a container's row ends with the number of items it
 * holds; swipe a row left to delete it.
 *
 * Under the name there is one row of two buttons. In a box they are "Add item" and "Items from
 * photo". In a place (a room, a building) and in anything that so far only holds other containers (a
 * rack of boxes) they are "Add container" and "Add item": that is what is added there. Everything
 * else is done from the list at the bottom of the page, "This box": the third way of adding, print
 * the label, the photo of the container itself, edit, move, delete.
 *
 * The container's own photo, when it has one, is a small picture beside its name (tap it to change
 * it); it is also among the container's photos.
 *
 * The search box at the top searches this container and everything inside it, however deep: the items
 * that match, then the containers (`components/Found.tsx`). While it holds text the results take the
 * place of the page; emptying it brings the page back. When nothing matches, the results offer the
 * same search in each place this container is in, up to everything.
 *
 * Under the items, "Photos": the photos kept with the container (`app/photos`): the ones used for
 * "Items from photo", ones added there only to be kept, and every photo that was ever its own.
 *
 * A part of the page that has nothing to show is left out: no "Items" heading over a rack that only
 * holds boxes, no box saying there are no photos.
 *
 * "Select" (or a long press on a row) puts tick boxes on the rows; the bar at the bottom then moves
 * or deletes everything ticked in one step (deleting asks first). Afterwards this page is still the
 * one in front.
 */
import { Image } from 'expo-image';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { displayCode } from '@inventory/shared';
import { absUrl, errorMessage } from '@/api/client';
import { endpoints, imageFormData, imageHeaders, type ContainerNode } from '@/api/endpoints';
import { invalidateContainers, keys, useContainer, useContainerContents, useContainerKinds, useLabelSizes } from '@/api/queries';
import { ContainerPhotos } from '@/components/ContentsPhotos';
import { Found } from '@/components/Found';
import { ContainerRow, ItemRow } from '@/components/ItemRow';
import { OfflineNote } from '@/components/OfflineNote';
import { ItemsFromPhotoSheet } from '@/components/ItemsFromPhotoSheet';
import { PhotoBurst } from '@/components/PhotoBurst';
import { useItemsFromPhoto } from '@/hooks/useItemsFromPhoto';
import { SelectBar } from '@/components/SelectBar';
import { LabelPreview } from '@/components/LabelPreview';
import { PrintSheet } from '@/components/PrintSheet';
import { SwipeRow, closeSwipeRows, useSwipeScrollLock } from '@/components/SwipeRow';
import { UpHeader } from '@/components/UpHeader';
import { Button, Card, Cell, Empty, Group, IconButton, IconTile, Input, LinkButton, Loading, ROW_INSET, ROW_INSET_BARE, Row, SELECT_MARK_SPACE, Screen, Section, Txt } from '@/components/ui';
import { useDelete } from '@/hooks/useDelete';
import { useMove } from '@/hooks/useMove';
import { useSelection } from '@/hooks/useSelection';
import { anyItemPhoto } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { choosePhotos, photosFrom } from '@/lib/pick-photo';
import { placeFromContainer } from '@/lib/place-ref';
import { radius, space, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { findInTree, kindLabel, upTo } from '@/lib/up';
import { emptyDraft, setDraft } from '@/store/draft';
import { setLastViewedContainer, setPlace } from '@/store/place';
import { checkNow, isOffline } from '@/store/reconnect';

export default function ContainerScreen() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const { id, find: asked } = useLocalSearchParams<{ id: string; /** a search to start with: from "Search wider" on a page further in */ find?: string }>();
  const c = useContainer(id);
  const contents = useContainerContents(id);
  const moveThings = useMove();
  const sel = useSelection();
  const kinds = useContainerKinds();
  const sizes = useLabelSizes();
  const del = useDelete();
  const swipe = useSwipeScrollLock();
  const [print, setPrint] = useState(false);
  const reading = useItemsFromPhoto(id ?? ''); // photos being turned into items
  const [shooting, setShooting] = useState(false); // the camera that stays open
  const [results, setResults] = useState(false); // the list of what the photos gave
  const [photoBusy, setPhotoBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [find, setFind] = useState(typeof asked === 'string' ? asked : ''); // the search box: this container and everything inside it
  const searching = find.trim().length > 0;
  useFocusEffect(useCallback(() => { if (id) setLastViewedContainer(id); }, [id])); // the app reopens here
  // until this page's own data arrives, the tree already loaded by Places says what it is and what it is in
  const known = useMemo(() => findInTree(qc.getQueryData<ContainerNode[]>(keys.containerTree), id), [qc, id]);

  if (!c.data) {
    const header = <UpHeader title={known ? kindLabel(known.node.kind, kinds.data) : undefined} up={upTo(known ? known.parent : undefined, kinds.data)} />;
    if (c.isLoading) return <Screen>{header}<Loading /></Screen>;
    return <Screen>{header}<Empty icon="alert-circle-outline" title="Container not found" hint={c.error ? errorMessage(c.error) : undefined} /></Screen>;
  }
  const k = c.data;
  const parents = k.crumbs.slice(0, -1);
  const parent = parents[parents.length - 1] ?? null;
  const hasLabel = k.has_label !== false; // places (building, room…) get no label
  // label size the server will resolve: explicit → kind default → 3x3; the preview box keeps the media aspect
  const sizeId = k.label_size_id ?? kinds.data?.find((x) => x.id === k.kind)?.default_label_size_id ?? 'ls_3x3';
  const size = sizes.data?.find((z) => z.id === sizeId);
  const aspect = size ? size.width_in / size.height_in : 1;
  const items = contents.data?.items ?? [];
  const itemCount = contents.data?.total ?? k.summary.item_count;
  const kindName = kindLabel(k.kind, kinds.data);
  const total = k.summary.subtree_item_count;

  const open = (cid: string) => router.push({ pathname: '/container/[id]', params: { id: cid } });
  const edit = () => router.push({ pathname: '/container/[id]/edit', params: { id: k.id } });
  const addContainer = () => router.push({ pathname: '/container/new', params: { parent: k.id } });
  const addHere = () => {
    setPlace(placeFromContainer(k));
    haptic.light();
    const d = emptyDraft();
    d.containerId = k.id;
    setDraft(d);
    router.push('/manual');
  };
  // one optional photo of the container itself (any level: building, room, box)
  const setPhoto = async (uris: string[]) => {
    setPhotoBusy(true);
    try { await endpoints.setContainerPhoto(k.id, imageFormData(uris[0]!)); invalidateContainers(qc, [k.id]); toast('Photo saved', { kind: 'success' }); }
    catch (e) { toast(errorMessage(e), { kind: 'error' }); } finally { setPhotoBusy(false); }
  };
  const photoMenu = () =>
    choosePhotos(k.photo ? `Photo of ${k.name}` : `Add a photo of ${k.name}`, (uris) => void setPhoto(uris), {
      // off the top of this page only: it stays among the container's photos, where it can be deleted
      extra: k.photo ? [{ text: 'Remove from the top', onPress: () => { void endpoints.deleteContainerPhoto(k.id).then(() => { invalidateContainers(qc, [k.id]); toast('No longer at the top. It is still under Photos.'); }).catch((e) => toast(errorMessage(e), { kind: 'error' })); } }] : [],
    });
  // "Items from photo": the camera stays open for several pictures, each read as soon as it is taken;
  // or several are chosen from the library. Either way they are read side by side.
  const itemsFromPhoto = () =>
    Alert.alert(`Photograph what is in ${k.name}`, 'Several photos are read at the same time.', [
      { text: 'Take photos', onPress: () => setShooting(true) },
      { text: 'Choose from library (several)', onPress: () => { void photosFrom('library', true).then((uris) => { if (uris.length) { reading.add(uris); setResults(true); } }).catch((e) => toast(errorMessage(e), { kind: 'error' })); } },
      { text: 'Cancel', style: 'cancel' },
    ]);
  // one pop-up or page at a time: the next one opens once the one before has gone
  const after = (fn: () => void) => setTimeout(fn, 500);
  const cameraDone = () => { setShooting(false); if (reading.sent) after(() => setResults(true)); };
  const morePhotos = () => { setResults(false); after(itemsFromPhoto); };
  const closeResults = () => { setResults(false); reading.reset(); void contents.refetch(); };
  // moving this container itself: its page closes afterwards, back to the place it was in
  const doMove = () => moveThings({ containers: [k.id], from: k.parent_id }, { leave: true });
  // select mode: tick rows, then move them all together; this page stays in front
  const kids = k.summary.children;
  // what is added here most: containers in a place and in anything that so far only holds containers, items elsewhere
  const containerFirst = !hasLabel || (kids.length > 0 && k.summary.item_count === 0);
  const thumbs = anyItemPhoto(items); // a tile in front of the items only when one of them has a picture
  const tickedItems = sel.active ? items.filter((it) => sel.has(it.id)) : [];
  const tickedKids = sel.active ? kids.filter((ch) => sel.has(ch.id)) : [];
  const startSelecting = (rowId: string) => {
    if (sel.active) return;
    haptic.select();
    sel.start(rowId);
  };
  const moveTicked = () => moveThings({ items: tickedItems.map((x) => x.id), containers: tickedKids.map((x) => x.id), from: k.id }, { onMoved: sel.stop });
  // deleting them asks first; what is inside a ticked container is not deleted, it moves up to this one
  const deleteTicked = () =>
    del.deleteMany(
      { items: tickedItems.map((x) => ({ id: x.id, name: x.name })), containers: tickedKids.map((ch) => ({ id: ch.id, name: ch.name, hasContents: ch.item_count > 0 || (ch.contents?.length ?? 0) > 0 })), parentName: k.name },
      { onDeleted: sel.stop },
    );
  // at the right of a list's heading: "Select" starts select mode; in it, tick or untick that whole list
  const selectLink = (ids: string[], tickedCount: number) => {
    if (!sel.active) return <LinkButton title="Select" onPress={() => sel.start()} />;
    const all = tickedCount === ids.length;
    return <LinkButton title={all ? 'Deselect all' : 'Select all'} onPress={() => sel.setAll(ids, !all)} />;
  };
  const doDelete = () => del.deleteContainer(k, { hasContents: kids.length > 0 || itemCount > 0, parentName: parent?.name, after: () => router.back() });
  const refresh = async () => {
    setRefreshing(true);
    // pulling down while not connected asks the server again first
    try { if (isOffline()) await checkNow(); await Promise.all([c.refetch(), contents.refetch()]); } finally { setRefreshing(false); }
  };

  return (
    <Screen padded={false}>
      <UpHeader title={kindName} up={upTo(parent, kinds.data)} right={() => <IconButton name="create-outline" onPress={edit} />} />
      <ScrollView scrollEnabled={swipe.scrollEnabled} onScrollBeginDrag={closeSwipeRows} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={t.muted} />} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: 48 }}>
        <Input value={find} onChangeText={(v) => { if (sel.active) sel.stop(); setFind(v); }} placeholder={`Search in ${k.name}`} autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" returnKeyType="search" style={{ marginBottom: space.lg }} />
        <OfflineNote style={{ marginBottom: space.md }} />
        {searching ? <Found text={find} container={k.id} within={k.name} withinPath={k.path} /> : (
        <>
        <Row align="flex-start" gap={space.md}>
          {k.photo ? (
            <Pressable onPress={photoMenu} accessibilityRole="imagebutton" accessibilityLabel={`Photo of ${k.name}`} style={({ pressed }) => ({ width: 96, height: 96, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: t.elevated, opacity: pressed ? 0.7 : 1 })}>
              <Image source={{ uri: absUrl(`${k.photo.url}?w=320`) ?? undefined, headers: imageHeaders() }} style={{ width: 96, height: 96 }} contentFit="cover" cachePolicy="memory-disk" />
            </Pressable>
          ) : null}
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Txt size={26} weight="800" numberOfLines={3}>{k.name}</Txt>
            {parents.length ? (
              <Pressable onPress={() => parent && open(parent.id)} hitSlop={6}>
                <Txt muted size={14} numberOfLines={1}>In {parents.map((p) => p.name).join(' › ')}</Txt>
              </Pressable>
            ) : null}
            <Txt muted size={13} numberOfLines={1}>
              {[displayCode('container', k.short_code), total === 0 ? 'Empty' : `${total} item${total === 1 ? '' : 's'}${total !== k.summary.item_count && k.summary.item_count > 0 ? ` (${k.summary.item_count} directly here)` : ''}`].join(' · ')}
            </Txt>
            {k.content_hint ? <Txt size={15} style={{ marginTop: 4 }}>{k.content_hint}</Txt> : null}
          </View>
        </Row>

        {/* two buttons, never more: what is added here most, and the next most */}
        <Row gap={space.sm} style={{ marginTop: space.lg }}>
          {containerFirst ? (
            <>
              <Button title="Add container" icon="add" variant="primary" onPress={addContainer} style={{ flex: 1 }} />
              <Button title="Add item" icon="add" onPress={addHere} style={{ flex: 1 }} />
            </>
          ) : (
            <>
              <Button title="Add item" icon="add" variant="primary" onPress={addHere} style={{ flex: 1 }} />
              <Button title="From photos" icon="camera-outline" accessibilityLabel="Items from photos" onPress={itemsFromPhoto} style={{ flex: 1 }} />
            </>
          )}
        </Row>

        {kids.length ? (
          <Section title={`Containers · ${kids.length}`} right={selectLink(kids.map((ch) => ch.id), tickedKids.length)}>
            <Group inset={ROW_INSET + (sel.active ? SELECT_MARK_SPACE : 0)}>
              {kids.map((ch) => (
                <SwipeRow key={ch.id} disabled={sel.active} onSwipeChange={swipe.onSwipeChange} onDelete={() => del.deleteContainer({ id: ch.id, name: ch.name, parent_id: k.id }, { hasContents: ch.item_count > 0 || (ch.contents?.length ?? 0) > 0, parentName: k.name })}>
                  <ContainerRow container={ch} count={ch.subtree_item_count} selected={sel.active ? sel.has(ch.id) : undefined} onPress={() => (sel.active ? sel.toggle(ch.id) : open(ch.id))} onLongPress={() => startSelecting(ch.id)} />
                </SwipeRow>
              ))}
            </Group>
          </Section>
        ) : null}

        {/* a rack that only holds boxes gets no "Items" heading; a container with nothing at all, one line */}
        {contents.isLoading && !contents.data ? (
          <Section title="Items"><Loading /></Section>
        ) : items.length ? (
          <Section title={`Items · ${itemCount}`} right={selectLink(items.map((it) => it.id), tickedItems.length)}>
            <Group inset={(thumbs ? ROW_INSET : ROW_INSET_BARE) + (sel.active ? SELECT_MARK_SPACE : 0)}>
              {items.map((it) => (
                <SwipeRow key={it.id} disabled={sel.active} onSwipeChange={swipe.onSwipeChange} onDelete={() => del.deleteItem(it)}>
                  <ItemRow item={it} thumb={thumbs} showLocation={false} selected={sel.active ? sel.has(it.id) : undefined} onPress={() => (sel.active ? sel.toggle(it.id) : router.push({ pathname: '/item/[id]', params: { id: it.id } }))} onLongPress={() => startSelecting(it.id)} />
                </SwipeRow>
              ))}
            </Group>
          </Section>
        ) : kids.length ? null : (
          <Txt muted size={14} style={{ marginTop: space.xl, paddingHorizontal: 4 }}>Nothing in here yet.</Txt>
        )}

        {/* every photo kept with this container, as a small gallery: its history, for reference */}
        <ContainerPhotos containerId={k.id} />

        {hasLabel ? (
          <Section title="Label">
            <Card onPress={() => setPrint(true)} style={{ alignItems: 'center', gap: space.sm }}>
              <LabelPreview kind="container" id={k.id} sizeId={k.label_size_id} width={aspect >= 1 ? 280 : 200} aspect={aspect} />
              <Txt muted size={12} style={{ textAlign: 'center' }}>{[size ? size.name : 'Default size', k.label_printed_at ? 'printed' : 'not printed yet', 'tap to print'].join(' · ')}</Txt>
            </Card>
          </Section>
        ) : null}

        <Section title={`This ${kindName.toLowerCase()}`}>
          <Group>
            {containerFirst
              ? <Cell title="Items from photo" left={<IconTile name="camera-outline" tone="muted" />} onPress={itemsFromPhoto} />
              : <Cell title="Add a container inside" left={<IconTile name="file-tray-stacked-outline" tone="muted" />} onPress={addContainer} />}
            {hasLabel ? <Cell title="Print label" left={<IconTile name="print-outline" tone="muted" />} onPress={() => setPrint(true)} /> : null}
            <Cell title={k.photo ? 'Change the photo' : `Add a photo of this ${kindName.toLowerCase()}`} left={<IconTile name="image-outline" tone="muted" />} right={photoBusy ? <ActivityIndicator color={t.muted} /> : undefined} onPress={photoBusy ? undefined : photoMenu} />
            <Cell title="Edit details" left={<IconTile name="create-outline" tone="muted" />} onPress={edit} />
            <Cell title="Move somewhere else" left={<IconTile name="swap-horizontal" tone="muted" />} onPress={doMove} />
            <Cell title="Delete" destructive left={<IconTile name="trash-outline" tone="danger" />} onPress={doDelete} />
          </Group>
        </Section>
        </>
        )}
      </ScrollView>
      {sel.active ? <SelectBar items={tickedItems.length} containers={tickedKids.length} onCancel={sel.stop} onMove={moveTicked} onDelete={deleteTicked} /> : null}
      <PrintSheet visible={print} onClose={() => setPrint(false)} target={{ kind: 'container', id: k.id }} defaultSizeId={k.label_size_id ?? sizeId} />
      <PhotoBurst visible={shooting} containerName={k.name} reading={reading} onDone={cameraDone} />
      <ItemsFromPhotoSheet visible={results} reading={reading} containerName={k.name} onClose={closeResults} onMore={morePhotos} onSeePhotos={() => { closeResults(); router.push({ pathname: '/photos', params: { container: k.id } }); }} />
    </Screen>
  );
}
