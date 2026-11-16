import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, View } from 'react-native';
import type { ContainerCrumb } from '@inventory/shared';
import { displayCode } from '@inventory/shared';
import { iconForKind, space, useTheme } from '@/lib/theme';
import { Txt } from './ui';

/** Vertical parent → child stack of containers ending at the item. */
export function WhereIsIt({ crumbs, item }: { crumbs: ContainerCrumb[] | null | undefined; item?: { name: string; short_code: string } }) {
  const t = useTheme();
  const router = useRouter();
  const list = crumbs ?? [];
  return (
    <View>
      {list.length === 0 ? <Txt muted>Not in any container</Txt> : null}
      {list.map((c, i) => (
        <Pressable key={c.id} onPress={() => router.push({ pathname: '/container/[id]', params: { id: c.id } })} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 6, paddingLeft: i * 14, opacity: pressed ? 0.6 : 1 })}>
          <Ionicons name={i === 0 ? (iconForKind(c.kind) as any) : 'return-down-forward-outline'} size={16} color={t.muted} />
          {i > 0 ? <Ionicons name={iconForKind(c.kind) as any} size={16} color={t.muted} /> : null}
          <Txt weight={i === list.length - 1 ? '700' : '500'} numberOfLines={1}>{c.name}</Txt>
          <Txt mono muted size={12} style={{ flexShrink: 0 }}>{displayCode('container', c.short_code)}</Txt>
        </Pressable>
      ))}
      {item ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 6, paddingLeft: list.length * 14 }}>
          <Ionicons name="return-down-forward-outline" size={16} color={t.muted} />
          <Ionicons name="pricetag-outline" size={16} color={t.accent} />
          <Txt weight="700" numberOfLines={1}>{item.name}</Txt>
          <Txt mono muted size={12} style={{ flexShrink: 0 }}>{displayCode('item', item.short_code)}</Txt>
        </View>
      ) : null}
    </View>
  );
}
