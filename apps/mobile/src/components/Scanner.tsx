import { CameraView, useCameraPermissions, type BarcodeScanningResult, type BarcodeType } from 'expo-camera';
import React, { forwardRef, useCallback, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { space, useTheme } from '@/lib/theme';
import { Button, Txt } from './ui';

export const BARCODE_TYPES: BarcodeType[] = ['qr', 'datamatrix', 'code128', 'code39', 'ean13', 'ean8', 'upc_a', 'pdf417', 'aztec'];

export interface ScannerProps {
  active: boolean;
  torch: boolean;
  onScan: (data: string, type: string) => void;
  /** same payload is ignored for this long (ms) */
  repeatMs?: number;
  children?: React.ReactNode;
}

/** Full-bleed camera with barcode detection, permission prompt and repeat suppression. */
export const Scanner = forwardRef<CameraView, ScannerProps>(function Scanner({ active, torch, onScan, repeatMs = 2500, children }, ref) {
  const t = useTheme();
  const [perm, requestPerm] = useCameraPermissions();
  const last = useRef<{ data: string; at: number }>({ data: '', at: 0 });

  const handle = useCallback(
    (r: BarcodeScanningResult) => {
      if (!active) return;
      const now = Date.now();
      if (r.data === last.current.data && now - last.current.at < repeatMs) return;
      last.current = { data: r.data, at: now };
      onScan(r.data, r.type);
    },
    [active, onScan, repeatMs],
  );

  if (!perm) return <View style={{ flex: 1, backgroundColor: '#000' }} />;
  if (!perm.granted) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.md }}>
        <Txt weight="600" size={18}>Camera access needed</Txt>
        <Txt muted style={{ textAlign: 'center' }}>Scanning labels and bag barcodes needs the camera.</Txt>
        <Button title={perm.canAskAgain ? 'Allow camera' : 'Open Settings'} variant="primary" onPress={() => (perm.canAskAgain ? requestPerm() : import('expo-linking').then((L) => L.openSettings()))} />
      </View>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView
        ref={ref}
        style={StyleSheet.absoluteFill}
        facing="back"
        active={active}
        enableTorch={torch}
        animateShutter={false}
        barcodeScannerSettings={{ barcodeTypes: BARCODE_TYPES }}
        onBarcodeScanned={active ? handle : undefined}
      />
      {children}
    </View>
  );
});
