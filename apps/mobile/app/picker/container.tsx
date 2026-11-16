/** Container picker: searchable tree with expand/collapse; returns via the picker store. */
import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useContainerTree } from '@/api/queries';
import { contentsLine } from '@/components/ItemRow';
import { Button, IconTile, Input, Loading, Screen, Txt } from '@/components/ui';
import type { ContainerNode } from '@/api/endpoints';
import { flattenTree } from '@/lib/tree';
import { placeFromContainer } from '@/lib/place-ref';
import { iconForKind, space, useTheme } from '@/lib/theme';
import { resolveContainerPicker } from '@/store/picker';
import { usePlace } from '@/store/place';

export default function ContainerPicker() {
  const t = useTheme();
  const router = useRouter();
  const { title, allowNone } = useLocalSearchParams<{ title?: string; allowNone?: string }>();
  const tree = useContainerTree();
  const place = usePlace((s) => s.place);
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => new Set(place?.crumbs?.map((c) => c.id) ?? []));
  const rows = useMemo(() => flattenTree(tree.data ?? [], open, filter), [tree.data, open, filter]);

  const pick = (n: ContainerNode) => {
    resolveContainerPicker(placeFromContainer({ ...n, crumbs: undefined }));
    router.back();
  };

  return (
    <Screen padded={false}>
      <Stack.Screen options={{ title: title ?? 'Choose container' }} />
      <View style={{ padding: space.lg, paddingBottom: space.sm, gap: space.sm }}>
        <Input value={filter} onChangeText={setFilter} placeholder="Search places" autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" />
        {allowNone === '1' ? <Button title="Not inside anything" icon="close-circle-outline" onPress={() => { resolveContainerPicker({ id: '', name: '', short_code: '', kind: '' }); router.back(); }} /> : null}
      </View>
      {tree.isLoading ? <Loading /> : null}
      <FlashList
        data={rows}
        keyExtractor={(r) => r.node.id}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        renderItem={({ item: r }) => (
          <Pressable onPress={() => pick(r.node)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 58, paddingVertical: 8, paddingRight: space.lg, paddingLeft: 6 + r.depth * 20, backgroundColor: pressed ? t.elevated : 'transparent', gap: 10 })}>
            <Pressable hitSlop={10} onPress={() => setOpen((s) => { const n = new Set(s); n.has(r.node.id) ? n.delete(r.node.id) : n.add(r.node.id); return n; })} disabled={!r.hasKids} style={{ width: 24, height: 40, alignItems: 'center', justifyContent: 'center' }}>
              {r.hasKids ? <Ionicons name={r.open ? 'chevron-down' : 'chevron-forward'} size={16} color={t.muted} /> : null}
            </Pressable>
            <IconTile name={iconForKind(r.node.kind) as keyof typeof Ionicons.glyphMap} size={38} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Txt size={16} weight="600" numberOfLines={1}>{r.node.name}</Txt>
              <Txt muted size={13} numberOfLines={1}>{contentsLine(r.node)}</Txt>
            </View>
            {place?.id === r.node.id ? <Ionicons name="checkmark" size={18} color={t.accent} /> : null}
          </Pressable>
        )}
        ListEmptyComponent={!tree.isLoading ? <Txt muted style={{ padding: space.lg, textAlign: 'center' }}>No containers{filter ? ' match' : ' yet'}</Txt> : null}
        contentContainerStyle={{ paddingBottom: 40 }}
      />
    </Screen>
  );
}
