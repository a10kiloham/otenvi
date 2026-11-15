/**
 * Places: container tree browser with expand/collapse and counts. The app starts here and, on a cold
 * start, reopens the container page that was open last.
 */
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FlashList } from '@shopify/flash-list';
import { useContainerTree } from '@/api/queries';
import { Button, Empty, IconButton, Input, Loading, Row, Screen, Title, Txt } from '@/components/ui';
import { flattenTree } from '@/lib/tree';
import { iconForKind, space, useTheme } from '@/lib/theme';
import { placeStore, setLastViewedContainer, usePlace } from '@/store/place';

let resumed = false; // once per app launch

export default function PlacesScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const tree = useContainerTree();
  const place = usePlace((s) => s.place);
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const rows = useMemo(() => flattenTree(tree.data ?? [], open, filter), [tree.data, open, filter]);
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

  return (
    <Screen padded={false} style={{ paddingTop: insets.top }}>
      <View style={{ paddingHorizontal: space.lg, paddingBottom: space.sm, gap: space.sm }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Title>Places</Title>
          <Row>
            <IconButton name="refresh" onPress={() => tree.refetch()} />
            <Button title="New" icon="add" small variant="primary" onPress={() => router.push('/container/new')} />
          </Row>
        </Row>
        <Input value={filter} onChangeText={setFilter} placeholder="Filter containers" autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" />
      </View>
      {tree.isLoading && !tree.data ? <Loading /> : null}
      <FlashList
        data={rows}
        keyExtractor={(r) => r.node.id}
        renderItem={({ item: r }) => (
          <Pressable onPress={() => router.push({ pathname: '/container/[id]', params: { id: r.node.id } })} onLongPress={() => r.hasKids && toggle(r.node.id)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingRight: space.lg, paddingLeft: space.lg + r.depth * 18, gap: 8, backgroundColor: pressed ? t.elevated : place?.id === r.node.id ? t.chipSelected : 'transparent' })}>
            <Pressable hitSlop={10} onPress={() => toggle(r.node.id)} disabled={!r.hasKids} style={{ width: 22 }}>
              {r.hasKids ? <Ionicons name={r.open ? 'chevron-down' : 'chevron-forward'} size={16} color={t.muted} /> : null}
            </Pressable>
            <Ionicons name={iconForKind(r.node.kind) as any} size={20} color={t.accent} />
            <View style={{ flex: 1 }}>
              <Txt weight="600" numberOfLines={1}>{r.node.name}</Txt>
              <Txt muted size={12} numberOfLines={1}>{[r.node.content_hint, r.node.zone_code && !['building', 'room', 'workspace', 'vehicle'].includes(r.node.kind) ? `zone ${r.node.zone_code}` : null].filter(Boolean).join(' · ') || r.node.kind}</Txt>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Txt weight="600" size={13}>{r.node.subtree_item_count ?? r.node.item_count ?? 0}</Txt>
              <Txt mono muted size={11}>{r.node.short_code}</Txt>
            </View>
          </Pressable>
        )}
        ListEmptyComponent={!tree.isLoading ? <Empty icon="file-tray-stacked-outline" title={filter ? 'No matches' : 'No containers yet'} hint={filter ? undefined : 'Create a workspace, shelves, crates and bags; print labels for each.'} /> : null}
        contentContainerStyle={{ paddingBottom: 90 }}
      />
    </Screen>
  );
}
