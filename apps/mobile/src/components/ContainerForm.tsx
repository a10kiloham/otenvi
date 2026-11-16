import React from 'react';
import { ScrollView, View } from 'react-native';
import { useContainerKinds, useLabelSizes } from '@/api/queries';
import { Card, Cell, Chip, Field, Group, IconTile, Input, Section, Txt } from '@/components/ui';
import { useContainerPicker } from '@/hooks/usePlacePicker';
import { space } from '@/lib/theme';
import { kindLabel } from '@/lib/up';

export interface ContainerFormValue {
  name: string;
  kind: string;
  parent_id: string | null;
  parent_name: string | null;
  content_hint: string;
  zone_code: string;
  label_size_id: string | null;
  description: string;
}

export function ContainerForm({ value, onChange, lockParent }: { value: ContainerFormValue; onChange: (v: ContainerFormValue) => void; lockParent?: boolean }) {
  const kinds = useContainerKinds();
  const sizes = useLabelSizes();
  const pick = useContainerPicker();
  const set = (p: Partial<ContainerFormValue>) => onChange({ ...value, ...p });
  const kind = kinds.data?.find((k) => k.id === value.kind);
  const noLabel = kind ? kind.has_label === 0 || kind.has_label === false : ['building', 'room', 'workspace', 'vehicle'].includes(value.kind);
  return (
    <View>
      <Card style={{ gap: space.lg }}>
        <Field label="Name">
          <Input value={value.name} onChangeText={(name) => set({ name })} placeholder={noLabel ? 'e.g. Workshop' : 'e.g. Crate 5'} autoFocus={!value.name} autoCapitalize="words" />
        </Field>
        <Field label="Kind">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6 }}>
            {(kinds.data ?? []).map((k) => (
              <Chip key={k.id} small label={kindLabel(k.id, kinds.data)} selected={value.kind === k.id} onPress={() => set({ kind: k.id })} />
            ))}
          </ScrollView>
        </Field>
      </Card>

      <Section title="Where it is">
        <Group>
          <Cell
            title={value.parent_name ?? (value.parent_id ? '…' : 'Top level')}
            subtitle={value.parent_id ? 'Inside this place' : 'Not inside anything'}
            left={<IconTile name="location-outline" tone="muted" />}
            onPress={lockParent ? undefined : () => pick((p) => set({ parent_id: p.id || null, parent_name: p.name || null }), { title: 'Put it inside', allowNone: true })}
          />
        </Group>
      </Section>

      <Section title="Details (optional)">
        <Card style={{ gap: space.lg }}>
          <Field label="What is kept here" help={noLabel ? undefined : 'Printed on the label.'}>
            <Input value={value.content_hint} onChangeText={(content_hint) => set({ content_hint })} placeholder="e.g. Light bulbs" />
          </Field>
          <Field label={noLabel ? 'Short code' : 'Box number'} help={noLabel ? 'Starts the codes of the containers inside, like K in K-B001.' : 'Printed large on the label, like C5.'}>
            <Input value={value.zone_code} onChangeText={(zone_code) => set({ zone_code })} placeholder={noLabel ? 'e.g. K' : 'e.g. C5'} autoCapitalize="characters" autoCorrect={false} />
          </Field>
          <Field label="Notes">
            <Input value={value.description} onChangeText={(description) => set({ description })} placeholder="Anything else worth knowing" />
          </Field>
        </Card>
      </Section>

      {noLabel ? (
        <Txt muted size={13} style={{ marginTop: space.lg, paddingHorizontal: 4 }}>A {(kind?.name ?? value.kind).toLowerCase()} is a place, so it gets no label. Labels go on the containers inside.</Txt>
      ) : (
        <Section title="Label size">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6 }}>
            <Chip small label={kind?.default_label_size_id ? `Default (${kind.default_label_size_id.replace('ls_', '')})` : 'Default'} selected={value.label_size_id === null} onPress={() => set({ label_size_id: null })} />
            {(sizes.data ?? []).map((s) => (
              <Chip key={s.id} small label={s.name} selected={value.label_size_id === s.id} onPress={() => set({ label_size_id: s.id })} />
            ))}
          </ScrollView>
        </Section>
      )}
    </View>
  );
}

export function containerBody(v: ContainerFormValue) {
  return {
    name: v.name.trim(),
    kind: v.kind || undefined,
    parent_id: v.parent_id,
    content_hint: v.content_hint.trim() || null,
    zone_code: v.zone_code.trim() || null,
    label_size_id: v.label_size_id,
    description: v.description.trim() || null,
  };
}
