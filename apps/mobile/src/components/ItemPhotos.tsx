/**
 * Photos of one item: a strip of thumbnails with an add tile (camera or library, several at once), a
 * full-size viewer with "Make main" / "Delete", and after every upload an AI name suggestion built from
 * all stored photos that the user can apply or dismiss. Photos are optional: an item without any shows
 * only the heading "Photos" with "Add" at its right.
 */
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Item, NameSuggestion, Photo } from '@inventory/shared';
import { absUrl, errorMessage, thumbUrl } from '@/api/client';
import { endpoints, imageFormData, imageHeaders } from '@/api/endpoints';
import { invalidateItem } from '@/api/queries';
import { Button, Card, LinkButton, Row, Section, Txt } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { choosePhotos } from '@/lib/pick-photo';
import { radius, space, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { useSettings } from '@/store/settings';

const TILE = 84;

export function ItemPhotos({ item }: { item: Item }) {
  const t = useTheme();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const provider = useSettings((s) => s.aiProvider);
  const key = ['item', item.id, 'photos'];
  const photos = useQuery({ queryKey: key, queryFn: () => endpoints.itemPhotos(item.id), staleTime: 10_000 });
  const [uploading, setUploading] = useState(0);
  const [viewing, setViewing] = useState<Photo | null>(null);
  const [thinking, setThinking] = useState(false);
  const [suggestion, setSuggestion] = useState<NameSuggestion | null>(null);
  const list = photos.data ?? [];

  const refresh = (next?: Photo[]) => { if (next) qc.setQueryData(key, next); else void qc.invalidateQueries({ queryKey: key }); invalidateItem(qc, item.id, [item.container_id]); };

  const suggest = async () => {
    setThinking(true); setSuggestion(null);
    try {
      const r = await endpoints.suggestName(item.id, provider);
      setSuggestion(r);
      if (!r.suggested_name) toast('The photos support the current name', { kind: 'info' });
    } catch (e) { toast(`No name suggestion: ${errorMessage(e)}`, { kind: 'error' }); } finally { setThinking(false); }
  };

  const upload = async (uris: string[]) => {
    setUploading(uris.length);
    let ok = 0;
    for (const uri of uris) {
      try { refresh(await endpoints.addItemPhoto(item.id, imageFormData(uri))); ok++; }
      catch (e) { toast(`Upload failed: ${errorMessage(e)}`, { kind: 'error' }); }
      setUploading((n) => Math.max(0, n - 1));
    }
    setUploading(0);
    if (ok) { haptic.success(); toast(`${ok} photo${ok === 1 ? '' : 's'} added`, { kind: 'success' }); void suggest(); }
  };

  const applyName = async () => {
    if (!suggestion?.suggested_name) return;
    try {
      await endpoints.updateItem(item.id, { name: suggestion.suggested_name, name_auto: false });
      invalidateItem(qc, item.id, [item.container_id]);
      haptic.success();
      toast('Name updated', { kind: 'success', action: { label: 'Undo', onPress: () => { void endpoints.updateItem(item.id, { name: suggestion.current_name, name_auto: false }).then(() => invalidateItem(qc, item.id, [item.container_id])); } } });
      setSuggestion(null);
    } catch (e) { toast(errorMessage(e), { kind: 'error' }); }
  };

  const remove = async (ph: Photo) => {
    setViewing(null);
    try { await endpoints.deletePhoto(ph.id); refresh(); toast('Photo deleted'); } catch (e) { toast(errorMessage(e), { kind: 'error' }); }
  };
  const makeMain = async (ph: Photo) => {
    setViewing(null);
    try { refresh(await endpoints.setMainPhoto(item.id, ph.id)); toast('Main photo set', { kind: 'success' }); } catch (e) { toast(errorMessage(e), { kind: 'error' }); }
  };

  const add = () => choosePhotos('Add photos of this item', (uris) => void upload(uris), { multiple: true });
  // nothing to show yet: just the heading, with "Add" at its right
  const bare = list.length === 0 && !uploading && !thinking && !suggestion?.suggested_name;

  return (
    <Section title={list.length ? `Photos · ${list.length}` : 'Photos'} right={bare ? <LinkButton title="Add" onPress={add} /> : undefined}>
      {bare ? null : (
      <Card style={{ gap: space.sm }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
          <Pressable
            onPress={add}
            style={({ pressed }) => ({ width: TILE, height: TILE, borderRadius: radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: t.accent, alignItems: 'center', justifyContent: 'center', gap: 2, opacity: pressed ? 0.6 : 1 })}
          >
            {uploading ? <ActivityIndicator color={t.accent} /> : <Ionicons name="camera-outline" size={26} color={t.accent} />}
            <Txt size={11} color={t.accent}>{uploading ? `${uploading} uploading` : 'Add'}</Txt>
          </Pressable>
          {list.map((ph) => (
            <Pressable key={ph.id} onPress={() => setViewing(ph)} style={{ width: TILE, height: TILE, borderRadius: radius.md, overflow: 'hidden', backgroundColor: t.elevated, borderWidth: ph.is_main ? 2 : 0, borderColor: t.accent }}>
              <Image source={{ uri: thumbUrl(ph.url, 240) ?? undefined, headers: imageHeaders() }} style={{ width: '100%', height: '100%' }} contentFit="cover" cachePolicy="memory-disk" />
            </Pressable>
          ))}
        </ScrollView>
        {thinking ? (
          <Row><ActivityIndicator color={t.accent} /><Txt muted size={13}>Looking at {list.length === 1 ? 'the photo' : `all ${list.length} photos`} for a better name…</Txt></Row>
        ) : suggestion?.suggested_name ? (
          <View style={{ gap: 6, padding: space.sm, borderRadius: radius.md, backgroundColor: t.elevated }}>
            <Txt muted size={12}>Suggested name from {suggestion.photos_used} photo{suggestion.photos_used === 1 ? '' : 's'}</Txt>
            <Txt weight="700" size={16}>{suggestion.suggested_name}</Txt>
            <Txt muted size={12}>Now: {suggestion.current_name}</Txt>
            {suggestion.reason ? <Txt size={12}>{suggestion.reason}</Txt> : null}
            <Row>
              <Button title="Use this name" icon="checkmark" variant="primary" small onPress={() => void applyName()} style={{ flex: 1 }} />
              <Button title="Keep current" small onPress={() => setSuggestion(null)} style={{ flex: 1 }} />
            </Row>
          </View>
        ) : list.length ? (
          <Button title="Suggest a name from the photos" icon="sparkles-outline" small onPress={() => void suggest()} />
        ) : null}
      </Card>
      )}

      <Modal visible={!!viewing} transparent animationType="fade" onRequestClose={() => setViewing(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', paddingTop: insets.top, paddingBottom: insets.bottom + space.md }}>
          <Pressable style={{ flex: 1 }} onPress={() => setViewing(null)}>
            {viewing ? <Image source={{ uri: absUrl(viewing.url) ?? undefined, headers: imageHeaders() }} style={{ flex: 1 }} contentFit="contain" /> : null}
          </Pressable>
          {viewing ? (
            <Row style={{ paddingHorizontal: space.lg, paddingTop: space.md }}>
              {viewing.is_main ? null : <Button title="Make main" icon="star-outline" onPress={() => void makeMain(viewing)} style={{ flex: 1 }} />}
              <Button title="Delete" icon="trash-outline" variant="danger" onPress={() => void remove(viewing)} style={{ flex: 1 }} />
              <Button title="Close" onPress={() => setViewing(null)} style={{ flex: 1 }} />
            </Row>
          ) : null}
        </View>
      </Modal>
    </Section>
  );
}
