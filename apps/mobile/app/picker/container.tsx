/**
 * Container picker: searchable tree with expand/collapse; returns via the picker store.
 *
 * When it is choosing where to move things (`from` is given) it opens with the place they are in
 * unfolded, shows that place greyed out (it is not a destination), leaves out the containers being
 * moved, and lists the destinations used lately first.
 */
import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useContainerKinds, useContainerTree } from '@/api/queries';
import { contentsLine } from '@/components/ItemRow';
import { Button, CodedName, IconTile, Input, Loading, Screen, Txt } from '@/components/ui';
import type { ContainerNode } from '@/api/endpoints';
import { FROM_VARIOUS } from '@/hooks/usePlacePicker';
import { listCode } from '@/lib/list-code';
import { pathTo, pickerRows, type PickerRow } from '@/lib/move';
import { placeFromContainer } from '@/lib/place-ref';
import { iconForKind, space, useTheme } from '@/lib/theme';
import { resolveContainerPicker } from '@/store/picker';
import { usePlace } from '@/store/place';

const NONE: string[] = [];

export default function ContainerPicker() {
  const t = useTheme();
  const router = useRouter();
  const { title, allowNone, from, exclude, recent } = useLocalSearchParams<{ title?: string; allowNone?: string; from?: string; exclude?: string; recent?: string }>();
  const moving = from !== undefined; // choosing a destination for things that are in `from` now
  const fromId = from && from !== 'none' && from !== FROM_VARIOUS ? from : null;
  const tree = useContainerTree();
  const kinds = useContainerKinds(); // a place (room, building) has no label, so no code in front of its name
  const place = usePlace((s) => s.place);
  const recents = usePlace((s) => s.recentDestinations) ?? NONE;
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => new Set(place?.crumbs?.map((c) => c.id) ?? []));
  // a move starts with the place the things are in unfolded: the boxes next to it are the likely destinations
  const unfolded = useRef(false);
  useEffect(() => {
    if (unfolded.current || !fromId || !tree.data) return;
    unfolded.current = true;
    const path = pathTo(tree.data, fromId);
    if (path.length) setOpen((s) => new Set([...s, ...path]));
  }, [tree.data, fromId]);
  const rows = useMemo(
    () => pickerRows(tree.data ?? [], { open, filter, from: fromId, exclude: exclude ? exclude.split(',').filter(Boolean) : NONE, recent: recent === '1' ? recents : NONE }),
    [tree.data, open, filter, fromId, exclude, recent, recents],
  );

  const pick = (n: ContainerNode) => {
    resolveContainerPicker(placeFromContainer({ ...n, crumbs: undefined }));
    router.back();
  };
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const renderRow = (r: PickerRow) => {
    if (r.type === 'header') {
      return <Txt muted size={13} weight="600" numberOfLines={1} style={{ paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: 6, textTransform: 'uppercase', letterSpacing: 0.6 }}>{r.title}</Txt>;
    }
    const n = r.node;
    return (
      <Pressable
        onPress={() => pick(n)}
        disabled={r.here}
        accessibilityState={{ disabled: r.here }}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 58, paddingVertical: 8, paddingRight: space.lg, paddingLeft: 6 + r.depth * 20, backgroundColor: pressed ? t.elevated : 'transparent', gap: 10 })}
      >
        <Pressable hitSlop={10} onPress={() => toggle(n.id)} disabled={!r.hasKids} accessibilityLabel={r.open ? 'Collapse' : 'Expand'} style={{ width: 24, height: 40, alignItems: 'center', justifyContent: 'center' }}>
          {r.hasKids ? <Ionicons name={r.open ? 'chevron-down' : 'chevron-forward'} size={16} color={t.muted} /> : null}
        </Pressable>
        <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, opacity: r.here ? 0.45 : 1 }}>
          <IconTile name={iconForKind(n.kind) as keyof typeof Ionicons.glyphMap} size={38} tone={r.here ? 'muted' : 'accent'} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <CodedName code={listCode(n, kinds.data)} name={n.name} />
            <Txt muted size={13} numberOfLines={1}>{r.recent && r.trail ? `In ${r.trail}` : contentsLine(n)}</Txt>
          </View>
        </View>
        {r.here ? <Txt muted size={13} numberOfLines={1} style={{ flexShrink: 0 }}>Here now</Txt> : null}
        {!moving && place?.id === n.id ? <Ionicons name="checkmark" size={18} color={t.accent} /> : null}
      </Pressable>
    );
  };

  return (
    <Screen padded={false}>
      <Stack.Screen options={{ title: title ?? 'Choose container' }} />
      <View style={{ padding: space.lg, paddingBottom: space.sm, gap: space.sm }}>
        <Input value={filter} onChangeText={setFilter} placeholder="Search places" autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" />
        {allowNone === '1' && from !== 'none' ? <Button title="Not inside anything" icon="close-circle-outline" onPress={() => { resolveContainerPicker({ id: '', name: '', short_code: '', kind: '' }); router.back(); }} /> : null}
      </View>
      {tree.isLoading ? <Loading /> : null}
      <FlashList
        data={rows}
        keyExtractor={(r) => r.key}
        getItemType={(r) => r.type}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => renderRow(item)}
        ListEmptyComponent={!tree.isLoading ? <Txt muted style={{ padding: space.lg, textAlign: 'center' }}>No containers{filter ? ' match' : ' yet'}</Txt> : null}
        contentContainerStyle={{ paddingBottom: 40 }}
      />
    </Screen>
  );
}
