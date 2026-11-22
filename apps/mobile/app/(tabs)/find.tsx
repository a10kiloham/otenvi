/**
 * Find: search as you type, or the things added lately while the box is empty. Swipe a row left to
 * delete it.
 *
 * "Select" (or a long press on a row) puts tick boxes on the rows; the bar at the bottom then moves
 * or deletes everything ticked in one step (deleting asks first). Afterwards this list is still the
 * one in front: moved rows show where they went, deleted rows are gone.
 *
 * Not connected, the search runs over the phone's own copy of the catalogue (`store/offline.ts`): the
 * same words find the same things, and a line under the box says how old the copy is.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FlashList } from '@shopify/flash-list';
import type { SearchResult } from '@inventory/shared';
import { ApiError, errorMessage } from '@/api/client';
import { keys, read, useRecentItems } from '@/api/queries';
import { ItemRow, type RowItem } from '@/components/ItemRow';
import { OfflineNote } from '@/components/OfflineNote';
import { SelectBar } from '@/components/SelectBar';
import { SwipeRow, closeSwipeRows, useSwipeScrollLock } from '@/components/SwipeRow';
import { Chip, Empty, IconButton, Input, LinkButton, Loading, Row, Screen, Title, Txt } from '@/components/ui';
import { useDelete } from '@/hooks/useDelete';
import { useDebounced } from '@/hooks/useDebounced';
import { useMove } from '@/hooks/useMove';
import { useSelection } from '@/hooks/useSelection';
import { haptic } from '@/lib/haptics';
import { space, useTheme } from '@/lib/theme';

/** The container a row's item is in (null: not inside anything). */
const placeOf = (item: RowItem): string | null => ('match' in item ? item.container?.id : item.container_id) ?? null;

