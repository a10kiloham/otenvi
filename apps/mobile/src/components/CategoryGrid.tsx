import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, View } from 'react-native';
import type { Category } from '@inventory/shared';
import { radius, space, useTheme } from '@/lib/theme';
import { Txt } from './ui';

const ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  EL: 'hardware-chip-outline',
  FA: 'build-outline',
  HW: 'construct-outline',
  TO: 'hammer-outline',
  CO: 'flask-outline',
  OT: 'ellipsis-horizontal-circle-outline',
};

export function CategoryGrid({ categories, onPick, childCounts }: { categories: Category[]; onPick: (c: Category) => void; childCounts?: Record<string, number> }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
      {categories.map((c) => {
        const kids = childCounts?.[c.id] ?? 0;
        return (
          <Pressable key={c.id} onPress={() => onPick(c)} style={({ pressed }) => ({ width: '48%', flexGrow: 1, minHeight: 84, backgroundColor: t.card, borderRadius: radius.lg, borderWidth: 1, borderColor: t.border, padding: space.md, justifyContent: 'space-between', opacity: pressed ? 0.7 : 1 })}>
            <Ionicons name={ICONS[c.code] ?? 'folder-outline'} size={22} color={t.accent} />
            <View>
              <Txt weight="700" numberOfLines={2}>{c.name}</Txt>
              <Txt muted size={12}>{[c.item_count ? `${c.item_count} item${c.item_count === 1 ? '' : 's'}` : null, kids ? `${kids} sub` : null].filter(Boolean).join(' · ') || c.code}</Txt>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
