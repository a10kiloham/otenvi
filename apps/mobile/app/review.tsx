/**
 * Review before save. Designed to fit one screen for the common case: image, name, category,
 * ranked param chips, quantity, place, print toggle, Save.
 */
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Stack, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { composeName, nextInSequence, typedName, type Category } from '@inventory/shared';
import { thumbUrl } from '@/api/client';
import { imageHeaders } from '@/api/endpoints';
import { useCategories, useCategoryForm, useContainer, useLabelSizes, useItemLabelsEnabled } from '@/api/queries';
import { ParamForm } from '@/components/ParamForm';
import { QuantityStepper } from '@/components/QuantityStepper';
import { Button, Card, Chip, IconButton, Input, Row, Screen, Txt } from '@/components/ui';
import { useCategoryPicker, useContainerPicker } from '@/hooks/usePlacePicker';
import { useDefaultItemSize } from '@/hooks/usePrint';
import { useSaveDraft } from '@/lib/save-item';
import { space, useTheme } from '@/lib/theme';
import { emptyDraft, patchDraft, setDraft, useDraft } from '@/store/draft';
import { setPrintOnSave, usePlace } from '@/store/place';
import { useSettings } from '@/store/settings';

export default function ReviewScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const d = useDraft();
  const categories = useCategories();
  const form = useCategoryForm(d.categoryId);
  const container = useContainer(d.containerId ?? undefined);
  const sizes = useLabelSizes();
  const printOnSave = usePlace((s) => s.printOnSave);
  const autoPrintSetting = useSettings((s) => s.autoPrintOnSave);
  const defaultSize = useDefaultItemSize();
  const [sizeId, setSizeId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pickContainer = useContainerPicker();
  const pickCategory = useCategoryPicker();
  const save = useSaveDraft();
  const itemLabelsEnabled = useItemLabelsEnabled();
  const wantPrint = itemLabelsEnabled && (printOnSave || autoPrintSetting);

  // resolve a category path guess (identify / lookup without id) to an id
  useEffect(() => {
    if (d.categoryId || !d.categoryPath || !categories.data) return;
    const path = d.categoryPath.toLowerCase().replace(/\s*[>/›]\s*/g, ' / ');
    const leaf = path.split(' / ').pop() ?? '';
    const hit = categories.data.find((c) => c.path.toLowerCase() === path) ?? categories.data.find((c) => c.name.toLowerCase() === leaf) ?? categories.data.find((c) => c.synonyms?.some((s) => s.toLowerCase() === leaf));
    if (hit) patchDraft({ categoryId: hit.id, categoryPath: hit.path });
  }, [d.categoryId, d.categoryPath, categories.data]);

  const category: Category | undefined = useMemo(() => categories.data?.find((c) => c.id === d.categoryId), [categories.data, d.categoryId]);
  const schema = form.data?.schema ?? category?.param_schema ?? [];
  const primaryKey = schema.find((f) => f.showOnLabel === 1)?.key ?? null;

  const autoName = useMemo(() => {
    try {
      return (
        composeName({ categoryName: category?.name ?? null, noun: category?.noun ?? null, nameTemplate: category?.name_template ?? null, schema, params: d.params, mpn: d.mpn, manufacturer: d.manufacturer, package: d.package, includeMpn: !!d.mpn && !category }) ||
        d.description ||
        d.mpn ||
        ''
      );
    } catch {
      return d.description || d.mpn || '';
    }
  }, [category, schema, d.params, d.mpn, d.manufacturer, d.package, d.description]);

  const nameShown = d.nameAuto ? autoName : d.name;
  const image = d.imageUri ?? thumbUrl(d.imageUrl, 320);

  const doSave = async (mode: 'save' | 'new' | 'finish') => {
    if (saving) return;
    setSaving(true);
    const snapshot = { ...d, name: d.nameAuto ? '' : d.name };
    const opts = { print: wantPrint, sizeId: sizeId ?? defaultSize };
    if (mode === 'finish') {
      // Save and Finish: back to the container the item went into (or wherever we came from when unplaced)
      setSaving(false);
      void save(snapshot, opts);
      if (d.containerId) router.navigate({ pathname: '/container/[id]', params: { id: d.containerId } });
      else router.back();
      return;
    }
    if (mode === 'new') {
      setSaving(false);
      void save(snapshot, opts);
      if (d.typedText !== null) {
        // came from the typed line: back to it with the next number in the sequence pre-filled
        setDraft({ ...emptyDraft(), containerId: d.containerId });
        router.replace({ pathname: '/manual', params: { text: nextInSequence(d.typedText) } });
        return;
      }
      // keep category/params/container, clear identity fields
      setDraft({ ...emptyDraft(), categoryId: d.categoryId, categoryPath: d.categoryPath, params: { ...d.params }, package: d.package, containerId: d.containerId, quantity: d.quantity, focusPrimary: true });
      return;
    }
    // optimistic: back to the camera immediately, network continues in the background
    router.back();
    void save(snapshot, opts);
  };

  return (
    <Screen padded={false}>
      <Stack.Screen options={{ title: d.itemId ? 'Review (editing)' : 'Review', headerRight: () => <Button title="Save" variant="primary" small onPress={() => doSave('save')} loading={saving} /> }} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + 100 }} keyboardShouldPersistTaps="handled">
          <Row align="flex-start">
            <Pressable onPress={() => {}} style={{ width: 84, height: 84, borderRadius: 12, backgroundColor: t.elevated, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
              {image ? <Image source={{ uri: image, headers: imageHeaders() }} style={{ width: 84, height: 84 }} contentFit="cover" /> : <Ionicons name="image-outline" size={28} color={t.muted} />}
            </Pressable>
            <View style={{ flex: 1, gap: 6 }}>
              <Row>
                <Input
                  value={nameShown}
                  onChangeText={(v) => patchDraft({ name: v, nameAuto: false })}
                  placeholder="Name (auto-composed)"
                  style={{ flex: 1, fontWeight: '600' }}
                />
                {d.nameAuto ? <Chip small label="auto" selected /> : <IconButton name="refresh" size={18} onPress={() => patchDraft({ nameAuto: true, name: '' })} />}
              </Row>
              <Pressable onPress={() => pickCategory((c) => patchDraft((cur) => ({ categoryId: c.id, categoryPath: c.path, ...(cur.typedText && !cur.nameAuto ? { name: typedName(cur.typedText, c.name) } : {}) })))} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, opacity: pressed ? 0.6 : 1 })}>
                <Ionicons name="pricetags-outline" size={14} color={t.accent} />
                <Txt size={13} color={t.accent} numberOfLines={1} style={{ flex: 1 }}>{category?.path ?? d.categoryPath ?? 'Choose category'}</Txt>
                <Ionicons name="chevron-forward" size={14} color={t.muted} />
              </Pressable>
              {d.mpn || d.manufacturer ? <Txt muted size={12} numberOfLines={1}>{[d.manufacturer, d.mpn].filter(Boolean).join(' · ')}</Txt> : null}
            </View>
          </Row>

          <Card>
            <ParamForm fields={form.data?.fields ?? []} params={d.params} onChange={(params) => patchDraft({ params })} compact focusKey={d.focusPrimary ? primaryKey : null} />
          </Card>

          <Card>
            <QuantityStepper value={d.quantity} onChange={(quantity) => patchDraft({ quantity })} />
            {d.packQuantity ? <Txt muted size={12} style={{ textAlign: 'center', marginTop: 4 }}>pack of {d.packQuantity}</Txt> : null}
          </Card>

          <Card onPress={() => pickContainer((p) => patchDraft({ containerId: p.id || null }), { allowNone: true })}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Row style={{ flex: 1 }}>
                <Ionicons name="location-outline" size={18} color={t.accent} />
                <View style={{ flex: 1 }}>
                  <Txt weight="600" numberOfLines={1}>{container.data?.name ?? (d.containerId ? '…' : 'No place')}</Txt>
                  {container.data?.crumbs?.length ? <Txt muted size={12} numberOfLines={1}>{container.data.crumbs.map((c) => c.name).join(' › ')}</Txt> : null}
                </View>
              </Row>
              <Ionicons name="chevron-forward" size={16} color={t.muted} />
            </Row>
          </Card>

          <Card>
            <Row style={{ justifyContent: 'space-between' }}>
              <Row>
                <Ionicons name="print-outline" size={18} color={t.accent} />
                <Txt weight="600">Print label now</Txt>
              </Row>
              <Switch value={wantPrint} onValueChange={(v) => setPrintOnSave(v)} trackColor={{ true: t.accent }} />
            </Row>
            {wantPrint ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: space.sm }}>
                {(sizes.data ?? []).filter((s) => s.variant === 'item' || s.variant === 'compartment' || s.variant === 'auto').map((s) => (
                  <Chip key={s.id} small label={s.name} selected={(sizeId ?? defaultSize) === s.id} onPress={() => setSizeId(s.id)} />
                ))}
              </ScrollView>
            ) : null}
          </Card>

          <MoreFields />
        </ScrollView>
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: space.lg, paddingBottom: insets.bottom + space.md, backgroundColor: t.bg, borderTopWidth: 1, borderTopColor: t.border, flexDirection: 'row', gap: space.sm }}>
          <Button title={d.itemId ? 'Save changes' : 'Save'} icon="checkmark" onPress={() => doSave('save')} loading={saving} style={{ flex: 1 }} />
          {d.itemId ? null : <Button title="Save and New…" icon="add" variant="primary" onPress={() => doSave('new')} style={{ flex: 1.4 }} />}
          {d.itemId ? null : <Button title="Save and Finish" icon="checkmark-done-outline" onPress={() => doSave('finish')} style={{ flex: 1.3 }} />}
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

