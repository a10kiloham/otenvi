import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, View } from 'react-native';
import { displayCode } from '@inventory/shared';
import { absUrl, errorMessage } from '@/api/client';
import { endpoints, imageFormData, imageHeaders } from '@/api/endpoints';
import { invalidateContainers, useContainer, useContainerContents, useContainerKinds, useLabelSizes, useMoveContainerMutation } from '@/api/queries';
import { ItemRow } from '@/components/ItemRow';
import { ItemsFromPhotoSheet } from '@/components/ItemsFromPhotoSheet';
import { LabelPreview } from '@/components/LabelPreview';
import { PrintSheet } from '@/components/PrintSheet';
import { WhereIsIt } from '@/components/WhereIsIt';
import { Badge, Button, Card, Empty, IconButton, ListRow, Loading, Row, Screen, Section, Txt } from '@/components/ui';
import { useContainerPicker } from '@/hooks/usePlacePicker';
import { haptic } from '@/lib/haptics';
import { choosePhotos } from '@/lib/pick-photo';
import { placeFromContainer } from '@/lib/place-ref';
import { iconForKind, radius, space, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { emptyDraft, setDraft } from '@/store/draft';
import { setLastViewedContainer, setPlace } from '@/store/place';

export default function ContainerScreen() {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useContainer(id);
  const contents = useContainerContents(id);
  const move = useMoveContainerMutation();
  const pick = useContainerPicker();
  const kinds = useContainerKinds();
  const sizes = useLabelSizes();
  const [print, setPrint] = useState(false);
  const [scanUris, setScanUris] = useState<string[] | null>(null); // photos being turned into items
  const [photoBusy, setPhotoBusy] = useState(false);
  useFocusEffect(useCallback(() => { if (id) setLastViewedContainer(id); }, [id])); // the app reopens here

  if (c.isLoading && !c.data) return <Screen><Loading /></Screen>;
  if (!c.data) return <Screen><Empty icon="alert-circle-outline" title="Container not found" hint={c.error ? errorMessage(c.error) : undefined} /></Screen>;
  const k = c.data;
  const parents = k.crumbs.slice(0, -1);
  const hasLabel = k.has_label !== false; // places (building, room…) get no label
  // label size the server will resolve: explicit → kind default → 3x3; the preview box keeps the media aspect
  const sizeId = k.label_size_id ?? kinds.data?.find((x) => x.id === k.kind)?.default_label_size_id ?? 'ls_3x3';
  const size = sizes.data?.find((z) => z.id === sizeId);
  const aspect = size ? size.width_in / size.height_in : 1;

  const addHere = () => {
    setPlace(placeFromContainer(k));
    haptic.success();
    toast(`Adding to: ${k.name}`, { kind: 'success' });
    const d = emptyDraft();
    d.containerId = k.id;
    setDraft(d);
    router.push('/manual');
  };
  // one optional photo of the container itself (any level: building, room, box)
  const setPhoto = async (uris: string[]) => {
    setPhotoBusy(true);
    try { await endpoints.setContainerPhoto(k.id, imageFormData(uris[0])); invalidateContainers(qc, [k.id]); toast('Photo saved', { kind: 'success' }); }
    catch (e) { toast(errorMessage(e), { kind: 'error' }); } finally { setPhotoBusy(false); }
  };
  const photoMenu = () =>
    choosePhotos(k.photo ? `Photo of ${k.name}` : `Add a photo of ${k.name}`, (uris) => void setPhoto(uris), {
      extra: k.photo ? [{ text: 'Remove photo', destructive: true, onPress: () => { void endpoints.deleteContainerPhoto(k.id).then(() => { invalidateContainers(qc, [k.id]); toast('Photo removed'); }).catch((e) => toast(errorMessage(e), { kind: 'error' })); } }] : [],
    });
  const itemsFromPhoto = () => choosePhotos(`Photograph what is in ${k.name}`, (uris) => setScanUris(uris), { multiple: true });
  const doMove = () =>
    pick(
      (p) => {
        const from = k.parent_id;
        const to = p.id || null;
        if (to === k.id) return toast('Cannot move into itself', { kind: 'error' });
        move
          .mutateAsync({ id: k.id, parentId: to, fromId: from })
          .then(() => toast(`Moved to ${p.name || 'top level'}`, { kind: 'success', action: { label: 'Undo', onPress: () => move.mutateAsync({ id: k.id, parentId: from, fromId: to }).then(() => toast('Move undone')) } }))
          .catch((e) => toast(errorMessage(e), { kind: 'error' }));
      },
      { title: 'Move into', allowNone: true },
    );
  const doDelete = () =>
    Alert.alert('Delete container?', `${k.name} and its label code. Items inside must be moved first.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => endpoints.deleteContainer(k.id).then(() => { invalidateContainers(qc, [k.parent_id]); toast('Deleted'); router.back(); }).catch((e) => toast(errorMessage(e), { kind: 'error' })) },
    ]);

  return (
    <Screen padded={false}>
      <Stack.Screen options={{ title: k.name, headerRight: () => <IconButton name="create-outline" onPress={() => router.push({ pathname: '/container/[id]/edit', params: { id: k.id } })} /> }} />
      <ScrollView contentContainerStyle={{ paddingBottom: 60 }}>
        <View style={{ padding: space.lg, gap: space.sm }}>
          <Row>
            <Ionicons name={iconForKind(k.kind) as any} size={28} color={t.accent} />
            <View style={{ flex: 1 }}>
              <Txt size={20} weight="700">{k.name}</Txt>
              <Row style={{ flexWrap: 'wrap' }} gap={6}>
                <Badge text={displayCode('container', k.short_code)} />
                <Badge text={k.kind} />
                {hasLabel && k.zone_code ? <Badge text={`zone ${k.zone_code}`} tone="accent" /> : null}
                {!hasLabel ? null : k.label_printed_at ? <Badge text="label printed" tone="success" /> : <Badge text="no label" tone="accent" />}
              </Row>
            </View>
          </Row>
          {k.photo ? (
            <Pressable onPress={photoMenu} style={{ borderRadius: radius.lg, overflow: 'hidden', backgroundColor: t.elevated }}>
              <Image source={{ uri: absUrl(`${k.photo.url}?w=960`) ?? undefined, headers: imageHeaders() }} style={{ width: '100%', height: 180 }} contentFit="cover" cachePolicy="memory-disk" />
            </Pressable>
          ) : null}
          {k.content_hint ? <Txt size={14} muted>{k.content_hint}</Txt> : null}
          <Txt muted size={12}>{k.summary.item_count} items here · {k.summary.subtree_item_count} in total</Txt>
          <Txt muted size={12} weight="600" style={{ marginTop: space.sm }}>ADD TO {k.name.toUpperCase()}</Txt>
          <Button title="Add item" icon="add" variant="primary" onPress={addHere} />
          <Row>
            <Button title="Items from photo" icon="camera-outline" onPress={itemsFromPhoto} style={{ flex: 1 }} />
            <Button title="Add container" icon="file-tray-stacked-outline" onPress={() => router.push({ pathname: '/container/new', params: { parent: k.id } })} style={{ flex: 1 }} />
          </Row>
          <Txt muted size={12} weight="600" style={{ marginTop: space.sm }}>THIS {k.kind.toUpperCase()}</Txt>
          <Row>
            {hasLabel ? <Button title="Print label" icon="print-outline" onPress={() => setPrint(true)} style={{ flex: 1 }} /> : null}
            <Button title={k.photo ? 'Change photo' : 'Add photo'} icon="image-outline" onPress={photoMenu} loading={photoBusy} style={{ flex: 1 }} />
          </Row>
          <Row>
            <Button title="Edit" icon="create-outline" small onPress={() => router.push({ pathname: '/container/[id]/edit', params: { id: k.id } })} style={{ flex: 1 }} />
            <Button title="Move" icon="swap-horizontal" small onPress={doMove} style={{ flex: 1 }} />
            <Button title="Delete" icon="trash-outline" variant="danger" small onPress={doDelete} style={{ flex: 1 }} />
          </Row>
          {parents.length ? (
            <Section title="Location">
              <Card><WhereIsIt crumbs={parents} /></Card>
            </Section>
          ) : null}
        </View>

        {k.summary.children.length ? (
          <Section title={`Inside (${k.summary.children.length})`} style={{ marginTop: 0 }}>
            {k.summary.children.map((ch) => (
              <ListRow
                key={ch.id}
                title={ch.name}
                subtitle={[ch.kind, ch.content_hint, `${ch.item_count} items`].filter(Boolean).join(' · ')}
                left={<Ionicons name={iconForKind(ch.kind) as any} size={20} color={t.accent} />}
                right={<Txt mono muted size={12}>{ch.short_code}</Txt>}
                onPress={() => router.push({ pathname: '/container/[id]', params: { id: ch.id } })}
              />
            ))}
          </Section>
        ) : null}

        <Section title={`Items (${contents.data?.total ?? k.summary.item_count})`}>
          {contents.isLoading ? <Loading /> : null}
          {(contents.data?.items ?? []).map((it) => (
            <ItemRow key={it.id} item={it} showLocation={false} onPress={() => router.push({ pathname: '/item/[id]', params: { id: it.id } })} />
          ))}
          {contents.data && contents.data.items.length === 0 ? <Txt muted style={{ paddingHorizontal: space.lg }}>No items directly in here</Txt> : null}
        </Section>

        {k.summary.groups?.length ? (
          <Section title="What is inside">
            <Card>
              {k.summary.groups.slice(0, 12).map((g, i) => (
                <Row key={i} style={{ justifyContent: 'space-between', paddingVertical: 3 }}>
                  <Txt size={13} style={{ flex: 1 }} numberOfLines={1}>{g.label}</Txt>
                  <Txt size={13} muted>{g.count > 1 ? `${g.count} items` : g.qty > 1 ? `×${g.qty}` : ''}</Txt>
                </Row>
              ))}
            </Card>
          </Section>
        ) : null}

        {hasLabel ? (
        <Section title="Label">
          <Card style={{ alignItems: 'center' }}>
            <LabelPreview kind="container" id={k.id} sizeId={k.label_size_id} width={aspect >= 1 ? 280 : 200} aspect={aspect} />
            <Txt muted size={12} style={{ marginTop: 6 }}>{size ? size.name : 'default size'}{k.zone_code ? ` · box number ${k.zone_code}` : ' · set a zone code for a big box number'}</Txt>
          </Card>
        </Section>
        ) : null}
      </ScrollView>
      <PrintSheet visible={print} onClose={() => setPrint(false)} target={{ kind: 'container', id: k.id }} defaultSizeId={k.label_size_id ?? sizeId} />
      <ItemsFromPhotoSheet containerId={k.id} containerName={k.name} uris={scanUris} onClose={() => { setScanUris(null); void contents.refetch(); }} />
    </Screen>
  );
}
