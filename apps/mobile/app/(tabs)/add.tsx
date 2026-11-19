/**
 * Quick Add: full-screen camera. Barcode → lookup sheet (or sets the current place when it is one
 * of our container labels); shutter → AI identify; keyboard → typed lookup; plus manual / guided /
 * repeat-last entry points.
 */
import { Ionicons } from '@expo/vector-icons';
import type { CameraView } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { useIsFocused, useRouter } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { IdentifyCandidate, LookupCard } from '@inventory/shared';
import { errorMessage } from '@/api/client';
import { endpoints } from '@/api/endpoints';
import { IdentifySheet } from '@/components/IdentifySheet';
import { KeyboardAvoid } from '@/components/KeyboardAvoid';
import { LookupSheet, type LookupRequest } from '@/components/LookupSheet';
import { Scanner } from '@/components/Scanner';
import { Button, Chip, IconButton, Input, Row, Txt } from '@/components/ui';
import { usePlacePickerActions } from '@/hooks/usePlaceActions';
import { classifyScan } from '@/hooks/useScanRouter';
import { looksNumeric } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { placeFromResolved } from '@/lib/place-ref';
import { radius, space, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { draftFromCandidate, draftFromCard, emptyDraft, setDraft } from '@/store/draft';
import { setPlace, usePlace } from '@/store/place';
import { useSettings } from '@/store/settings';

export default function AddScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const place = usePlace((s) => s.place);
  const lastItemId = usePlace((s) => s.lastItemId);
  const torchDefault = useSettings((s) => s.torchDefault);
  const [torch, setTorch] = useState(torchDefault);
  const [lookup, setLookup] = useState<LookupRequest | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const cam = useRef<CameraView>(null);
  const pendingImage = useRef<{ uri: string | null; token: string | null }>({ uri: null, token: null });
  const { pickPlace } = usePlacePickerActions();

  const cameraActive = focused && !lookup && !photo;

  const startLookup = useCallback((req: LookupRequest) => {
    setTyping(false);
    setLookup(req);
  }, []);

  const onScan = useCallback(
    async (data: string) => {
      if (busy) return;
      setBusy(true);
      haptic.scan();
      try {
        const o = await classifyScan(data);
        if (o.kind === 'container') {
          const p = await placeFromResolved(o.resolved);
          setPlace(p);
          haptic.success();
          toast(`Adding to: ${p.name}`, { kind: 'success' });
        } else if (o.kind === 'item') {
          toast(`${o.resolved.name} is an item`, { action: { label: 'Open', onPress: () => router.push({ pathname: '/item/[id]', params: { id: o.resolved.id } }) } });
        } else {
          startLookup({ query: o.barcode.query || o.barcode.raw, barcode: o.barcode, quantity: o.barcode.quantity ?? null, hint: o.kind === 'text' ? 'text' : o.barcode.supplier });
        }
      } catch (e) {
        haptic.error();
        toast(errorMessage(e), { kind: 'error' });
      } finally {
        setBusy(false);
      }
    },
    [busy, router, startLookup],
  );

  const shutter = async () => {
    try {
      haptic.light();
      const pic = await cam.current?.takePictureAsync({ quality: 0.6, skipProcessing: false });
      if (pic?.uri) setPhoto(pic.uri);
    } catch (e) {
      toast(errorMessage(e), { kind: 'error' });
    }
  };

  const pickFromLibrary = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
    if (!r.canceled && r.assets[0]?.uri) setPhoto(r.assets[0].uri);
  };

  const submitText = async () => {
    const q = text.trim();
    if (!q) return;
    setText('');
    await onScan(q);
  };

  const onPickCard = useCallback(
    (card: LookupCard, req: LookupRequest) => {
      const d = draftFromCard(card, { containerId: place?.id ?? null, barcode: req.barcode, quantity: req.quantity });
      d.imageUri = pendingImage.current.uri;
      d.imageToken = pendingImage.current.token;
      pendingImage.current = { uri: null, token: null };
      setDraft(d);
      setLookup(null);
      router.push('/review');
    },
    [place?.id, router],
  );

  const onManual = useCallback(
    (req: LookupRequest) => {
      const d = emptyDraft();
      d.containerId = place?.id ?? null;
      d.mpn = req.barcode?.mpn ?? (req.barcode?.kind === 'text' ? null : req.query);
      d.description = req.barcode?.kind === 'text' ? req.query : null;
      d.manufacturer = req.barcode?.manufacturer ?? null;
      d.quantity = req.quantity ?? 1;
      d.barcode = req.barcode ?? null;
      d.imageUri = pendingImage.current.uri;
      d.imageToken = pendingImage.current.token;
      pendingImage.current = { uri: null, token: null };
      if (req.barcode?.supplierPN && req.barcode.supplier) d.suppliers = [{ supplier: req.barcode.supplier, supplier_part_number: req.barcode.supplierPN, url: null, unit_price: null, currency: null, price_qty: null, stock_hint: null }];
      d.source = req.barcode ? 'scan' : 'manual';
      setDraft(d);
      setLookup(null);
      router.push('/review');
    },
    [place?.id, router],
  );

  const onIdentifyLookup = (terms: string, _c: IdentifyCandidate, token: string) => {
    pendingImage.current = { uri: photo, token: token || null };
    setPhoto(null);
    startLookup({ query: terms, hint: 'photo' });
  };
  const onIdentifyAdd = (c: IdentifyCandidate, token: string) => {
    const d = draftFromCandidate(c, { containerId: place?.id ?? null, imageUri: photo, imageToken: token || null });
    setPhoto(null);
    setDraft(d);
    router.push('/review');
  };

  const repeatLast = async () => {
    if (!lastItemId) {
      toast('Nothing added yet');
      return;
    }
    try {
      setBusy(true);
      const it = await endpoints.duplicateItem(lastItemId, { clear_primary: true });
      const d = emptyDraft();
      d.itemId = it.id;
      d.name = it.name;
      d.nameAuto = !!it.name_auto;
      d.categoryId = it.category_id;
      d.categoryPath = it.category_path ?? null;
      d.params = { ...it.params };
      d.package = it.package;
      d.manufacturer = it.manufacturer;
      d.mpn = null;
      d.quantity = it.quantity;
      d.containerId = place?.id ?? it.container_id;
      d.focusPrimary = true;
      d.source = 'manual';
      setDraft(d);
      router.push('/review');
    } catch (e) {
      toast(errorMessage(e), { kind: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const openGuided = () => {
    const d = emptyDraft();
    d.containerId = place?.id ?? null;
    setDraft(d);
    router.push('/guided');
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <Scanner ref={cam} active={cameraActive} torch={torch} onScan={onScan}>
        {/* top bar: current place */}
        <View style={{ position: 'absolute', top: insets.top + 8, left: 0, right: 0, paddingHorizontal: space.lg, gap: space.sm }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Pressable onPress={pickPlace} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: place ? t.accent : 'rgba(0,0,0,0.55)', borderRadius: radius.pill, paddingVertical: 8, paddingHorizontal: 14, opacity: pressed ? 0.8 : 1, flexShrink: 1 })}>
              <Ionicons name="location" size={16} color={place ? t.accentText : '#fff'} />
              <View style={{ flexShrink: 1 }}>
                <Txt size={11} color={place ? t.accentText : '#ddd'}>Adding to</Txt>
                <Txt weight="700" color={place ? t.accentText : '#fff'} numberOfLines={1}>{place ? place.name : 'Choose a place'}</Txt>
              </View>
              <Ionicons name="chevron-down" size={14} color={place ? t.accentText : '#fff'} />
            </Pressable>
            <Row>
              <IconButton name={torch ? 'flashlight' : 'flashlight-outline'} color="#fff" bg="rgba(0,0,0,0.4)" onPress={() => setTorch((v) => !v)} />
              <IconButton name="keypad-outline" color="#fff" bg={typing ? t.accent : 'rgba(0,0,0,0.4)'} onPress={() => setTyping((v) => !v)} />
            </Row>
          </Row>
          {place?.crumbs?.length ? <Txt size={11} color="#ddd" numberOfLines={1} style={{ paddingLeft: 6 }}>{place.crumbs.map((c) => c.name).join(' › ')}</Txt> : null}
        </View>

        {/* reticle */}
        <View pointerEvents="none" style={{ position: 'absolute', top: '30%', left: '12%', right: '12%', aspectRatio: 1, borderWidth: 2, borderColor: 'rgba(255,255,255,0.7)', borderRadius: 18 }} />

        {/* bottom controls */}
        <KeyboardAvoid fill={false} style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
          {/* a tab page ends above the tab bar, which already clears the home indicator: no bottom inset here */}
          <View style={{ paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.md }}>
            {typing ? (
              <Row>
                <Input
                  value={text}
                  onChangeText={setText}
                  placeholder="Part number, keywords or label code"
                  autoFocus
                  autoCapitalize="characters"
                  autoCorrect={false}
                  keyboardType={looksNumeric(text) ? 'numbers-and-punctuation' : 'default'}
                  returnKeyType="search"
                  onSubmitEditing={submitText}
                  style={{ flex: 1, backgroundColor: 'rgba(20,20,20,0.9)', color: '#fff', borderColor: 'rgba(255,255,255,0.2)' }}
                />
                <Button title="Go" variant="primary" onPress={submitText} />
              </Row>
            ) : null}
            <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
              <View style={{ gap: 8, alignItems: 'flex-start' }}>
                <Chip icon="create-outline" label="Manual" onPress={() => { const d = emptyDraft(); d.containerId = place?.id ?? null; setDraft(d); router.push('/manual'); }} style={{ backgroundColor: 'rgba(0,0,0,0.55)' }} />
                <Chip icon="grid-outline" label="Guided" onPress={openGuided} style={{ backgroundColor: 'rgba(0,0,0,0.55)' }} />
              </View>
              <Pressable onPress={shutter} disabled={busy} style={({ pressed }) => ({ width: 74, height: 74, borderRadius: 37, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
                <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: '#fff' }} />
              </Pressable>
              <View style={{ gap: 8, alignItems: 'flex-end' }}>
                <Chip icon="copy-outline" label="Repeat last" onPress={repeatLast} style={{ backgroundColor: 'rgba(0,0,0,0.55)', opacity: lastItemId ? 1 : 0.5 }} />
                <Chip icon="images-outline" label="Photo" onPress={pickFromLibrary} style={{ backgroundColor: 'rgba(0,0,0,0.55)' }} />
              </View>
            </Row>
            <Txt size={11} color="#ccc" style={{ textAlign: 'center' }}>Scan a bag barcode, our label (sets the place), or tap the shutter to identify by photo</Txt>
          </View>
        </KeyboardAvoid>
      </Scanner>
      <LookupSheet request={lookup} onClose={() => setLookup(null)} onPick={onPickCard} onManual={onManual} />
      <IdentifySheet imageUri={photo} onClose={() => setPhoto(null)} onLookup={onIdentifyLookup} onAdd={onIdentifyAdd} />
    </View>
  );
}
