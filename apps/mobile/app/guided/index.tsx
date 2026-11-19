/**
 * Guided add, step 1: the groups of the category list, ordered by how often they were picked, then by
 * how many items they hold (everything under them); "Unsorted" is always last. Tapping drills into
 * the group's categories or straight to the chip form.
 */
import { useRouter } from 'expo-router';
import { CATCH_ALL_GROUPS } from '@inventory/shared';
import React, { useMemo } from 'react';
import { ScrollView, View } from 'react-native';
import { useCategories } from '@/api/queries';
import { CategoryGrid } from '@/components/CategoryGrid';
import { Button, Loading, Screen, Txt } from '@/components/ui';
import { space } from '@/lib/theme';
import { bumpCategoryUsage, rankCategories, usePlace } from '@/store/place';

export default function GuidedIndex() {
  const router = useRouter();
  const cats = useCategories();
  const usage = usePlace((s) => s.categoryUsage);
  // a group counts everything filed under it; the most used and fullest groups come first, the catch-all last
  const totals = useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of cats.data ?? []) { const g = c.parent_id ?? c.id; m[g] = (m[g] ?? 0) + (c.item_count ?? 0); }
    return m;
  }, [cats.data]);
  const top = useMemo(() => {
    const groups = (cats.data ?? []).filter((c) => c.parent_id === null);
    const ranked = rankCategories(groups.map((g) => ({ ...g, item_count: totals[g.id] ?? 0 })), usage);
    return [...ranked.filter((g) => !CATCH_ALL_GROUPS.has(g.code)), ...ranked.filter((g) => CATCH_ALL_GROUPS.has(g.code))];
  }, [cats.data, usage, totals]);
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingVertical: space.lg, gap: space.md }}>
        <Txt muted size={13}>What are you adding?</Txt>
        {cats.isLoading ? <Loading /> : null}
        <CategoryGrid categories={top} counts={totals} onPick={(c) => { bumpCategoryUsage(c.id); router.push({ pathname: '/guided/[categoryId]', params: { categoryId: c.id } }); }} />
        <View style={{ marginTop: space.md }}>
          <Button title="No category" icon="create-outline" onPress={() => router.push({ pathname: '/guided/[categoryId]', params: { categoryId: 'none', form: '1' } })} />
        </View>
      </ScrollView>
    </Screen>
  );
}
