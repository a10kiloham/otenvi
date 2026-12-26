/**
 * Chip-based parameter form driven by `GET /api/categories/:id/form` (fields ranked by usage with
 * value suggestions). Any extra key can be added ("Add field"), with autocomplete from `/api/fields`.
 */
import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import type { ParamDef } from '@inventory/shared';
import { labelFromKey } from '@inventory/shared';
import type { FormField } from '@/api/endpoints';
import { useFields } from '@/api/queries';
import { fmtParam } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { space, useTheme } from '@/lib/theme';
import { BottomSheet } from './BottomSheet';
import { Button, Chip, IconButton, Input, Row, Txt } from './ui';

export interface ParamFormProps {
  fields: FormField[];
  params: Record<string, unknown>;
  onChange: (params: Record<string, unknown>) => void;
  /** show only fields with values or required/top-ranked (compact Review mode) */
  compact?: boolean;
  focusKey?: string | null;
  maxChips?: number;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || a === undefined || b === null || b === undefined) return false;
  const na = Number(a);
  const nb = Number(b);
  if (!isNaN(na) && !isNaN(nb) && String(a).trim() !== '' && String(b).trim() !== '') return na === nb;
  return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
}

function coerce(def: ParamDef | undefined, raw: string): unknown {
  const s = raw.trim();
  if (s === '') return undefined;
  if (def?.type === 'boolean') return /^(y|yes|true|1)$/i.test(s);
  if (def?.type === 'number' && /^-?\d+(\.\d+)?$/.test(s) && !def.unit) return Number(s);
  // numbers with units ("4k7", "10mm", "0.25W") are kept as text; the server normalises them
  return s;
}

/** Candidate chip values: usage suggestions first, then schema enum values, de-duplicated. */
export function chipValues(f: FormField, max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of f.suggestions ?? []) {
    const k = String(s.value).toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(String(s.value));
    }
  }
  for (const v of f.enumValues ?? []) {
    const k = v.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(v);
    }
  }
  return out.slice(0, max);
}

function FieldRow({ f, value, onSet, maxChips, autoFocus }: { f: FormField; value: unknown; onSet: (v: unknown) => void; maxChips: number; autoFocus?: boolean }) {
  const t = useTheme();
  const [more, setMore] = useState(false);
  const [editing, setEditing] = useState(autoFocus ?? false);
  const [text, setText] = useState(value === undefined || value === null ? '' : String(value));
  const all = useMemo(() => chipValues(f, 60), [f]);
  const shown = more ? all : all.slice(0, maxChips);
  const hasValue = value !== undefined && value !== null && value !== '';
  const selectedShown = shown.some((v) => sameValue(v, value));
  const numeric = f.type === 'number';
  // a length is kept in metres and typed in millimetres: say the unit the person types in
  const unit = numeric && f.unit === 'm' && f.inputScale === -3 ? 'mm' : f.unit;
  return (
    <View style={{ marginBottom: space.md }}>
      <Row style={{ justifyContent: 'space-between', marginBottom: 6 }}>
        <Row style={{ flexShrink: 1 }}>
          <Txt size={13} weight="600" muted numberOfLines={1}>{f.label || labelFromKey(f.key)}</Txt>
          {unit ? <Txt size={12} muted style={{ flexShrink: 0 }}>({unit})</Txt> : null}
          {f.required ? <Txt size={12} color={t.accent}>*</Txt> : null}
        </Row>
        <Row style={{ flexShrink: 1, maxWidth: '60%' }}>
          {hasValue ? <Txt size={13} weight="600" color={t.accent} numberOfLines={1}>{fmtParam(f.key, value, f)}</Txt> : null}
          {hasValue ? <IconButton name="close-circle" size={16} color={t.muted} onPress={() => { onSet(undefined); setText(''); }} style={{ padding: 2 }} /> : null}
        </Row>
      </Row>
      <ScrollView horizontal bounces={false} alwaysBounceVertical={false} overScrollMode="never" directionalLockEnabled showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6, paddingRight: 8 }}>
        {hasValue && !selectedShown ? <Chip small selected label={fmtParam(f.key, value, f)} onPress={() => setEditing(true)} /> : null}
        {shown.map((v) => (
          <Chip key={v} small selected={sameValue(v, value)} label={fmtParam(f.key, v, f)} onPress={() => { onSet(coerce(f, v)); setText(v); haptic.select(); }} />
        ))}
        {all.length > maxChips && !more ? <Chip small muted label={`more (${all.length - maxChips})`} onPress={() => setMore(true)} /> : null}
        <Chip small muted icon="create-outline" label={f.type === 'boolean' ? (value ? 'yes' : 'no') : 'type'} onPress={() => (f.type === 'boolean' ? onSet(!value) : setEditing((e) => !e))} />
      </ScrollView>
      {editing ? (
        <Row style={{ marginTop: 6 }}>
          <Input
            autoFocus
            value={text}
            onChangeText={setText}
            placeholder={f.help || (numeric ? `e.g. 10${unit ? ` ${unit}` : ''}` : f.label)}
            keyboardType={numeric && !f.unit ? 'decimal-pad' : 'default'}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={() => { onSet(coerce(f, text)); setEditing(false); }}
            onBlur={() => { onSet(coerce(f, text)); setEditing(false); }}
            style={{ flex: 1, paddingVertical: 6 }}
          />
        </Row>
      ) : null}
    </View>
  );
}

