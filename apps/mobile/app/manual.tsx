/**
 * "Add manually": one line of text that becomes the item's name, parsed by the server
 * (`GET /api/parse`) into category / params / quantity as a bonus. Bottom bar: Continue (Review:
 * category, parameters, more fields), Save and New… (the default: saves what was typed and starts
 * the next line, with a trailing number incremented) and Save and Finish (back to the container).
 * Under the line: the top three category guesses for the typed text, then the recently used
 * categories; tapping one sets the item's category without leaving the screen. The category is not
 * added to the name.
 *
 * Above the line, two shortcuts that fill it in so it can be edited: "Use category name" (the chosen
 * category's name; with none chosen it opens the list of categories first) and a button showing the
 * item added last, which brings back its name and its category.
 */
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { KeyboardAvoid } from '@/components/KeyboardAvoid';
import { nextInSequence, typedName, type Category } from '@inventory/shared';
import { endpoints } from '@/api/endpoints';
import { useCategories, useContainer } from '@/api/queries';
import { BottomBar, Button, Card, Chip, IconButton, Input, Row, Screen, Txt } from '@/components/ui';
import { useDebounced } from '@/hooks/useDebounced';
import { useCategoryPicker } from '@/hooks/usePlacePicker';
import { fmtSI } from '@/lib/format';
import { useSaveDraft } from '@/lib/save-item';
import { space, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { draftFromParsed, setDraft, useDraft, type Draft } from '@/store/draft';
import { bumpCategoryUsage, guessCategories, recentCategories, rememberLastAdded, usePlace } from '@/store/place';

const EXAMPLES = ['M3x10 socket cap A2 x100', '10k 0603 1% x50', 'Drill bit 3', 'LM317 TO-220', 'Hinge bag 1'];
const RECENT_LIMIT = 10;

export default function ManualScreen() {
  const t = useTheme();
  const router = useRouter();
  const { text: initialText } = useLocalSearchParams<{ text?: string }>();
  const draft = useDraft();
  const place = usePlace((s) => s.place);
  const containerId = draft.containerId ?? place?.id ?? null;
  const container = useContainer(containerId ?? undefined);
  const [text, setText] = useState(initialText ?? '');
  const [chosen, setChosen] = useState<Category | null>(null); // category tapped in the recent row: appended to the name
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(0);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const q = useDebounced(text.trim(), 200);
  const parsed = useQuery({ queryKey: ['parse', q], queryFn: () => endpoints.parse(q), enabled: q.length > 1, staleTime: 60_000 });
  const categories = useCategories();
  const usage = usePlace((s) => s.categoryUsage);
  const recent = useMemo(() => recentCategories(categories.data ?? [], usage, RECENT_LIMIT), [categories.data, usage]);
  // top three guesses from the typed text (parser codes, then name / synonym matches); recents follow, minus the guesses
  const guesses = useMemo(() => guessCategories(q, categories.data ?? [], parsed.data && q.length > 1 ? parsed.data.categoryCodes : [], 3), [q, categories.data, parsed.data]);
  const recentRest = useMemo(() => recent.filter((c) => !guesses.some((g) => g.id === c.id)), [recent, guesses]);
  const save = useSaveDraft();
  // the item added last: remembered on this phone, else the newest one on the server
  const lastAdded = usePlace((s) => s.lastAdded) ?? null;
  const newest = useQuery({ queryKey: ['items', 'newest'], queryFn: () => endpoints.items({ limit: '1', sort: 'created_desc' }), enabled: !lastAdded, staleTime: 60_000 });
  const newestItem = newest.data?.items[0];
  const last = lastAdded ?? (newestItem ? { name: newestItem.name, categoryId: newestItem.category_id ?? null } : null);
  const pickCategory = useCategoryPicker();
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
    const guessed = p?.categoryCodes[0] ? categories.data?.find((x) => x.code === p!.categoryCodes[0]) : undefined;
    const c = chosen ?? guessed;
    const d = p ? draftFromParsed(p, { containerId, categoryId: c?.id ?? null, categoryPath: c?.path ?? null }) : { ...draftFromParsed({ params: {}, textParams: {}, packages: [], quantity: null, categoryCodes: [], text: [] } as never, { containerId, categoryId: null, categoryPath: null }) };
    d.name = typedName(line); // the name is what was typed; a tapped category is the item's category, not part of its name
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

  const onSave = async (mode: 'new' | 'finish') => {
    if (saving) return;
    setSaving(true);
    const d = await build();
    if (!d) { setSaving(false); return; }
    const line = text.trim();
    setSaving(false);
    rememberLastAdded(d.name, d.categoryId ?? null); // straight away, so the next line can start from it before the save has come back
    void save(d, { print: false, sizeId: null });
    if (mode === 'new') {
      // same container and chosen category, next number in the sequence pre-typed
      setText(nextInSequence(line));
      setSaved((n) => n + 1);
      requestAnimationFrame(() => inputRef.current?.focus());
      return;
    }
    // Save and Finish: back to the container the item went into
    if (containerId) router.navigate({ pathname: '/container/[id]', params: { id: containerId } });
    else router.back();
  };

  const canSave = text.trim().length > 0 && !saving;

  // the two shortcuts above the line: both fill it in and leave the cursor there, so it can be edited
  const editLine = () => requestAnimationFrame(() => inputRef.current?.focus());
  const useCategoryName = () => {
    if (chosen) { setText(chosen.name); editLine(); return; }
    pickCategory((c) => { setChosen(c); setText(c.name); });
  };
  const useLast = () => {
    if (!last) return;
    setText(last.name);
    const c = last.categoryId ? categories.data?.find((x) => x.id === last.categoryId) : undefined;
    if (c) setChosen(c);
    editLine();
  };

  return (
    <Screen padded={false}>
      <KeyboardAvoid>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: space.lg, gap: space.md }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          {containerId ? (
            <Row>
              <Txt muted size={13} style={{ flexShrink: 0 }}>Adding to</Txt>
              <Txt weight="600" size={13} numberOfLines={1} style={{ flex: 1 }}>{container.data?.name ?? '…'}</Txt>
              {saved > 0 ? <Chip small muted label={`${saved} saved`} style={{ flexShrink: 0 }} /> : null}
            </Row>
          ) : saved > 0 ? <Chip small muted label={`${saved} saved`} style={{ alignSelf: 'flex-start' }} /> : null}
          <Row gap={space.sm}>
            <Button small title="Use category name" icon="pricetag-outline" onPress={useCategoryName} accessibilityLabel={chosen ? `Use the category name: ${chosen.name}` : 'Choose a category and use its name'} style={{ flex: 1, minHeight: 40 }} />
            {last ? <Button small title={last.name} icon="time-outline" onPress={useLast} accessibilityLabel={`Same as the last item: ${last.name}`} style={{ flex: 1, minHeight: 40 }} /> : null}
          </Row>
          <Input
            ref={inputRef}
            value={text}
            onChangeText={setText}
            placeholder="What is it? e.g. Drill bit 3"
            autoFocus
            autoCapitalize="sentences"
            autoCorrect={false}
            returnKeyType="done"
            blurOnSubmit={false}
            onSubmitEditing={() => { if (canSave) void onSave('new'); }}
            style={{ fontSize: 18 }}
          />
          <Pressable onPress={() => pickCategory((c) => setChosen(c))} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: chosen ? t.accent : t.border, opacity: pressed ? 0.6 : 1 })}>
            <Ionicons name="pricetags-outline" size={18} color={t.accent} />
            <View style={{ flex: 1 }}>
              <Txt weight="600" numberOfLines={1}>{chosen ? chosen.name : 'Choose category'}</Txt>
              <Txt muted size={12} numberOfLines={1}>{chosen ? chosen.path : cat ? `optional · looks like ${cat.name}` : 'optional · search all categories'}</Txt>
            </View>
            {chosen ? <IconButton name="close-circle" size={20} color={t.muted} onPress={() => setChosen(null)} /> : <Ionicons name="chevron-forward" size={16} color={t.muted} />}
          </Pressable>
          {guesses.length ? (
            <View style={{ gap: 4 }}>
              <Txt muted size={12}>Suggested for this name</Txt>
              <Row style={{ flexWrap: 'wrap' }} gap={6}>
                {guesses.map((c) => (
                  <Chip key={c.id} small icon="sparkles-outline" label={c.name} selected={chosen?.id === c.id} onPress={() => setChosen((cur) => (cur?.id === c.id ? null : c))} />
                ))}
              </Row>
            </View>
          ) : null}
          {recentRest.length ? (
            <View style={{ gap: 4 }}>
              <Txt muted size={12}>Recently used</Txt>
              <Row style={{ flexWrap: 'wrap' }} gap={6}>
                {recentRest.map((c) => (
                  <Chip key={c.id} small label={c.name} selected={chosen?.id === c.id} onPress={() => setChosen((cur) => (cur?.id === c.id ? null : c))} />
                ))}
              </Row>
            </View>
          ) : !guesses.length ? (
            <Row style={{ flexWrap: 'wrap' }}>
              {EXAMPLES.map((e) => (
                <Chip key={e} small muted label={e} onPress={() => setText(e)} />
              ))}
            </Row>
          ) : null}
          {parsed.data && q.length > 1 ? (
            <Card style={{ gap: 4 }}>
              <Txt size={13} weight="600" muted>Understood</Txt>
              <Txt>{cat ? cat.path : parsed.data.categoryCodes.length ? parsed.data.categoryCodes.join(', ') : 'No category detected. It is saved under the name you typed.'}</Txt>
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
          <Txt muted size={12} style={{ textAlign: 'center', color: t.muted }}>The line is the item's name. Continue to set parameters and more fields.</Txt>
        </ScrollView>
        <BottomBar>
          <Button title="Save and New…" icon="add" variant="primary" disabled={!canSave} loading={saving} onPress={() => { if (canSave) void onSave('new'); else toast('Type a name first', { kind: 'info' }); }} />
          <Row>
            <Button title="Continue" icon="options-outline" disabled={!canSave} onPress={() => void onContinue()} style={{ flex: 1 }} />
            <Button title="Save and Finish" icon="checkmark-done-outline" disabled={!canSave} onPress={() => void onSave('finish')} style={{ flex: 1 }} />
          </Row>
        </BottomBar>
      </KeyboardAvoid>
    </Screen>
  );
}
