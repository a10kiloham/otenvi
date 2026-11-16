/**
 * Photo → `POST /api/identify` → candidate cards. Each candidate can be looked up (supplier search
 * with its search terms) or added directly as a prefilled manual item.
 */
import type { AiProviderId } from '@inventory/shared';
import { Image } from 'expo-image';
import React, { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import type { IdentifyCandidate, IdentifyResponse } from '@inventory/shared';
import { errorMessage, isNotFound } from '@/api/client';
import { endpoints, imageFormData } from '@/api/endpoints';
import { radius, space, useTheme } from '@/lib/theme';
import { useSettings } from '@/store/settings';
import { availableProviders } from '@/store/sync';
import { BottomSheet } from './BottomSheet';
import { Badge, Button, Card, Chip, Loading, Row, Txt } from './ui';

export function IdentifySheet({ imageUri, onClose, onLookup, onAdd }: { imageUri: string | null; onClose: () => void; onLookup: (terms: string, c: IdentifyCandidate, token: string) => void; onAdd: (c: IdentifyCandidate, token: string) => void }) {
  const t = useTheme();
  const defaultProvider = useSettings((s) => s.aiProvider);
  const sync = useSettings((s) => s.serverSync);
  const offered = availableProviders(sync);
  const initial = defaultProvider && offered.includes(defaultProvider) ? defaultProvider : sync?.aiDefaultProvider && offered.includes(sync.aiDefaultProvider) ? sync.aiDefaultProvider : offered.length === 1 ? offered[0] : null;
  const [provider, setProvider] = useState<AiProviderId | null>(initial);
  const [res, setRes] = useState<IdentifyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!imageUri) return;
    let cancelled = false;
    setRes(null);
    setError(null);
    setBusy(true);
    const fd = imageFormData(imageUri, 'image');
    if (provider) fd.append('provider', provider);
    endpoints
      .identify(fd)
      .then((r) => !cancelled && setRes(r))
      .catch((e) => !cancelled && setError(isNotFound(e) ? 'Photo identification is not available on this server yet' : errorMessage(e)))
      .finally(() => !cancelled && setBusy(false));
    return () => {
      cancelled = true;
    };
  }, [imageUri, provider]);

  if (!imageUri) return null;
  return (
    <BottomSheet visible={!!imageUri} onClose={onClose} title="Identify" height="85%">
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.sm, paddingBottom: space.lg }}>
        <Row>
          <Image source={{ uri: imageUri }} style={{ width: 96, height: 96, borderRadius: radius.md }} contentFit="cover" />
          <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
            <Row style={{ flexWrap: 'wrap' }} gap={6}>
              {offered.includes('anthropic') ? <Chip small label="Claude" selected={(provider ?? offered[0]) === 'anthropic'} onPress={() => setProvider('anthropic')} /> : null}
              {offered.includes('google') ? <Chip small label="Gemini" selected={(provider ?? offered[0]) === 'google'} onPress={() => setProvider('google')} /> : null}
              {offered.includes('openrouter') ? <Chip small label="OpenRouter" selected={(provider ?? offered[0]) === 'openrouter'} onPress={() => setProvider('openrouter')} /> : null}
            </Row>
            {res ? <Txt muted size={12} numberOfLines={1}>{res.model} · ${res.usage.cost_usd.toFixed(4)}</Txt> : null}
            <Button title="Add without AI" small icon="create-outline" onPress={() => onAdd({ name: '', category_path_guess: '', params_guess: {}, manufacturer_guess: null, mpn_guess: null, confidence: 0, search_terms: [], notes: '' }, res?.image_token ?? '')} />
          </View>
        </Row>
        {busy ? <Loading text="Looking at the photo…" /> : null}
        {error ? <Txt color={t.danger}>{error}</Txt> : null}
        {res?.candidates.map((c, i) => (
          <Card key={i}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Txt weight="700" style={{ flex: 1 }} numberOfLines={2}>{c.name}</Txt>
              <Badge text={`${Math.round(c.confidence * 100)}%`} tone={c.confidence > 0.7 ? 'success' : 'muted'} />
            </Row>
            {c.category_path_guess ? <Txt size={12} muted numberOfLines={1}>{c.category_path_guess}</Txt> : null}
            <Txt muted size={13} numberOfLines={3}>{[c.manufacturer_guess, c.mpn_guess, c.notes].filter(Boolean).join(' · ')}</Txt>
            {Object.keys(c.params_guess ?? {}).length ? <Txt size={12} muted numberOfLines={2}>{Object.entries(c.params_guess).map(([k, v]) => `${k}: ${String(v)}`).join('  ')}</Txt> : null}
            <Row style={{ marginTop: space.sm }}>
              {c.search_terms?.length ? <Button title="Lookup" icon="search-outline" small onPress={() => onLookup(c.mpn_guess || c.search_terms[0]!, c, res.image_token)} /> : null}
              <Button title="Add" icon="add" small variant="primary" onPress={() => onAdd(c, res.image_token)} />
            </Row>
          </Card>
        ))}
      </ScrollView>
    </BottomSheet>
  );
}
