/**
 * Streaming supplier lookup results. Cards arrive via SSE and merge in place; a single strong
 * part-number hit auto-selects.
 */
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import type { LookupCard, LookupResponse, ParsedBarcode } from '@inventory/shared';
import { thumbUrl } from '@/api/client';
import { imageHeaders } from '@/api/endpoints';
import { mergeCard, startLookup, strongSingleMatch } from '@/api/lookup-stream';
import { fmtPrice } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { radius, space, useTheme } from '@/lib/theme';
import { BottomSheet } from './BottomSheet';
import { Badge, Button, Row, Txt } from './ui';

export interface LookupRequest {
  query: string;
  hint?: string;
  barcode?: ParsedBarcode | null;
  quantity?: number | null;
}

export function LookupSheet({ request, onClose, onPick, onManual }: { request: LookupRequest | null; onClose: () => void; onPick: (card: LookupCard, req: LookupRequest) => void; onManual: (req: LookupRequest) => void }) {
  const t = useTheme();
  const [cards, setCards] = useState<LookupCard[]>([]);
  const [detected, setDetected] = useState<LookupResponse['detected'] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [done, setDone] = useState(false);
  const [googleUrl, setGoogleUrl] = useState<string | undefined>();
  const [supplierUrl, setSupplierUrl] = useState<string | null>(null);
  const picked = useRef(false);

  useEffect(() => {
    if (!request) return;
    setCards([]);
    setDetected(null);
    setErrors([]);
    setDone(false);
    setGoogleUrl(undefined);
    picked.current = false;
    let local: LookupCard[] = [];
    const h = startLookup(request.query, request.hint, {
      onDetected: setDetected,
      onCard: (c) => {
        local = mergeCard(local, c);
        setCards(local);
      },
      onError: (m) => setErrors((e) => [...e, m]),
      onDone: (info) => {
        setDone(true);
        setGoogleUrl(info.googleUrl);
        setSupplierUrl(info.supplierUrl ?? null);
      },
    });
    return () => h.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.query, request?.hint]);

  // auto-select exactly one strong match once the stream is complete
  useEffect(() => {
    if (!request || !done || picked.current) return;
    const kind = detected?.kind ?? request.barcode?.kind;
    const strong = strongSingleMatch(cards, kind);
    if (strong) {
      picked.current = true;
      haptic.success();
      onPick(strong, request);
    }
  }, [done, cards, detected, request, onPick]);

  if (!request) return null;
  const q = request.query;
  return (
    <BottomSheet visible={!!request} onClose={onClose} title="Lookup" height="80%" right={!done ? <ActivityIndicator /> : undefined}>
      <Row style={{ paddingHorizontal: space.lg, marginBottom: space.sm }}>
        <Txt mono weight="600">{q}</Txt>
        {detected ? <Badge text={`${detected.supplier ? detected.supplier + ' ' : ''}${detected.kind}`} /> : null}
        {request.quantity ? <Badge text={`qty ${request.quantity}`} tone="accent" /> : null}
      </Row>
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.sm, paddingBottom: space.lg }}>
        {cards.map((c, i) => (
          <CardView key={c.key} card={c} best={i === 0 && cards.length > 1} onPress={() => { picked.current = true; onPick(c, request); }} />
        ))}
        {cards.length === 0 && !done ? <Txt muted style={{ textAlign: 'center', padding: space.lg }}>Asking suppliers…</Txt> : null}
        {cards.length === 0 && done ? (
          <View style={{ alignItems: 'center', padding: space.lg, gap: space.sm }}>
            <Ionicons name="search-outline" size={32} color={t.muted} />
            <Txt weight="600">No supplier results</Txt>
            {errors.map((e, i) => (
              <Txt key={i} muted size={12}>{e}</Txt>
            ))}
          </View>
        ) : null}
        {errors.length && cards.length ? <Txt muted size={12}>{errors.join(' · ')}</Txt> : null}
        <Row style={{ justifyContent: 'center', flexWrap: 'wrap', marginTop: space.sm }}>
          <Button title="Add manually" icon="create-outline" small onPress={() => onManual(request)} />
          {supplierUrl ? <Button title={/rs-online/.test(supplierUrl) ? 'Open on RS' : 'Open on supplier'} icon="open-outline" small onPress={() => Linking.openURL(supplierUrl)} /> : null}
          {googleUrl ? <Button title="Google" icon="globe-outline" small onPress={() => Linking.openURL(googleUrl)} /> : null}
        </Row>
      </ScrollView>
    </BottomSheet>
  );
}

function CardView({ card, best, onPress }: { card: LookupCard; best: boolean; onPress: () => void }) {
  const t = useTheme();
  const parts = [...card.parts].sort((a, b) => b.score - a.score);
  const p0 = parts[0];
  const params = Object.entries(card.classified?.params ?? p0?.parameters ?? {}).slice(0, 4);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => ({ backgroundColor: t.card, borderRadius: radius.lg, borderWidth: best ? 2 : 1, borderColor: best ? t.accent : t.border, padding: space.md, flexDirection: 'row', gap: space.md, opacity: pressed ? 0.7 : 1 })}>
      <View style={{ width: 64, height: 64, borderRadius: radius.sm, backgroundColor: '#fff', overflow: 'hidden' }}>
        {card.imageUrl ? <Image source={{ uri: thumbUrl(card.imageUrl) ?? undefined, headers: imageHeaders() }} style={{ width: 64, height: 64 }} contentFit="contain" /> : null}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt weight="700" numberOfLines={1} style={{ flex: 1 }}>{card.mpn ?? p0?.supplierPartNumber ?? card.description}</Txt>
          {best ? <Badge text="best" tone="accent" /> : null}
        </Row>
        <Txt muted size={13} numberOfLines={2}>{[card.manufacturer, card.description].filter(Boolean).join(' · ')}</Txt>
        <Row style={{ flexWrap: 'wrap' }} gap={4}>
          {parts.slice(0, 3).map((p) => (
            <Badge key={p.supplier + p.supplierPartNumber} text={`${p.supplier} ${p.supplierPartNumber}`} />
          ))}
        </Row>
        {params.length ? <Txt size={12} muted numberOfLines={1}>{params.map(([k, v]) => `${k}: ${String(v)}`).join('  ')}</Txt> : null}
        <Row style={{ justifyContent: 'space-between' }}>
          {card.classified?.categoryPath ? <Txt size={12} muted numberOfLines={1} style={{ flex: 1 }}>{card.classified.categoryPath}</Txt> : <View />}
          {p0?.unitPrice != null ? <Txt size={13} weight="600" style={{ flexShrink: 0 }}>{fmtPrice(p0.unitPrice, p0.currency, p0.priceBreaks?.[0]?.qty)}</Txt> : null}
        </Row>
      </View>
    </Pressable>
  );
}
