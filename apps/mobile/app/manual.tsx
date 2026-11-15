/**
 * "Add manually": one line of text that becomes the item's name, parsed by the server
 * (`GET /api/parse`) into category / params / quantity as a bonus. Bottom bar: Continue (Review:
 * category, parameters, more fields), Save, and Save and New… (the default: saves what was typed
 * and starts the next line, with a trailing number incremented).
 */
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { nextInSequence, typedName } from '@inventory/shared';
import { endpoints } from '@/api/endpoints';
import { useCategories, useContainer } from '@/api/queries';
import { Button, Card, Chip, Input, Row, Screen, Txt } from '@/components/ui';
import { useDebounced } from '@/hooks/useDebounced';
import { fmtSI } from '@/lib/format';
import { useSaveDraft } from '@/lib/save-item';
import { space, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { draftFromParsed, setDraft, useDraft, type Draft } from '@/store/draft';
import { bumpCategoryUsage, usePlace } from '@/store/place';

const EXAMPLES = ['M3x10 socket cap A2 x100', '10k 0603 1% x50', 'Drill bit 3', 'LM317 TO-220', 'Hinge bag 1'];

export default function ManualScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { text: initialText } = useLocalSearchParams<{ text?: string }>();
  const draft = useDraft();
  const place = usePlace((s) => s.place);
  const containerId = draft.containerId ?? place?.id ?? null;
  const container = useContainer(containerId ?? undefined);
  const [text, setText] = useState(initialText ?? '');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(0);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const q = useDebounced(text.trim(), 200);
  const parsed = useQuery({ queryKey: ['parse', q], queryFn: () => endpoints.parse(q), enabled: q.length > 1, staleTime: 60_000 });
  const categories = useCategories();
  const save = useSaveDraft();
  const cat = useMemo(() => {
    const code = parsed.data?.categoryCodes[0];
    return code ? categories.data?.find((c) => c.code === code) : undefined;
  }, [parsed.data, categories.data]);

  useEffect(() => { if (initialText !== undefined) setText(initialText); }, [initialText]);

  /** Draft for the typed line: name = the text, parsed params / category / quantity as a bonus. */
  const build = async (): Promise<Draft | null> => {
    const line = text.trim();
    if (!line) return null;
    let p = parsed.data && q === line ? parsed.data : null;
    if (!p) { try { p = await endpoints.parse(line); } catch { p = null; } }
    const c = p?.categoryCodes[0] ? categories.data?.find((x) => x.code === p!.categoryCodes[0]) : undefined;
    const d = p ? draftFromParsed(p, { containerId, categoryId: c?.id ?? null, categoryPath: c?.path ?? null }) : { ...draftFromParsed({ params: {}, textParams: {}, packages: [], quantity: null, categoryCodes: [], text: [] } as never, { containerId, categoryId: null, categoryPath: null }) };
    d.name = typedName(line, null); // the parsed category is a guess, not a choice: not appended
    d.nameAuto = false;
    d.typedText = line;
    d.description = null;
    if (c) bumpCategoryUsage(c.id);
    return d;
  };

  const onContinue = async () => {
    const d = await build();
    if (!d) return;
    setDraft(d);
    router.replace('/review');
  };

  const onSave = async (andNew: boolean) => {
    if (saving) return;
    setSaving(true);
    const d = await build();
    if (!d) { setSaving(false); return; }
    const line = text.trim();
    setSaving(false);
    if (andNew) {
      setText(nextInSequence(line));
      setSaved((n) => n + 1);
      requestAnimationFrame(() => inputRef.current?.focus());
      void save(d, { print: false, sizeId: null });
      return;
    }
    void save(d, { print: false, sizeId: null });
    router.back();
  };

  const canSave = text.trim().length > 0 && !saving;

  return (
    <Screen padded={false}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={{ flex: 1, padding: space.lg, paddingTop: space.lg, gap: space.md }}>
          {containerId ? (
            <Row>
              <Txt muted size={13}>Adding to</Txt>
              <Txt weight="600" size={13} numberOfLines={1} style={{ flex: 1 }}>{container.data?.name ?? '…'}</Txt>
              {saved > 0 ? <Chip small muted label={`${saved} saved`} /> : null}
            </Row>
          ) : saved > 0 ? <Chip small muted label={`${saved} saved`} style={{ alignSelf: 'flex-start' }} /> : null}
          <Input
            ref={inputRef}
            value={text}
            onChangeText={setText}
            placeholder="Item name, e.g. Drill bit 3 or M3x10 socket cap A2 x100"
            autoFocus
            autoCapitalize="sentences"
            autoCorrect={false}
            returnKeyType="done"
            blurOnSubmit={false}
            onSubmitEditing={() => { if (canSave) void onSave(true); }}
            style={{ fontSize: 18 }}
          />
          <Row style={{ flexWrap: 'wrap' }}>
            {EXAMPLES.map((e) => (
              <Chip key={e} small muted label={e} onPress={() => setText(e)} />
            ))}
          </Row>
          {parsed.data && q.length > 1 ? (
            <Card style={{ gap: 4 }}>
              <Txt size={13} weight="600" muted>Understood</Txt>
              <Txt>{cat ? cat.path : parsed.data.categoryCodes.length ? parsed.data.categoryCodes.join(', ') : 'No category detected — saved under the typed name'}</Txt>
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
            </Card>
          ) : null}
          <Txt muted size={12} style={{ textAlign: 'center', color: t.muted }}>The line is the item's name. Continue to pick a category (appended to the name) and parameters.</Txt>
          <Button title="Choose category instead" icon="grid-outline" variant="ghost" onPress={() => router.replace('/guided')} />
        </View>
        <View style={{ padding: space.lg, paddingBottom: insets.bottom + space.md, backgroundColor: t.bg, borderTopWidth: 1, borderTopColor: t.border, flexDirection: 'row', gap: space.sm }}>
          <Button title="Continue" icon="options-outline" disabled={!canSave} onPress={() => void onContinue()} style={{ flex: 1 }} />
          <Button title="Save" icon="checkmark" disabled={!canSave} onPress={() => void onSave(false)} style={{ flex: 1 }} />
          <Button title="Save and New…" icon="add" variant="primary" disabled={!canSave} loading={saving} onPress={() => { if (canSave) void onSave(true); else toast('Type a name first', { kind: 'info' }); }} style={{ flex: 1.5 }} />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}
