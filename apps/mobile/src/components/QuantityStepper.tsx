import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { haptic } from '@/lib/haptics';
import { radius, space, useTheme } from '@/lib/theme';
import { Button, Chip, Input, Row, Txt } from './ui';

export function QuantityStepper({ value, onChange, unit, chips = [1, 10, 50, 100], big = true }: { value: number; onChange: (n: number) => void; unit?: string; chips?: number[]; big?: boolean }) {
  const t = useTheme();
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const set = (n: number) => {
    const v = Math.max(0, Math.round(n * 100) / 100);
    onChange(v);
    haptic.select();
  };
  return (
    <View style={{ gap: space.sm }}>
      <Row style={{ justifyContent: 'center' }} gap={space.md}>
        <Button title="−" small={!big} onPress={() => set(value - 1)} style={{ minWidth: big ? 64 : 44 }} />
        <Input
          value={text}
          onChangeText={setText}
          onEndEditing={() => {
            const n = parseFloat(text.replace(',', '.'));
            if (!isNaN(n)) set(n);
            else setText(String(value));
          }}
          keyboardType="decimal-pad"
          selectTextOnFocus
          style={{ width: 110, textAlign: 'center', fontSize: big ? 26 : 18, fontWeight: '700', paddingVertical: big ? 10 : 6, borderRadius: radius.md }}
        />
        <Button title="+" small={!big} onPress={() => set(value + 1)} style={{ minWidth: big ? 64 : 44 }} />
        {unit && unit !== 'pcs' ? <Txt muted>{unit}</Txt> : null}
      </Row>
      {chips.length ? (
        <Row style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
          {chips.map((c) => (
            <Chip key={c} label={`×${c}`} small selected={value === c} onPress={() => set(c)} />
          ))}
          <Chip label="+10" small onPress={() => set(value + 10)} style={{ backgroundColor: t.chip }} />
        </Row>
      ) : null}
    </View>
  );
}
