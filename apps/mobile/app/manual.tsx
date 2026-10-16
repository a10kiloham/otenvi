/**
 * "Add manually": one smart text field parsed by the server (`GET /api/parse`) into
 * category / params / quantity, then Review. Or jump to the guided category grid.
 */
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { endpoints } from '@/api/endpoints';
import { useCategories } from '@/api/queries';
import { Button, Card, Chip, Input, Row, Screen, Txt } from '@/components/ui';
import { useDebounced } from '@/hooks/useDebounced';
import { fmtSI } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import { draftFromParsed, setDraft, useDraft } from '@/store/draft';
import { bumpCategoryUsage } from '@/store/place';

const EXAMPLES = ['M3x10 socket cap A2 x100', '10k 0603 1% x50', '100n 0402 X7R', 'LM317 TO-220', 'M4 nyloc nut A4 x25'];

export default function ManualScreen() {
  const t = useTheme();
  const router = useRouter();
  const draft = useDraft();
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 200);
  const parsed = useQuery({ queryKey: ['parse', q], queryFn: () => endpoints.parse(q), enabled: q.length > 1, staleTime: 60_000 });
  const categories = useCategories();
  const cat = useMemo(() => {
    const code = parsed.data?.categoryCodes[0];
    return code ? categories.data?.find((c) => c.code === code) : undefined;
  }, [parsed.data, categories.data]);

  const go = () => {
    if (!parsed.data) return;
    const d = draftFromParsed(parsed.data, { containerId: draft.containerId, categoryId: cat?.id ?? null, categoryPath: cat?.path ?? null });
    if (cat) bumpCategoryUsage(cat.id);
    setDraft(d);
    router.replace('/review');
  };

  return (
    <Screen>
      <View style={{ paddingTop: space.lg, gap: space.md }}>
        <Input value={text} onChangeText={setText} placeholder="e.g. M3x10 socket cap A2 x100" autoFocus autoCapitalize="none" autoCorrect={false} returnKeyType="go" onSubmitEditing={go} style={{ fontSize: 18 }} />
        <Row style={{ flexWrap: 'wrap' }}>
          {EXAMPLES.map((e) => (
            <Chip key={e} small muted label={e} onPress={() => setText(e)} />
          ))}
        </Row>
        {parsed.data ? (
          <Card style={{ gap: 4 }}>
            <Txt size={13} weight="600" muted>Understood</Txt>
            <Txt>{cat ? cat.path : parsed.data.categoryCodes.length ? parsed.data.categoryCodes.join(', ') : 'No category detected'}</Txt>
            <Row style={{ flexWrap: 'wrap' }}>
              {Object.entries(parsed.data.params).map(([k, v]) => (
                <Chip key={k} small label={`${k}: ${fmtSI(v.value, v.unit)}`} />
              ))}
              {Object.entries(parsed.data.textParams).map(([k, v]) => (
                <Chip key={k} small label={`${k}: ${v}`} />
              ))}
              {parsed.data.packages.map((p) => (
                <Chip key={p} small label={`package: ${p}`} />
              ))}
              {parsed.data.quantity ? <Chip small selected label={`qty ${parsed.data.quantity}`} /> : null}
            </Row>
            {parsed.data.text.length ? <Txt muted size={12}>text: {parsed.data.text.join(' ')}</Txt> : null}
          </Card>
        ) : null}
        <Button title="Review" variant="primary" icon="arrow-forward" disabled={!parsed.data} onPress={go} />
        <Button title="Choose category instead" icon="grid-outline" onPress={() => router.replace('/guided')} />
        <Txt muted size={12} style={{ textAlign: 'center', color: t.muted }}>Values, packages, threads and ×quantity are recognised; anything else becomes the description.</Txt>
      </View>
    </Screen>
  );
}
