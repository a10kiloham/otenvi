/**
 * General-purpose scanner + Move mode (scan destination container, then items/containers; each
 * scan moves with haptic + undo toast).
 */
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorMessage } from '@/api/client';
import { endpoints, type Resolved } from '@/api/endpoints';
import { useMoveContainerMutation, useMoveItemMutation } from '@/api/queries';
import { Scanner } from '@/components/Scanner';
import { Button, Chip, IconButton, Row, Txt } from '@/components/ui';
import { classifyScan, useGenericScan } from '@/hooks/useScanRouter';
import { haptic } from '@/lib/haptics';
import { radius, space, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { useSettings } from '@/store/settings';

export default function ScanScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const torchDefault = useSettings((s) => s.torchDefault);
  const [torch, setTorch] = useState(torchDefault);
  const [mode, setMode] = useState<'scan' | 'move'>('scan');
  const [dest, setDest] = useState<Resolved | null>(null);
  const [moved, setMoved] = useState(0);
  const busy = useRef(false);
  const genericScan = useGenericScan();
  const moveItem = useMoveItemMutation();
  const moveContainer = useMoveContainerMutation();

  const onScan = useCallback(
    async (data: string) => {
      if (busy.current) return;
      busy.current = true;
      try {
        if (mode === 'scan') {
          await genericScan(data);
          return;
        }
        haptic.scan();
        const o = await classifyScan(data);
        if (o.kind !== 'item' && o.kind !== 'container') {
          toast('Scan an inventory label (item or container)', { kind: 'error' });
          return;
        }
        if (!dest) {
          if (o.kind !== 'container') {
            toast('Scan the destination container first', { kind: 'error' });
            return;
          }
          setDest(o.resolved);
          haptic.success();
          toast(`Moving into: ${o.resolved.name}`);
          return;
        }
        if (o.kind === 'container' && o.resolved.id === dest.id) {
          toast('That is the destination');
          return;
        }
        if (o.kind === 'item') {
          const before = await endpoints.item(o.resolved.id);
          const from = before.container_id;
          await moveItem.mutateAsync({ id: o.resolved.id, containerId: dest.id, fromId: from });
          haptic.success();
          setMoved((n) => n + 1);
          toast(`${o.resolved.name} → ${dest.name}`, {
            kind: 'success',
            action: { label: 'Undo', onPress: () => moveItem.mutateAsync({ id: o.resolved.id, containerId: from, fromId: dest.id }).then(() => toast('Move undone')).catch((e) => toast(errorMessage(e), { kind: 'error' })) },
          });
        } else {
          const before = await endpoints.container(o.resolved.id);
          const from = before.parent_id;
          await moveContainer.mutateAsync({ id: o.resolved.id, parentId: dest.id, fromId: from });
          haptic.success();
          setMoved((n) => n + 1);
          toast(`${o.resolved.name} → ${dest.name}`, {
            kind: 'success',
            action: { label: 'Undo', onPress: () => moveContainer.mutateAsync({ id: o.resolved.id, parentId: from, fromId: dest.id }).then(() => toast('Move undone')).catch((e) => toast(errorMessage(e), { kind: 'error' })) },
          });
        }
      } catch (e) {
        haptic.error();
        toast(errorMessage(e), { kind: 'error' });
      } finally {
        busy.current = false;
      }
    },
    [mode, dest, genericScan, moveItem, moveContainer],
  );

  return (
    <Scanner active={focused} torch={torch} onScan={onScan} repeatMs={mode === 'move' ? 1500 : 2500}>
      <View style={{ position: 'absolute', top: insets.top + 8, left: 0, right: 0, paddingHorizontal: space.lg, gap: space.sm }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Row>
            <Chip label="Scan" selected={mode === 'scan'} onPress={() => { setMode('scan'); setDest(null); }} />
            <Chip label="Move" icon="swap-horizontal" selected={mode === 'move'} onPress={() => setMode('move')} />
          </Row>
          <IconButton name={torch ? 'flashlight' : 'flashlight-outline'} color="#fff" bg="rgba(0,0,0,0.4)" onPress={() => setTorch((v) => !v)} />
        </Row>
        {mode === 'move' ? (
          <View style={{ backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: radius.md, padding: space.md, gap: 4 }}>
            {dest ? (
              <Row style={{ justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}>
                  <Txt color="#fff" size={12}>Moving into</Txt>
                  <Txt color="#fff" weight="700">{dest.name}</Txt>
                  <Txt color="#ddd" size={12}>{moved} moved · scan item or container labels</Txt>
                </View>
                <Button title="Change" small onPress={() => { setDest(null); setMoved(0); }} />
              </Row>
            ) : (
              <Txt color="#fff" weight="600">Scan the destination container label</Txt>
            )}
          </View>
        ) : null}
      </View>
      <View pointerEvents="none" style={{ position: 'absolute', top: '32%', left: '15%', right: '15%', aspectRatio: 1, borderWidth: 2, borderColor: mode === 'move' && dest ? t.accent : 'rgba(255,255,255,0.7)', borderRadius: 18 }} />
      {/* a tab page ends above the tab bar, which already clears the home indicator: no bottom inset here */}
      <View style={{ position: 'absolute', bottom: 16, left: 0, right: 0, alignItems: 'center' }}>
        <Pressable style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.5)', paddingVertical: 6, paddingHorizontal: 12, borderRadius: radius.pill }}>
          <Ionicons name="qr-code-outline" size={14} color="#fff" />
          <Txt color="#fff" size={12}>{mode === 'scan' ? 'Labels open the item or place; bag barcodes start a lookup' : 'Each scan moves immediately — Undo in the toast'}</Txt>
        </Pressable>
      </View>
    </Scanner>
  );
}
