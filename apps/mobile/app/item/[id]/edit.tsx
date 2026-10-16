/** Full edit form: all fields including "Other fields" and raw name control. */
import { useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorMessage } from '@/api/client';
import { endpoints, type ItemInput } from '@/api/endpoints';
import { invalidateItem, useCategories, useCategoryForm, useItem } from '@/api/queries';
import { ParamForm } from '@/components/ParamForm';
import { Button, Card, Chip, Input, Loading, Row, Screen, Section, Txt } from '@/components/ui';
import { useCategoryPicker } from '@/hooks/usePlacePicker';
import { haptic } from '@/lib/haptics';
import { space, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';

export default function EditItemScreen() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useItem(id);
  const cats = useCategories();
  const pickCategory = useCategoryPicker();
  const [f, setF] = useState<ItemInput | null>(null);
  const form = useCategoryForm(f?.category_id ?? null, !!f);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (item.data && !f) {
      const it = item.data;
      setF({ name: it.name, name_auto: !!it.name_auto, category_id: it.category_id, description: it.description, manufacturer: it.manufacturer, mpn: it.mpn, package: it.package, quantity: it.quantity, quantity_unit: it.quantity_unit, pack_quantity: it.pack_quantity, min_quantity: it.min_quantity, datasheet_url: it.datasheet_url, notes: it.notes, tags: it.tags, params: { ...it.params }, status: it.status });
    }
  }, [item.data, f]);

  if (!f || !item.data) return <Screen><Loading /></Screen>;
  const set = (p: Partial<ItemInput>) => setF((x) => ({ ...x!, ...p }));
  const cat = cats.data?.find((c) => c.id === f.category_id);
  const save = async () => {
    setSaving(true);
    try {
      await endpoints.updateItem(id!, { ...f, name: f.name_auto ? null : f.name });
      invalidateItem(qc, id!, [item.data?.container_id]);
      haptic.success();
      toast('Saved', { kind: 'success' });
      router.back();
    } catch (e) {
      haptic.error();
      toast(errorMessage(e), { kind: 'error' });
    } finally {
      setSaving(false);
    }
  };
  const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));

  return (
    <Screen padded={false}>
      <Stack.Screen options={{ headerRight: () => <Button title="Save" small variant="primary" loading={saving} onPress={save} /> }} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: insets.bottom + 40, gap: space.sm }} keyboardShouldPersistTaps="handled">
          <Section title="Name" style={{ marginTop: 0 }}>
            <Card style={{ gap: space.sm }}>
              <Input value={f.name ?? ''} onChangeText={(v) => set({ name: v, name_auto: false })} placeholder="Name" editable={!f.name_auto} style={{ opacity: f.name_auto ? 0.6 : 1 }} />
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt size={13} muted>Auto-compose from parameters</Txt>
                <Switch value={!!f.name_auto} onValueChange={(v) => set({ name_auto: v })} trackColor={{ true: t.accent }} />
              </Row>
            </Card>
          </Section>
          <Section title="Category">
            <Card onPress={() => pickCategory((c) => set({ category_id: c.id }))}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt weight="600">{cat?.path ?? 'None'}</Txt>
                <Txt muted>change</Txt>
              </Row>
            </Card>
          </Section>
          <Section title="Parameters">
            <Card>
              <ParamForm fields={form.data?.fields ?? []} params={f.params ?? {}} onChange={(params) => set({ params })} maxChips={6} />
            </Card>
          </Section>
          <Section title="Identity">
            <Card style={{ gap: space.sm }}>
              <Input value={f.manufacturer ?? ''} onChangeText={(v) => set({ manufacturer: v || null })} placeholder="Manufacturer" />
              <Input value={f.mpn ?? ''} onChangeText={(v) => set({ mpn: v || null })} placeholder="MPN" autoCapitalize="characters" autoCorrect={false} />
              <Input value={f.package ?? ''} onChangeText={(v) => set({ package: v || null })} placeholder="Package" autoCapitalize="characters" autoCorrect={false} />
              <Input value={f.description ?? ''} onChangeText={(v) => set({ description: v || null })} placeholder="Description" />
              <Input value={f.datasheet_url ?? ''} onChangeText={(v) => set({ datasheet_url: v || null })} placeholder="Datasheet URL" autoCapitalize="none" keyboardType="url" />
              <Input value={f.notes ?? ''} onChangeText={(v) => set({ notes: v || null })} placeholder="Notes" multiline />
              <Input value={(f.tags ?? []).join(', ')} onChangeText={(v) => set({ tags: v.split(',').map((s) => s.trim()).filter(Boolean) })} placeholder="Tags (comma separated)" autoCapitalize="none" />
            </Card>
          </Section>
          <Section title="Stock">
            <Card style={{ gap: space.sm }}>
              <Row>
                <View style={{ flex: 1 }}><Txt muted size={12}>Quantity</Txt><Input value={String(f.quantity ?? 0)} onChangeText={(v) => set({ quantity: num(v) ?? 0 })} keyboardType="decimal-pad" /></View>
                <View style={{ flex: 1 }}><Txt muted size={12}>Unit</Txt><Input value={f.quantity_unit ?? 'pcs'} onChangeText={(v) => set({ quantity_unit: v })} autoCapitalize="none" /></View>
              </Row>
              <Row>
                <View style={{ flex: 1 }}><Txt muted size={12}>Pack qty</Txt><Input value={f.pack_quantity == null ? '' : String(f.pack_quantity)} onChangeText={(v) => set({ pack_quantity: num(v) })} keyboardType="decimal-pad" /></View>
                <View style={{ flex: 1 }}><Txt muted size={12}>Min qty</Txt><Input value={f.min_quantity == null ? '' : String(f.min_quantity)} onChangeText={(v) => set({ min_quantity: num(v) })} keyboardType="decimal-pad" /></View>
              </Row>
              <Row>
                {(['active', 'depleted', 'archived'] as const).map((s) => (
                  <Chip key={s} small label={s} selected={f.status === s} onPress={() => set({ status: s })} />
                ))}
              </Row>
            </Card>
          </Section>
          <Button title="Save changes" variant="primary" icon="checkmark" loading={saving} onPress={save} style={{ marginTop: space.md }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
