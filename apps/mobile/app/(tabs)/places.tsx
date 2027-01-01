/**
 * Places: the container tree. Each row is a name and one line of what is inside, and at the right the
 * number of items in it and in everything inside it; tap to open, tap the arrow to expand, swipe left
 * to delete. The app starts here and, on a cold start, reopens the
 * container page that was open last.
 *
 * This is the top of the tree, so its search box searches everything: the items that match, then the
 * containers (`components/Found.tsx`). The tree comes back when the box is emptied.
 */
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FlashList } from '@shopify/flash-list';
import type { ContainerNode } from '@/api/endpoints';
import { useContainerKinds, useContainerTree } from '@/api/queries';
import { Found } from '@/components/Found';
import { contentsLine } from '@/components/ItemRow';
import { itemsCount } from '@/lib/format';
import { OfflineNote } from '@/components/OfflineNote';
import { SwipeRow, closeSwipeRows, useSwipeScrollLock } from '@/components/SwipeRow';
import { Button, CodedName, Empty, IconTile, Input, Loading, Row, RowCount, Screen, Title, Txt } from '@/components/ui';
import { useDelete } from '@/hooks/useDelete';
import { listCode } from '@/lib/list-code';
import { flattenTree } from '@/lib/tree';
import { iconForKind, space, useTheme } from '@/lib/theme';
import { placeStore, setLastViewedContainer, usePlace } from '@/store/place';
import { checkNow, isOffline } from '@/store/reconnect';

let resumed = false; // once per app launch

export default function PlacesScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tree = useContainerTree();
  const kinds = useContainerKinds(); // a place (room, building) has no label, so no code in front of its name
  const place = usePlace((s) => s.place);
  const del = useDelete();
  const swipe = useSwipeScrollLock();
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [refreshing, setRefreshing] = useState(false);
  // "Search wider › Everything" on a container's page comes here with the words to search for
  const asked = useLocalSearchParams<{ find?: string; at?: string }>();
  useEffect(() => { if (typeof asked.find === 'string' && asked.find) setFilter(asked.find); }, [asked.find, asked.at]);
  const searching = filter.trim().length > 0;
  const rows = useMemo(() => flattenTree(tree.data ?? [], open, ''), [tree.data, open]);
  const names = useMemo(() => {
    const m = new Map<string, string>();
    const walk = (list: ContainerNode[]) => { for (const n of list) { m.set(n.id, n.name); walk(n.children ?? []); } };
    walk(tree.data ?? []);
    return m;
  }, [tree.data]);
  useFocusEffect(useCallback(() => {
    if (!resumed) {
      resumed = true;
      const last = placeStore.get().lastViewedContainerId;
      if (last) { router.push({ pathname: '/container/[id]', params: { id: last } }); return; }
    }
    setLastViewedContainer(null); // back on the list: that is where we stopped
  }, [router]));
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const refresh = async () => {
    setRefreshing(true);
    // pulling down while not connected asks the server again first
    try { if (isOffline()) await checkNow(); await tree.refetch(); } finally { setRefreshing(false); }
  };

  return (
    <Screen padded={false} style={{ paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md, gap: space.md }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Title large>Places</Title>
          <Button title="New" icon="add" small variant="primary" onPress={() => router.push('/container/new')} />
        </Row>
        <Input value={filter} onChangeText={setFilter} placeholder="Search all items and places" autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" returnKeyType="search" />
        <OfflineNote />
      </View>
      {searching ? (
        <ScrollView keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }}>
          <Found flat text={filter} />
        </ScrollView>
      ) : (
      <>
      {tree.isLoading && !tree.data ? <Loading /> : null}
      <FlashList
        data={rows}
        keyExtractor={(r) => r.node.id}
        scrollEnabled={swipe.scrollEnabled}
        onScrollBeginDrag={closeSwipeRows}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        refreshing={refreshing}
        onRefresh={() => void refresh()}
        renderItem={({ item: r }) => {
          const n = r.node;
          const current = place?.id === n.id;
          return (
            <SwipeRow resetKey={n.id} bg={t.bg} onSwipeChange={swipe.onSwipeChange} onDelete={() => del.deleteContainer(n, { hasContents: (n.children?.length ?? 0) > 0 || (n.item_count ?? 0) > 0, parentName: n.parent_id ? names.get(n.parent_id) : null })}>
              <Pressable
                onPress={() => router.push({ pathname: '/container/[id]', params: { id: n.id } })}
                onLongPress={() => r.hasKids && toggle(n.id)}
                accessibilityLabel={n.subtree_item_count ? [n.name, itemsCount(n.subtree_item_count), contentsLine(n)].filter(Boolean).join(', ') : undefined}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 58, paddingVertical: 8, paddingRight: space.lg, paddingLeft: 6 + r.depth * 20, gap: 10, backgroundColor: pressed ? t.elevated : current ? t.chipSelected : t.bg })}
              >
                <Pressable hitSlop={10} onPress={() => toggle(n.id)} disabled={!r.hasKids} accessibilityLabel={r.open ? 'Collapse' : 'Expand'} style={{ width: 24, height: 40, alignItems: 'center', justifyContent: 'center' }}>
                  {r.hasKids ? <Ionicons name={r.open ? 'chevron-down' : 'chevron-forward'} size={16} color={t.muted} /> : null}
                </Pressable>
                <IconTile name={iconForKind(n.kind) as keyof typeof Ionicons.glyphMap} size={38} />
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <CodedName code={listCode(n, kinds.data)} name={n.name} />
                  <Txt muted size={13} numberOfLines={1}>{contentsLine(n)}</Txt>
                </View>
                <RowCount n={n.subtree_item_count} />
              </Pressable>
            </SwipeRow>
          );
        }}
        ListEmptyComponent={!tree.isLoading ? <Empty icon="file-tray-stacked-outline" title="No places yet" hint="Start with a building or room, then add the boxes inside it." /> : null}
        contentContainerStyle={{ paddingBottom: 40 }}
      />
      </>
      )}
    </Screen>
  );
}
