import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FlashList } from '@shopify/flash-list';
import type { SearchResult } from '@inventory/shared';
import { ApiError, errorMessage } from '@/api/client';
import { endpoints } from '@/api/endpoints';
import { keys, useRecentItems } from '@/api/queries';
import { ItemRow, type RowItem } from '@/components/ItemRow';
import { SwipeRow, closeSwipeRows, useSwipeScrollLock } from '@/components/SwipeRow';
import { Chip, Empty, IconButton, Input, Loading, Row, Screen, Title, Txt } from '@/components/ui';
import { useDelete } from '@/hooks/useDelete';
import { useDebounced } from '@/hooks/useDebounced';
import { space, useTheme } from '@/lib/theme';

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
      return endpoints.search(query, { limit: 60, signal });
    },
    enabled: query.length > 0,
    placeholderData: (prev) => prev,
    staleTime: 15_000,
    retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 1,
  });
  const recent = useRecentItems(40);
  const del = useDelete();
  const swipe = useSwipeScrollLock();
  const row = (item: RowItem) => (
    <SwipeRow resetKey={item.id} bg={t.bg} onSwipeChange={swipe.onSwipeChange} onDelete={() => del.deleteItem({ id: item.id, name: item.name, container_id: 'match' in item ? item.container?.id : item.container_id })}>
      <ItemRow flat item={item} onPress={() => router.push({ pathname: '/item/[id]', params: { id: item.id } })} onPressIn={() => qc.prefetchQuery({ queryKey: keys.item(item.id), queryFn: () => endpoints.item(item.id) })} />
    </SwipeRow>
  );

  useEffect(() => {
    setFacet(null);
  }, [q]);

  const results: SearchResult[] = search.data?.results ?? [];
  const facets = search.data?.facets ?? [];
  const showRecent = query.length === 0;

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
            scrollEnabled={swipe.scrollEnabled}
            onScrollBeginDrag={closeSwipeRows}
            keyboardDismissMode="on-drag"
            ListHeaderComponent={<Txt muted size={13} weight="600" style={{ paddingHorizontal: space.lg, paddingVertical: 6, textTransform: 'uppercase', letterSpacing: 0.6 }}>Recently added</Txt>}
            renderItem={({ item }) => row(item)}
            ListEmptyComponent={<Empty title="No items yet" hint="Open a place and tap Add item." />}
            contentContainerStyle={{ paddingBottom: 40 }}
          />
        )
      ) : (
        <FlashList
          data={results}
          keyExtractor={(it) => it.id}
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
    </Screen>
  );
}
