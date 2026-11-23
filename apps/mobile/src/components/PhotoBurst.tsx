/**
 * A camera that stays open, for "Items from photo" on a big box: take one picture after the other,
 * and each starts being read by the AI the moment it is taken, side by side with the ones before
 * (`useItemsFromPhoto`). The line above the shutter says how far it is. "Done" closes the camera;
 * the list of what was added follows, and fills in as the remaining photos are read.
 */
import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import React, { useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorMessage } from '@/api/client';
import { Button, IconButton, Row, Txt } from '@/components/ui';
import type { ItemsFromPhoto } from '@/hooks/useItemsFromPhoto';
import { closeUpLens, type Lens } from '@/lib/close-up-lens';
import { burstLine } from '@/lib/photo-burst';
import { haptic } from '@/lib/haptics';
import { space, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';

/** What the phone said its back cameras are; kept so the camera opens on the right one the next time. */
let knownLenses: Lens[] | undefined;

export function PhotoBurst({ visible, containerName, reading, onDone }: { visible: boolean; containerName: string; reading: ItemsFromPhoto; onDone: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [perm, requestPerm] = useCameraPermissions();
  const cam = useRef<CameraView>(null);
  const shooting = useRef(false);
  const [torch, setTorch] = useState(false);
  const [lenses, setLenses] = useState(knownLenses);
  const closeUp = closeUpLens(lenses);

  const shoot = async () => {
    if (shooting.current) return;
    shooting.current = true;
    try {
      haptic.light();
      const pic = await cam.current?.takePictureAsync({ quality: 0.7, skipProcessing: false });
      if (pic?.uri) reading.add([pic.uri]);
    } catch (e) {
      toast(errorMessage(e), { kind: 'error' });
    } finally {
      shooting.current = false;
    }
  };

  const body = () => {
    if (!perm) return <View style={{ flex: 1, backgroundColor: '#000' }} />;
    if (!perm.granted) {
      return (
        <View style={{ flex: 1, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.md }}>
          <Txt weight="600" size={18}>Camera access needed</Txt>
          <Txt muted style={{ textAlign: 'center' }}>Photographing what is in a container needs the camera.</Txt>
          <Button title={perm.canAskAgain ? 'Allow camera' : 'Open Settings'} variant="primary" onPress={() => (perm.canAskAgain ? requestPerm() : import('expo-linking').then((L) => L.openSettings()))} />
          <Button title="Close" onPress={onDone} />
        </View>
      );
    }
    return (
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <CameraView
          ref={cam}
          style={StyleSheet.absoluteFill}
          facing="back"
          active={visible}
          enableTorch={torch}
          selectedLens={closeUp.selectedLens}
          zoom={closeUp.zoom}
          onAvailableLensesChanged={(e) => {
            if (!e.lenses?.length) return;
            knownLenses = e.lenses;
            setLenses((was) => (was?.map((l) => l.deviceType).join() === e.lenses.map((l) => l.deviceType).join() ? was : e.lenses));
          }}
        />
        <View style={{ position: 'absolute', top: insets.top + 8, left: 0, right: 0, paddingHorizontal: space.lg }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flexShrink: 1, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 14, paddingVertical: 8, paddingHorizontal: 14 }}>
              <Txt size={11} color="#ddd">Photograph what is in</Txt>
              <Txt weight="700" color="#fff" numberOfLines={1}>{containerName}</Txt>
            </View>
            <IconButton name={torch ? 'flashlight' : 'flashlight-outline'} color="#fff" bg="rgba(0,0,0,0.4)" onPress={() => setTorch((v) => !v)} />
          </Row>
        </View>
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingBottom: insets.bottom + space.lg, paddingTop: space.md, paddingHorizontal: space.lg, gap: space.md, backgroundColor: 'rgba(0,0,0,0.45)' }}>
          <Txt size={14} color="#fff" style={{ textAlign: 'center' }} numberOfLines={2}>{burstLine({ sent: reading.sent, pending: reading.pending, created: reading.created, unread: reading.keptUnread })}</Txt>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ width: 96 }} />
            <Pressable onPress={() => void shoot()} accessibilityRole="button" accessibilityLabel="Take a photo" style={({ pressed }) => ({ width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
              <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="camera" size={26} color="#000" />
              </View>
            </Pressable>
            <Button title="Done" variant="primary" onPress={onDone} style={{ width: 96 }} />
          </Row>
        </View>
      </View>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onDone}>
      {visible ? body() : null}
    </Modal>
  );
}