function MoreFields() {
  const d = useDraft();
  const [open, setOpen] = useState(false);
  if (!open) return <Chip small muted icon="chevron-down" label="Manufacturer, MPN, notes…" onPress={() => setOpen(true)} style={{ alignSelf: 'center' }} />;
  return (
    <Card style={{ gap: space.sm }}>
      <Input value={d.manufacturer ?? ''} onChangeText={(v) => patchDraft({ manufacturer: v || null })} placeholder="Manufacturer" autoCapitalize="words" />
      <Input value={d.mpn ?? ''} onChangeText={(v) => patchDraft({ mpn: v || null })} placeholder="MPN" autoCapitalize="characters" autoCorrect={false} />
      <Input value={d.package ?? ''} onChangeText={(v) => patchDraft({ package: v || null })} placeholder="Package" autoCapitalize="characters" autoCorrect={false} />
      <Input value={d.description ?? ''} onChangeText={(v) => patchDraft({ description: v || null })} placeholder="Description" />
      <Input value={d.datasheetUrl ?? ''} onChangeText={(v) => patchDraft({ datasheetUrl: v || null })} placeholder="Datasheet URL" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      <Input value={d.notes ?? ''} onChangeText={(v) => patchDraft({ notes: v || null })} placeholder="Notes" multiline />
    </Card>
  );
}
