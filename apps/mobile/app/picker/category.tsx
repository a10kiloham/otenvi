import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { KeyboardAvoid } from '@/components/KeyboardAvoid';
import { FlashList } from '@shopify/flash-list';
import { useCategories } from '@/api/queries';
import { Input, Loading, Screen, Txt } from '@/components/ui';
import { space, useTheme } from '@/lib/theme';
import { resolveCategoryPicker } from '@/store/picker';
import { bumpCategoryUsage, rankCategories, usePlace } from '@/store/place';

export default function CategoryPicker() {
  const t = useTheme();
  const router = useRouter();
  const cats = useCategories();
  const usage = usePlace((s) => s.categoryUsage);
  const [filter, setFilter] = useState('');
  const rows = useMemo(() => {
    const all = cats.data ?? [];
    const f = filter.trim().toLowerCase();
    const list = f ? all.filter((c) => c.name.toLowerCase().includes(f) || c.path.toLowerCase().includes(f) || c.code.toLowerCase() === f || c.synonyms.some((s) => s.toLowerCase().includes(f))) : all;
    return f ? rankCategories(list, usage) : [...list].sort((a, b) => a.path.localeCompare(b.path));
  }, [cats.data, filter, usage]);
  return (
    <Screen padded={false}>
      <View style={{ padding: space.lg, paddingBottom: space.sm }}>
        <Input value={filter} onChangeText={setFilter} placeholder="Search categories" autoFocus autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" />
      </View>
      {cats.isLoading ? <Loading /> : null}
      <KeyboardAvoid>
      <FlashList
        data={rows}
        keyExtractor={(c) => c.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderItem={({ item: c }) => (
          <Pressable onPress={() => { bumpCategoryUsage(c.id); resolveCategoryPicker(c); router.back(); }} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingVertical: 10, paddingHorizontal: space.lg, paddingLeft: space.lg + (filter ? 0 : c.depth * 14), gap: 10, backgroundColor: pressed ? t.elevated : 'transparent' })}>
            <Ionicons name={c.depth === 0 ? 'folder-outline' : 'pricetag-outline'} size={16} color={t.accent} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt weight={c.depth === 0 ? '700' : '500'} numberOfLines={1}>{c.name}</Txt>
              {filter ? <Txt muted size={12} numberOfLines={1}>{c.path}</Txt> : null}
            </View>
            {c.item_count ? <Txt muted size={12} style={{ flexShrink: 0 }}>{c.item_count}</Txt> : null}
          </Pressable>
        )}
        contentContainerStyle={{ paddingBottom: 40 }}
      />
      </KeyboardAvoid>
    </Screen>
  );
}