export function ParamForm({ fields, params, onChange, compact, focusKey, maxChips = 6 }: ParamFormProps) {
  const t = useTheme();
  const [showAll, setShowAll] = useState(!compact);
  const [adding, setAdding] = useState(false);
  const set = (key: string, v: unknown) => {
    const next = { ...params };
    if (v === undefined || v === '') delete next[key];
    else next[key] = v;
    onChange(next);
  };
  const known = new Set(fields.map((f) => f.key));
  const extra = Object.keys(params).filter((k) => !known.has(k));
  const ordered = useMemo(() => {
    const req = fields.filter((f) => f.required);
    const rest = fields.filter((f) => !f.required);
    return [...req, ...rest];
  }, [fields]);
  const visible = showAll ? ordered : ordered.filter((f, i) => f.required || i < 4 || (params[f.key] !== undefined && params[f.key] !== null && params[f.key] !== ''));
  const hidden = ordered.length - visible.length;

  return (
    <View>
      {visible.map((f) => (
        <FieldRow key={f.key} f={f} value={params[f.key]} onSet={(v) => set(f.key, v)} maxChips={maxChips} autoFocus={focusKey === f.key} />
      ))}
      {extra.length ? (
        <View style={{ marginBottom: space.sm }}>
          <Txt size={13} weight="600" muted style={{ marginBottom: 6 }}>Other fields</Txt>
          {extra.map((k) => (
            <ExtraRow key={k} k={k} value={params[k]} onSet={(v) => set(k, v)} />
          ))}
        </View>
      ) : null}
      <Row style={{ flexWrap: 'wrap' }}>
        {hidden > 0 ? <Chip small muted icon="chevron-down" label={`${hidden} more fields`} onPress={() => setShowAll(true)} /> : null}
        <Chip small muted icon="add" label="Add field" onPress={() => setAdding(true)} />
      </Row>
      <AddFieldSheet visible={adding} onClose={() => setAdding(false)} existing={Object.keys(params)} onAdd={(k, v) => { set(k, v); setAdding(false); }} />
      {fields.length === 0 && !extra.length ? <Txt muted size={13} style={{ marginTop: 4, color: t.muted }}>No schema for this category — add any field you like.</Txt> : null}
    </View>
  );
}

function ExtraRow({ k, value, onSet }: { k: string; value: unknown; onSet: (v: unknown) => void }) {
  const t = useTheme();
  const [text, setText] = useState(value === undefined || value === null ? '' : String(value));
  return (
    <Row style={{ marginBottom: 6 }}>
      <Txt size={14} style={{ width: 110 }} numberOfLines={1}>{labelFromKey(k)}</Txt>
      <Input value={text} onChangeText={setText} onBlur={() => onSet(coerce(undefined, text))} onSubmitEditing={() => onSet(coerce(undefined, text))} style={{ flex: 1, paddingVertical: 6 }} autoCapitalize="none" autoCorrect={false} />
      <IconButton name="trash-outline" size={18} color={t.muted} onPress={() => onSet(undefined)} />
    </Row>
  );
}

export function AddFieldSheet({ visible, onClose, onAdd, existing }: { visible: boolean; onClose: () => void; onAdd: (key: string, value: unknown) => void; existing: string[] }) {
  const t = useTheme();
  const fields = useFields();
  const [key, setKey] = useState('');
  const [value, setValue] = useState('');
  const norm = key.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const matches = useMemo(() => {
    const q = key.trim().toLowerCase();
    const list = (fields.data ?? []).filter((f) => !existing.includes(f.key)).sort((a, b) => b.use_count - a.use_count);
    return (q ? list.filter((f) => f.key.includes(q) || f.label.toLowerCase().includes(q)) : list).slice(0, 12);
  }, [fields.data, key, existing]);
  const chosen = fields.data?.find((f) => f.key === norm);
  const valueSuggestions = chosen?.enum_values?.slice(0, 10) ?? [];
  const submit = () => {
    if (!norm) return;
    onAdd(norm, coerce(chosen ? { key: chosen.key, label: chosen.label, type: chosen.type, unit: chosen.unit ?? undefined } : undefined, value));
    setKey('');
    setValue('');
  };
  return (
    <BottomSheet visible={visible} onClose={onClose} title="Add field">
      <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
        <Input value={key} onChangeText={setKey} placeholder="Field name (e.g. voltage, colour, standard)" autoFocus autoCapitalize="none" autoCorrect={false} />
        <ScrollView horizontal bounces={false} alwaysBounceVertical={false} overScrollMode="never" directionalLockEnabled showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6 }}>
          {matches.map((f) => (
            <Chip key={f.key} small selected={f.key === norm} label={`${f.label} · ${f.use_count}`} onPress={() => setKey(f.key)} />
          ))}
        </ScrollView>
        <Input value={value} onChangeText={setValue} placeholder={chosen?.unit ? `Value (${chosen.unit})` : 'Value'} autoCapitalize="none" autoCorrect={false} onSubmitEditing={submit} returnKeyType="done" />
        {valueSuggestions.length ? (
          <ScrollView horizontal bounces={false} alwaysBounceVertical={false} overScrollMode="never" directionalLockEnabled showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6 }}>
            {valueSuggestions.map((v) => (
              <Chip key={v.value} small selected={v.value === value} label={v.value} onPress={() => setValue(v.value)} />
            ))}
          </ScrollView>
        ) : null}
        <Row style={{ justifyContent: 'space-between', marginTop: space.sm }}>
          <Txt muted size={12}>{norm ? `stored as "${norm}"` : ' '}</Txt>
          <Button title="Add" variant="primary" icon="add" disabled={!norm} onPress={submit} />
        </Row>
        <Row>
          <Ionicons name="information-circle-outline" size={14} color={t.muted} />
          <Txt muted size={12}>Unknown fields are kept and indexed; promote them to the category schema in the web UI.</Txt>
        </Row>
      </View>
    </BottomSheet>
  );
}
