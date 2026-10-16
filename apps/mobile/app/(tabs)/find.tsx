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
import { ItemRow } from '@/components/ItemRow';
import { Chip, Empty, IconButton, Input, Loading, Row, Screen, Txt } from '@/components/ui';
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

  useEffect(() => {
    setFacet(null);
  }, [q]);

  const results: SearchResult[] = search.data?.results ?? [];
  const facets = search.data?.facets ?? [];
  const showRecent = query.length === 0;

  return (
    <Screen padded={false} style={{ paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: space.lg, paddingBottom: space.sm, gap: space.sm }}>
        <Row>
          <Input
            value={text}
            onChangeText={setText}
            placeholder="Search: 10k 0603, M3x10, LM317, 1GD4Z…"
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
            <Txt muted size={12}>{search.data.total} results · {search.data.took_ms} ms{search.isFetching ? ' · updating' : ''}</Txt>
            {search.data.containers.length ? <Txt muted size={12}>{search.data.containers.length} containers</Txt> : null}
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
            ListHeaderComponent={<Txt muted size={12} weight="600" style={{ paddingHorizontal: space.lg, paddingVertical: 6, textTransform: 'uppercase' }}>Recently added</Txt>}
            renderItem={({ item }) => <ItemRow item={item} onPress={() => router.push({ pathname: '/item/[id]', params: { id: item.id } })} onPressIn={() => qc.prefetchQuery({ queryKey: keys.item(item.id), queryFn: () => endpoints.item(item.id) })} />}
            ListEmptyComponent={<Empty title="No items yet" hint="Use Add to scan a bag or type a part." />}
            contentContainerStyle={{ paddingBottom: 90 }}
          />
        )
      ) : (
        <FlashList
          data={results}
          keyExtractor={(it) => it.id}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => <ItemRow item={item} onPress={() => router.push({ pathname: '/item/[id]', params: { id: item.id } })} onPressIn={() => qc.prefetchQuery({ queryKey: keys.item(item.id), queryFn: () => endpoints.item(item.id) })} />}
          ListHeaderComponent={
            search.data?.containers.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: space.lg, paddingBottom: space.sm }}>
                {search.data.containers.map((c) => (
                  <Chip key={c.id} small icon="cube-outline" label={`${c.name} · ${c.item_count}`} onPress={() => router.push({ pathname: '/container/[id]', params: { id: c.id } })} />
                ))}
              </ScrollView>
            ) : null
          }
          ListEmptyComponent={search.isLoading ? <Loading /> : search.data ? <Empty icon="search-outline" title="Nothing matches" hint={search.data.parsed.categoryCodes.length ? `Looked in ${search.data.parsed.categoryCodes.join(', ')}` : 'Try a value, package, part number or short code.'} /> : null}
          contentContainerStyle={{ paddingBottom: 90 }}
        />
      )}
      <View style={{ position: 'absolute', right: 0, bottom: 0, width: 0, height: 0, backgroundColor: t.bg }} />
    </Screen>
  );
}
