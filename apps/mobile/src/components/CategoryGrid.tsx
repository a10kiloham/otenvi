import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, View } from 'react-native';
import type { Category } from '@inventory/shared';
import { radius, space, useTheme } from '@/lib/theme';
import { Txt } from './ui';

/** One picture per group of the category list; anything else gets a folder. */
const ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  EL: 'hardware-chip-outline',
  FA: 'build-outline',
  HDW: 'construct-outline',
  ME: 'cog-outline',
  TL: 'hammer-outline',
  ELEC: 'flash-outline',
  LGT: 'bulb-outline',
  POW: 'battery-half-outline',
  PC: 'desktop-outline',
  DESK: 'briefcase-outline',
  PL: 'water-outline',
  CH: 'color-fill-outline',
  '3D': 'cube-outline',
  HOME: 'home-outline',
  MISC: 'help-circle-outline',
};

/**
 * Categories as tiles, two to a row. Under each name: how many items it holds (`counts`, else the
 * category's own count). A last tile on its own keeps the width of the others.
 */
export function CategoryGrid({ categories, onPick, counts }: { categories: Category[]; onPick: (c: Category) => void; /** items per category id, when the caller counts differently (a group with everything under it) */ counts?: Record<string, number> }) {
  const t = useTheme();
  const rows: Category[][] = [];
  for (let i = 0; i < categories.length; i += 2) rows.push(categories.slice(i, i + 2));
  return (
    <View style={{ gap: space.sm }}>
      {rows.map((row) => (
        <View key={row[0]!.id} style={{ flexDirection: 'row', gap: space.sm }}>
          {row.map((c) => {
            const n = counts?.[c.id] ?? c.item_count ?? 0;
            return (
              <Pressable key={c.id} onPress={() => onPick(c)} style={({ pressed }) => ({ flex: 1, minWidth: 0, minHeight: 84, backgroundColor: t.card, borderRadius: radius.lg, borderWidth: 1, borderColor: t.border, padding: space.md, justifyContent: 'space-between', gap: 6, opacity: pressed ? 0.7 : 1 })}>
                <Ionicons name={ICONS[c.code] ?? 'folder-outline'} size={22} color={t.accent} />
                <View>
                  <Txt weight="700" numberOfLines={2}>{c.name}</Txt>
                  <Txt muted size={12} numberOfLines={1}>{n ? `${n} item${n === 1 ? '' : 's'}` : 'Nothing yet'}</Txt>
                </View>
              </Pressable>
            );
          })}
          {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
        </View>
      ))}
    </View>
  );
}