export default function FindScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { q: incomingQ } = useLocalSearchParams<{ q?: string }>();
  const [text, setText] = useState(incomingQ ?? '');
  useEffect(() => {
    if (incomingQ) setText(incomingQ);
  }, [incomingQ]);
  const [facet, setFacet] = useState<{ key: string; value: string } | null>(null);
  const q = useDebounced(text.trim(), 150);
  const query = useMemo(() => (facet ? `${q} ${facet.value}`.trim() : q), [q, facet]);
  const abortRef = useRef<AbortController | null>(null);

  const search = useQuery({
    queryKey: keys.search(query),
    queryFn: ({ signal }) => {
      abortRef.current?.abort();
      return read.search(query, { limit: 60, signal });
    },
    enabled: query.length > 0,
    placeholderData: (prev) => prev,
    staleTime: 15_000,
    retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 1,
  });
  const recent = useRecentItems(40);
  const del = useDelete();
  const swipe = useSwipeScrollLock();
  const moveThings = useMove();
  const sel = useSelection();

  useEffect(() => {
    setFacet(null);
  }, [q]);

  const results: SearchResult[] = search.data?.results ?? [];
  const facets = search.data?.facets ?? [];
  const showRecent = query.length === 0;

  // select mode: tick rows, then move them all together; this list stays in front
  const shown: RowItem[] = showRecent ? recent.data?.items ?? [] : results;
  const ticked = sel.active ? shown.filter((it) => sel.has(it.id)) : [];
  const startSelecting = (rowId?: string) => {
    if (sel.active) return;
    if (rowId) haptic.select();
    Keyboard.dismiss(); // it would cover the bar with the Move and Delete buttons
    closeSwipeRows();
    sel.start(rowId);
  };
  const moveTicked = () => {
    // the ticked rows can be spread over many places; only when they share one is it marked in the list of destinations
    const places = new Set(ticked.map(placeOf));
    moveThings({ items: ticked.map((it) => it.id), from: places.size === 1 ? [...places][0] : undefined }, { onMoved: sel.stop });
  };
  const deleteTicked = () => del.deleteMany({ items: ticked.map((it) => ({ id: it.id, name: it.name })) }, { onDeleted: sel.stop });
  // beside the list's heading: "Select" starts select mode; in it, tick or untick everything listed
  const selectLink = !shown.length ? null : !sel.active ? (
    <LinkButton title="Select" onPress={() => startSelecting()} />
  ) : (
    <LinkButton title={ticked.length === shown.length ? 'Deselect all' : 'Select all'} onPress={() => sel.setAll(shown.map((it) => it.id), ticked.length !== shown.length)} />
  );
  const row = (item: RowItem) => (
    <SwipeRow resetKey={item.id} bg={t.bg} disabled={sel.active} onSwipeChange={swipe.onSwipeChange} onDelete={() => del.deleteItem({ id: item.id, name: item.name, container_id: placeOf(item) })}>
      <ItemRow
        flat
        item={item}
        selected={sel.active ? sel.has(item.id) : undefined}
        onPress={() => (sel.active ? sel.toggle(item.id) : router.push({ pathname: '/item/[id]', params: { id: item.id } }))}
        onLongPress={() => startSelecting(item.id)}
        onPressIn={sel.active ? undefined : () => qc.prefetchQuery({ queryKey: keys.item(item.id), queryFn: () => read.item(qc, item.id) })}
      />
    </SwipeRow>
  );

  return (
    <Screen padded={false} style={{ paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.sm, gap: space.md }}>
        <Title large>Find</Title>
        <Row>
          <Input
            value={text}
            onChangeText={setText}
            placeholder="Name, value, part number or code"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            clearButtonMode="while-editing"
            style={{ flex: 1 }}
          />
          <IconButton name="scan-outline" onPress={() => router.push('/scan')} />
        </Row>
        <OfflineNote />
        {facets.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6 }}>
            {facet ? <Chip small selected label={`${facet.value} ✕`} onPress={() => setFacet(null)} /> : null}
            {facets.flatMap((f) => f.values.slice(0, 6).map((v) => ({ key: f.key, ...v }))).filter((v) => !facet || facet.value !== v.value).slice(0, 14).map((v) => (
              <Chip key={`${v.key}:${v.value}`} small label={`${v.value} · ${v.count}`} onPress={() => setFacet({ key: v.key, value: v.value })} />
            ))}
          </ScrollView>
        ) : null}
        {search.data && !showRecent ? (
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt muted size={12} numberOfLines={1}>{search.data.total} result{search.data.total === 1 ? '' : 's'}{search.isFetching ? ' · updating' : ''}</Txt>
            {selectLink}
          </Row>
        ) : null}
      </View>
      {search.error && !search.data ? <Empty icon="cloud-offline-outline" title="Search failed" hint={errorMessage(search.error)} /> : null}
      {showRecent ? (
        recent.isLoading ? (
          <Loading />
        ) : (
          <FlashList
            data={recent.data?.items ?? []}
            keyExtractor={(it) => it.id}
            extraData={sel.ids}
            scrollEnabled={swipe.scrollEnabled}
            onScrollBeginDrag={closeSwipeRows}
            keyboardDismissMode="on-drag"
            ListHeaderComponent={
              <Row style={{ justifyContent: 'space-between', paddingHorizontal: space.lg, paddingVertical: 6 }}>
                <Txt muted size={13} weight="600" numberOfLines={1} style={{ textTransform: 'uppercase', letterSpacing: 0.6 }}>Recently added</Txt>
                {selectLink}
              </Row>
            }
            renderItem={({ item }) => row(item)}
            ListEmptyComponent={<Empty title="No items yet" hint="Open a place and tap Add item." />}
            contentContainerStyle={{ paddingBottom: 40 }}
          />
        )
      ) : (
        <FlashList
          data={results}
          keyExtractor={(it) => it.id}
          extraData={sel.ids}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          scrollEnabled={swipe.scrollEnabled}
          onScrollBeginDrag={closeSwipeRows}
          renderItem={({ item }) => row(item)}
          ListHeaderComponent={
            search.data?.containers.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: space.lg, paddingBottom: space.sm }}>
                {search.data.containers.map((c) => (
                  <Chip key={c.id} small icon="cube-outline" label={c.name} onPress={() => router.push({ pathname: '/container/[id]', params: { id: c.id } })} />
                ))}
              </ScrollView>
            ) : null
          }
          ListEmptyComponent={search.isLoading ? <Loading /> : search.data ? <Empty icon="search-outline" title="Nothing matches" hint={search.data.parsed.categoryCodes.length ? `Looked in ${search.data.parsed.categoryCodes.join(', ')}` : 'Try a value, package, part number or short code.'} /> : null}
          contentContainerStyle={{ paddingBottom: 40 }}
        />
      )}
      {sel.active ? <SelectBar aboveTabs items={ticked.length} onCancel={sel.stop} onMove={moveTicked} onDelete={deleteTicked} /> : null}
    </Screen>
  );
}
