/**
 * Guided add, step 1: top-level categories ordered by how often they were picked (then by item
 * count). Tapping drills into subcategories or straight to the chip form.
 */
import { useRouter } from 'expo-router';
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
  const top = useMemo(() => rankCategories((cats.data ?? []).filter((c) => c.parent_id === null), usage), [cats.data, usage]);
  const childCounts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of cats.data ?? []) if (c.parent_id) m[c.parent_id] = (m[c.parent_id] ?? 0) + 1;
    return m;
  }, [cats.data]);
  return (
    <Screen>
      <ScrollView contentContainerStyle={{ paddingVertical: space.lg, gap: space.md }}>
        <Txt muted size={13}>What are you adding?</Txt>
        {cats.isLoading ? <Loading /> : null}
        <CategoryGrid categories={top} childCounts={childCounts} onPick={(c) => { bumpCategoryUsage(c.id); router.push({ pathname: '/guided/[categoryId]', params: { categoryId: c.id } }); }} />
        <View style={{ marginTop: space.md }}>
          <Button title="No category — just fields" icon="create-outline" onPress={() => router.push({ pathname: '/guided/[categoryId]', params: { categoryId: 'none', form: '1' } })} />
        </View>
      </ScrollView>
    </Screen>
  );
}
