import React from 'react';
import { ScrollView, View } from 'react-native';
import { useContainerKinds, useLabelSizes } from '@/api/queries';
import { Card, Chip, Input, Row, Section, Txt } from '@/components/ui';
import { useContainerPicker } from '@/hooks/usePlacePicker';
import { space } from '@/lib/theme';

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
    <View style={{ gap: space.sm }}>
      <Section title="Name" style={{ marginTop: 0 }}>
        <Input value={value.name} onChangeText={(name) => set({ name })} placeholder="e.g. Crate 5" autoFocus={!value.name} />
      </Section>
      <Section title="Kind">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {(kinds.data ?? []).map((k) => (
            <Chip key={k.id} small label={k.name} selected={value.kind === k.id} onPress={() => set({ kind: k.id })} />
          ))}
        </ScrollView>
      </Section>
      <Section title="Parent">
        <Card onPress={lockParent ? undefined : () => pick((p) => set({ parent_id: p.id || null, parent_name: p.name || null }), { title: 'Parent container', allowNone: true })}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt weight="600">{value.parent_name ?? (value.parent_id ? '…' : 'Top level')}</Txt>
            {!lockParent ? <Txt muted>change</Txt> : null}
          </Row>
        </Card>
      </Section>
      <Section title="Details">
        <Card style={{ gap: space.sm }}>
          <Input value={value.content_hint} onChangeText={(content_hint) => set({ content_hint })} placeholder={noLabel ? 'What is kept here' : 'Content hint (shown on the label)'} />
          <Input value={value.zone_code} onChangeText={(zone_code) => set({ zone_code })} placeholder={noLabel ? 'Short code for this place (starts the codes of containers inside, e.g. K)' : 'Zone code (e.g. S1, C5)'} autoCapitalize="characters" autoCorrect={false} />
          <Input value={value.description} onChangeText={(description) => set({ description })} placeholder="Description" />
        </Card>
      </Section>
      {noLabel ? <Txt muted size={12} style={{ paddingHorizontal: space.lg }}>A {value.kind} is a place, so no label is made for it. Labels go on the containers inside.</Txt> : (
      <Section title={`Label size${kind?.default_label_size_id ? ` (kind default ${kind.default_label_size_id.replace('ls_', '')})` : ''}`}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          <Chip small label="Kind default" selected={value.label_size_id === null} onPress={() => set({ label_size_id: null })} />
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
