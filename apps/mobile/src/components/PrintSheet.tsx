import React, { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import type { LabelSize } from '@inventory/shared';
import type { MediaMismatch } from '@/api/endpoints';
import { useLabelSizes, usePrinters } from '@/api/queries';
import { describeMismatch, shareLabel, usePrint, type PrintTarget } from '@/hooks/usePrint';
import { space, useTheme } from '@/lib/theme';
import { BottomSheet } from './BottomSheet';
import { LabelPreview } from './LabelPreview';
import { Button, Chip, Row, Txt } from './ui';

export function PrintSheet({ visible, onClose, target, defaultSizeId, title }: { visible: boolean; onClose: () => void; target: PrintTarget; defaultSizeId?: string | null; title?: string }) {
  const t = useTheme();
  const sizes = useLabelSizes();
  const printers = usePrinters();
  const print = usePrint();
  const [sizeId, setSizeId] = useState<string | null>(defaultSizeId ?? null);
  const [copies, setCopies] = useState(1);
  const [mismatch, setMismatch] = useState<MediaMismatch | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (visible) {
      setSizeId(defaultSizeId ?? null);
      setMismatch(null);
      setCopies(1);
    }
  }, [visible, defaultSizeId]);
  const size: LabelSize | undefined = sizes.data?.find((s) => s.id === sizeId);
  const aspect = size ? size.width_in / size.height_in : 1;
  const go = async (confirm = false) => {
    setBusy(true);
    const ok = await print([target], { sizeId, copies, confirm, onMismatch: setMismatch });
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <BottomSheet visible={visible} onClose={onClose} title={title ?? 'Print label'}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.md }} keyboardShouldPersistTaps="handled">
        {/* wrapped, not a sideways scroller: the last size was off the edge of the screen */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          <Chip small label="Default" selected={sizeId === null} onPress={() => setSizeId(null)} />
          {(sizes.data ?? []).map((s) => (
            <Chip key={s.id} small label={s.name} selected={sizeId === s.id} onPress={() => setSizeId(s.id)} />
          ))}
        </View>
        <View style={{ alignItems: 'center' }}>
          <LabelPreview kind={target.kind} id={target.id} sizeId={sizeId} width={Math.min(300, 180 * Math.max(1, aspect))} aspect={aspect} />
        </View>
        <Row style={{ justifyContent: 'center' }}>
          <Txt muted>Copies</Txt>
          {[1, 2, 3, 5, 10].map((n) => (
            <Chip key={n} small label={String(n)} selected={copies === n} onPress={() => setCopies(n)} />
          ))}
        </Row>
        {printers.data && printers.data.length === 0 ? <Txt muted size={13}>No printers configured on the server.</Txt> : null}
        {mismatch ? (
          <View style={{ backgroundColor: t.chipSelected, borderRadius: 10, padding: space.md, gap: space.sm }}>
            <Txt weight="600">Media mismatch</Txt>
            <Txt size={13}>{describeMismatch(mismatch)}</Txt>
            <Row>
              <Button title="Print anyway" variant="primary" loading={busy} onPress={() => go(true)} small />
              <Button title="Cancel" small onPress={() => setMismatch(null)} />
            </Row>
          </View>
        ) : (
          <Button title={`Print${copies > 1 ? ` ×${copies}` : ''}`} icon="print-outline" variant="primary" loading={busy} onPress={() => go(false)} />
        )}
        <Row style={{ justifyContent: 'center' }}>
          <Button title="Share PNG" icon="share-outline" small onPress={() => shareLabel(target, sizeId, 'png')} />
          <Button title="Share ZPL" icon="document-text-outline" small onPress={() => shareLabel(target, sizeId, 'zpl')} />
        </Row>
        <Txt muted size={12} style={{ textAlign: 'center' }}>Share → Print uses AirPrint when the server cannot reach the Zebra.</Txt>
      </ScrollView>
    </BottomSheet>
  );
}
