import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { displayCode } from '@inventory/shared';
import { absUrl, errorMessage } from '@/api/client';
import { endpoints, imageHeaders } from '@/api/endpoints';
import { invalidateItem, useItem, useItemLabelsEnabled, useMoveItemMutation, useQuantityMutation } from '@/api/queries';
import { ItemPhotos } from '@/components/ItemPhotos';
import { LabelPreview } from '@/components/LabelPreview';
import { PrintSheet } from '@/components/PrintSheet';
import { WhereIsIt } from '@/components/WhereIsIt';
import { Badge, Button, Card, Chip, Empty, IconButton, Input, KV, Loading, Row, Screen, Section, Txt } from '@/components/ui';
import { useContainerPicker } from '@/hooks/usePlacePicker';
import { useDefaultItemSize } from '@/hooks/usePrint';
import { fmtParam, fmtPrice, fmtQty, relTime } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { radius, space, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';

export default function ItemScreen() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useItem(id);
  const qty = useQuantityMutation(item.data);
  const move = useMoveItemMutation();
  const pickContainer = useContainerPicker();
  const defaultSize = useDefaultItemSize();
  const itemLabels = useItemLabelsEnabled(); // labels go on containers unless the server setting says otherwise
  const [print, setPrint] = useState(false);
  const [setQty, setSetQty] = useState<string | null>(null);

  if (item.isLoading && !item.data) return <Screen><Loading /></Screen>;
  if (!item.data) return <Screen><Empty icon="alert-circle-outline" title="Item not found" hint={item.error ? errorMessage(item.error) : undefined} /></Screen>;
  const it = item.data;
  const schema = it.schema ?? [];
  const defFor = (k: string) => schema.find((d) => d.key === k);
  const img = it.image_url ?? (it.image_path ? `/api/items/${it.id}/image` : null);

  const doMove = () =>
    pickContainer(
      (p) => {
        const from = it.container_id;
        const to = p.id || null;
        move
          .mutateAsync({ id: it.id, containerId: to, fromId: from })
          .then(() => {
            haptic.success();
            toast(`Moved to ${p.name || 'no container'}`, { kind: 'success', action: { label: 'Undo', onPress: () => move.mutateAsync({ id: it.id, containerId: from, fromId: to }).then(() => toast('Move undone')) } });
          })
          .catch((e) => toast(errorMessage(e), { kind: 'error' }));
      },
      { title: 'Move to', allowNone: true },
    );

  const doDelete = () =>
    Alert.alert('Delete item?', `${it.name} will be removed. The label code is never reused.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          endpoints
            .deleteItem(it.id)
            .then(() => {
              invalidateItem(qc, it.id, [it.container_id]);
              toast('Deleted');
              router.back();
            })
            .catch((e) => toast(errorMessage(e), { kind: 'error' })),
      },
    ]);

  return (
    <Screen padded={false}>
      <Stack.Screen options={{ title: it.primary_value ?? it.name, headerRight: () => <IconButton name="create-outline" onPress={() => router.push({ pathname: '/item/[id]/edit', params: { id: it.id } })} /> }} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: 60 }}>
        <Row align="flex-start" gap={space.md}>
          <View style={{ width: 120, height: 120, borderRadius: radius.lg, backgroundColor: t.elevated, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
            {img ? <Image source={{ uri: absUrl(img) ?? undefined, headers: imageHeaders() }} style={{ width: 120, height: 120 }} contentFit="cover" cachePolicy="memory-disk" /> : <Ionicons name="image-outline" size={36} color={t.muted} />}
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Txt size={20} weight="700">{it.name}</Txt>
            {it.category_path ? <Txt muted size={13}>{it.category_path}</Txt> : null}
            <Row style={{ flexWrap: 'wrap' }} gap={6}>
              <Badge text={displayCode('item', it.short_code)} />
              {it.package ? <Badge text={it.package} /> : null}
              {it.status !== 'active' ? <Badge text={it.status} tone="danger" /> : null}
              {it.label_printed_at ? <Badge text="label printed" tone="success" /> : itemLabels ? <Badge text="no label" tone="accent" /> : null}
            </Row>
            {it.manufacturer || it.mpn ? <Txt size={13} numberOfLines={2}>{[it.manufacturer, it.mpn].filter(Boolean).join(' · ')}</Txt> : null}
          </View>
        </Row>

        <Section title="Quantity">
          <Card>
            <Row style={{ justifyContent: 'space-between' }}>
              <Txt size={30} weight="800" color={t.accent}>{fmtQty(it.quantity, it.quantity_unit)}</Txt>
              <Row>
                <Button title="−1" small onPress={() => qty.mutate({ delta: -1 })} disabled={it.quantity <= 0} />
                <Button title="−10" small onPress={() => qty.mutate({ delta: -10 })} disabled={it.quantity <= 0} />
                <Button title="+1" small onPress={() => qty.mutate({ delta: 1 })} />
                <Button title="Set" small icon="pencil" onPress={() => setSetQty(String(it.quantity))} />
              </Row>
            </Row>
            {setQty !== null ? (
              <Row style={{ marginTop: space.sm }}>
                <Input value={setQty} onChangeText={setSetQty} keyboardType="decimal-pad" autoFocus selectTextOnFocus style={{ flex: 1 }} onSubmitEditing={() => { const n = parseFloat(setQty); if (!isNaN(n)) qty.mutate({ set: n }); setSetQty(null); }} />
                <Button title="OK" variant="primary" small onPress={() => { const n = parseFloat(setQty); if (!isNaN(n)) qty.mutate({ set: n }); setSetQty(null); }} />
                <Button title="Cancel" small onPress={() => setSetQty(null)} />
              </Row>
            ) : null}
            {it.min_quantity != null ? <Txt muted size={12} style={{ marginTop: 4 }}>min {it.min_quantity}{it.pack_quantity ? ` · pack ${it.pack_quantity}` : ''}</Txt> : null}
          </Card>
        </Section>

        <ItemPhotos item={it} />

        <Section title="Where is it">
          <Card>
            <WhereIsIt crumbs={it.container_crumbs} item={{ name: it.name, short_code: it.short_code }} />
          </Card>
        </Section>

        <Section title="Parameters">
          <Card>
            {Object.keys(it.params).length === 0 ? <Txt muted>No parameters</Txt> : null}
            {[...schema.filter((d) => it.params[d.key] !== undefined && it.params[d.key] !== null && it.params[d.key] !== ''), ...Object.keys(it.params).filter((k) => !schema.some((d) => d.key === k)).map((k) => ({ key: k, label: k.replace(/_/g, ' '), type: 'text' as const }))].map((d) => (
              <KV key={d.key} k={d.label} v={fmtParam(d.key, it.params[d.key], defFor(d.key))} />
            ))}
          </Card>
        </Section>

        {it.suppliers?.length ? (
          <Section title="Suppliers">
            <Card>
              {it.suppliers.map((s) => (
                <Row key={s.id} style={{ justifyContent: 'space-between', paddingVertical: 6 }}>
                  <View style={{ flex: 1 }}>
                    <Txt weight="600" size={14}>{s.supplier} {s.supplier_part_number ?? ''}</Txt>
                    <Txt muted size={12}>{[fmtPrice(s.unit_price, s.currency, s.price_qty), s.stock_hint ? `stock ${s.stock_hint}` : null, relTime(s.last_seen_at)].filter(Boolean).join(' · ')}</Txt>
                  </View>
                  {s.url ? <IconButton name="open-outline" size={18} onPress={() => Linking.openURL(s.url!)} /> : null}
                </Row>
              ))}
            </Card>
          </Section>
        ) : null}

        {it.description || it.notes || it.datasheet_url ? (
          <Section title="Notes">
            <Card style={{ gap: 4 }}>
              {it.description ? <Txt size={14}>{it.description}</Txt> : null}
              {it.notes ? <Txt size={14} muted>{it.notes}</Txt> : null}
              {it.datasheet_url ? <Chip small icon="document-attach-outline" label="Datasheet" onPress={() => Linking.openURL(it.datasheet_url!)} style={{ alignSelf: 'flex-start' }} /> : null}
            </Card>
          </Section>
        ) : null}

        {itemLabels ? (
          <Section title="Label">
            <Card style={{ alignItems: 'center', gap: space.sm }}>
              <LabelPreview kind="item" id={it.id} sizeId={defaultSize} width={200} />
              <Txt muted size={12}>Added {relTime(it.created_at)} · {it.source}</Txt>
            </Card>
          </Section>
        ) : (
          <Txt muted size={12} style={{ marginTop: space.md }}>Added {relTime(it.created_at)} · {it.source}</Txt>
        )}

        <Row style={{ marginTop: space.lg, flexWrap: 'wrap' }}>
          {itemLabels ? <Button title="Print label" icon="print-outline" variant="primary" onPress={() => setPrint(true)} style={{ flex: 1 }} /> : null}
          <Button title="Move" icon="swap-horizontal" variant={itemLabels ? undefined : 'primary'} onPress={doMove} style={{ flex: 1 }} />
        </Row>
        <Row style={{ marginTop: space.sm }}>
          <Button title="Edit" icon="create-outline" onPress={() => router.push({ pathname: '/item/[id]/edit', params: { id: it.id } })} style={{ flex: 1 }} />
          <Button title="Delete" icon="trash-outline" variant="danger" onPress={doDelete} style={{ flex: 1 }} />
        </Row>
      </ScrollView>
      {itemLabels ? <PrintSheet visible={print} onClose={() => setPrint(false)} target={{ kind: 'item', id: it.id }} defaultSizeId={defaultSize} /> : null}
    </Screen>
  );
}
