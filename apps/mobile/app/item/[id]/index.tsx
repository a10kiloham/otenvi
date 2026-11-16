import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { displayCode } from '@inventory/shared';
import { absUrl, errorMessage } from '@/api/client';
import { imageHeaders } from '@/api/endpoints';
import { useContainerKinds, useItem, useItemLabelsEnabled, useMoveItemMutation, useQuantityMutation } from '@/api/queries';
import { ItemPhotos } from '@/components/ItemPhotos';
import { LabelPreview } from '@/components/LabelPreview';
import { PrintSheet } from '@/components/PrintSheet';
import { UpHeader } from '@/components/UpHeader';
import { WhereIsIt } from '@/components/WhereIsIt';
import { Badge, Button, Card, Cell, Chip, Empty, Group, IconButton, IconTile, Input, KV, Loading, Row, Screen, Section, Txt } from '@/components/ui';
import { useDelete } from '@/hooks/useDelete';
import { useContainerPicker } from '@/hooks/usePlacePicker';
import { useDefaultItemSize } from '@/hooks/usePrint';
import { fmtParam, fmtPrice, fmtQty, relTime } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { radius, space, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { UP_BACK, upTo } from '@/lib/up';

export default function ItemScreen() {
  const t = useTheme();
  const router = useRouter();
  const del = useDelete();
  const { id } = useLocalSearchParams<{ id: string }>();
  const item = useItem(id);
  const qty = useQuantityMutation(item.data);
  const move = useMoveItemMutation();
  const pickContainer = useContainerPicker();
  const defaultSize = useDefaultItemSize();
  const itemLabels = useItemLabelsEnabled(); // labels go on containers unless the server setting says otherwise
  const [print, setPrint] = useState(false);
  const [setQty, setSetQty] = useState<string | null>(null);
  const kinds = useContainerKinds();

  if (item.isLoading && !item.data) return <Screen><UpHeader up={UP_BACK} /><Loading /></Screen>;
  if (!item.data) return <Screen><UpHeader up={UP_BACK} /><Empty icon="alert-circle-outline" title="Item not found" hint={item.error ? errorMessage(item.error) : undefined} /></Screen>;
  const it = item.data;
  // the back arrow leads to the container this item is in; an item in no container just goes back
  const box = it.container_id ? it.container_crumbs?.[it.container_crumbs.length - 1] : undefined;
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

  const edit = () => router.push({ pathname: '/item/[id]/edit', params: { id: it.id } });
  const doDelete = () => del.deleteItem(it, () => router.back());

  return (
    <Screen padded={false}>
      <UpHeader title="Item" up={box && box.id === it.container_id ? upTo(box, kinds.data) : UP_BACK} right={() => <IconButton name="create-outline" onPress={edit} />} />
      <ScrollView contentContainerStyle={{ padding: space.lg, paddingBottom: 48 }}>
        <Row align="flex-start" gap={space.md}>
          {img ? (
            <View style={{ width: 96, height: 96, borderRadius: radius.lg, backgroundColor: t.elevated, overflow: 'hidden' }}>
              <Image source={{ uri: absUrl(img) ?? undefined, headers: imageHeaders() }} style={{ width: 96, height: 96 }} contentFit="cover" cachePolicy="memory-disk" />
            </View>
          ) : null}
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Txt size={24} weight="800" numberOfLines={4}>{it.name}</Txt>
            {it.category_path ? <Txt muted size={13} numberOfLines={2}>{it.category_path}</Txt> : null}
            {it.manufacturer || it.mpn ? <Txt muted size={13} numberOfLines={2}>{[it.manufacturer, it.mpn].filter(Boolean).join(' · ')}</Txt> : null}
            <Row style={{ flexWrap: 'wrap', marginTop: 2 }} gap={6}>
              <Badge text={displayCode('item', it.short_code)} />
              {it.package ? <Badge text={it.package} /> : null}
              {it.status !== 'active' ? <Badge text={it.status} tone="danger" /> : null}
            </Row>
          </View>
        </Row>

        <Section title="Quantity">
          <Card>
            <Row style={{ justifyContent: 'space-between' }} gap={space.md}>
              <Txt size={30} weight="800" numberOfLines={1} style={{ flex: 1 }}>{fmtQty(it.quantity, it.quantity_unit)}</Txt>
              <Row gap={6} style={{ flexShrink: 0 }}>
                <Button title="−1" small onPress={() => qty.mutate({ delta: -1 })} disabled={it.quantity <= 0} style={{ minWidth: 44 }} />
                <Button title="+1" small onPress={() => qty.mutate({ delta: 1 })} style={{ minWidth: 44 }} />
                <Button title="−10" small onPress={() => qty.mutate({ delta: -10 })} disabled={it.quantity <= 0} style={{ minWidth: 44 }} />
                <Button title="Set" small onPress={() => setSetQty(String(it.quantity))} style={{ minWidth: 44 }} />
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
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Txt weight="600" size={14} numberOfLines={1}>{s.supplier} {s.supplier_part_number ?? ''}</Txt>
                    <Txt muted size={12} numberOfLines={1}>{[fmtPrice(s.unit_price, s.currency, s.price_qty), s.stock_hint ? `stock ${s.stock_hint}` : null, relTime(s.last_seen_at)].filter(Boolean).join(' · ')}</Txt>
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

        <Section title="This item">
          <Group>
            <Cell title="Move somewhere else" left={<IconTile name="swap-horizontal" tone="muted" />} onPress={doMove} />
            <Cell title="Edit details" left={<IconTile name="create-outline" tone="muted" />} onPress={edit} />
            {itemLabels ? <Cell title="Print label" left={<IconTile name="print-outline" tone="muted" />} onPress={() => setPrint(true)} /> : null}
            <Cell title="Delete" destructive left={<IconTile name="trash-outline" tone="danger" />} onPress={doDelete} />
          </Group>
        </Section>
      </ScrollView>
      {itemLabels ? <PrintSheet visible={print} onClose={() => setPrint(false)} target={{ kind: 'item', id: it.id }} defaultSizeId={defaultSize} /> : null}
    </Screen>
  );
}
