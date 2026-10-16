/**
 * Guided add, steps 2–3: subcategories (if any) and the chip form ranked by usage. The previous
 * item's values in the same container are pre-selected so variants are two taps each.
 */
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCategories, useCategoryForm } from '@/api/queries';
import { CategoryGrid } from '@/components/CategoryGrid';
import { ParamForm } from '@/components/ParamForm';
import { QuantityStepper } from '@/components/QuantityStepper';
import { Button, Card, Loading, Row, Screen, Txt } from '@/components/ui';
import { space, useTheme } from '@/lib/theme';
import { patchDraft, useDraft } from '@/store/draft';
import { bumpCategoryUsage, previousValues, rankCategories, usePlace } from '@/store/place';

export default function GuidedCategory() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { categoryId, form: formFlag } = useLocalSearchParams<{ categoryId: string; form?: string }>();
  const id = categoryId === 'none' ? null : categoryId;
  const cats = useCategories();
  const usage = usePlace((s) => s.categoryUsage);
  const placeState = usePlace();
  const draft = useDraft();
  const category = cats.data?.find((c) => c.id === id);
  const children = useMemo(() => rankCategories((cats.data ?? []).filter((c) => c.parent_id === id && id !== null), usage), [cats.data, id, usage]);
  const childCounts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of cats.data ?? []) if (c.parent_id) m[c.parent_id] = (m[c.parent_id] ?? 0) + 1;
    return m;
  }, [cats.data]);
  const showForm = formFlag === '1' || (cats.data && children.length === 0);
  const form = useCategoryForm(id, !!showForm);
  const [params, setParams] = useState<Record<string, unknown>>({});
  const [qty, setQty] = useState(draft.quantity || 1);
  const [seeded, setSeeded] = useState(false);

  // pre-select previous values for this container + category
  useEffect(() => {
    if (!showForm || seeded) return;
    const prev = previousValues(placeState, draft.containerId, id);
    if (prev) {
      setParams({ ...prev.params });
      setQty(prev.quantity || 1);
    } else if (Object.keys(draft.params).length) setParams({ ...draft.params });
    setSeeded(true);
  }, [showForm, seeded, placeState, draft.containerId, draft.params, id]);

  const continueToReview = () => {
    patchDraft({ categoryId: id, categoryPath: category?.path ?? null, params, quantity: qty, package: typeof params.package === 'string' ? params.package : draft.package, source: 'manual' });
    router.push('/review');
  };

  return (
    <Screen padded={false}>
      <Stack.Screen options={{ title: category?.name ?? (id === null ? 'Fields' : 'Category') }} />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + 90 }} keyboardShouldPersistTaps="handled">
        {category ? <Txt muted size={12}>{category.path}</Txt> : null}
        {cats.isLoading ? <Loading /> : null}
        {!showForm && children.length ? (
          <>
            <CategoryGrid categories={children} childCounts={childCounts} onPick={(c) => { bumpCategoryUsage(c.id); router.push({ pathname: '/guided/[categoryId]', params: { categoryId: c.id } }); }} />
            <Button title={`Add as “${category?.name ?? ''}” without a subcategory`} onPress={() => router.push({ pathname: '/guided/[categoryId]', params: { categoryId: categoryId!, form: '1' } })} />
          </>
        ) : null}
        {showForm ? (
          <>
            {form.isLoading ? <Loading text="Loading form…" /> : null}
            {form.data ? (
              <Card>
                <ParamForm fields={form.data.fields} params={params} onChange={setParams} maxChips={8} />
              </Card>
            ) : null}
            <Card>
              <Txt size={13} weight="600" muted style={{ marginBottom: 6 }}>Quantity</Txt>
              <QuantityStepper value={qty} onChange={setQty} />
            </Card>
            {previousValues(placeState, draft.containerId, id) ? <Txt muted size={12} style={{ textAlign: 'center' }}>Pre-filled from the last item added to this place</Txt> : null}
          </>
        ) : null}
      </ScrollView>
      {showForm ? (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: space.lg, paddingBottom: insets.bottom + space.md, backgroundColor: t.bg, borderTopWidth: 1, borderTopColor: t.border }}>
          <Row>
            <Button title="Continue" variant="primary" icon="arrow-forward" onPress={continueToReview} style={{ flex: 1 }} />
          </Row>
        </View>
      ) : null}
    </Screen>
  );
}
