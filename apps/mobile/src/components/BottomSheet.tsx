import React from 'react';
import { Modal, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, space, useTheme } from '@/lib/theme';
import { KeyboardAvoid } from './KeyboardAvoid';
import { Row, Title, IconButton } from './ui';

/** Simple modal bottom sheet (no gesture library needed). */
export function BottomSheet({ visible, onClose, title, children, height, style, right }: { visible: boolean; onClose: () => void; title?: string; children: React.ReactNode; height?: number | `${number}%`; style?: StyleProp<ViewStyle>; right?: React.ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {/* not React Native's KeyboardAvoidingView: it animates with LayoutAnimation, which crashes with Reanimated (see KeyboardAvoid) */}
      <KeyboardAvoid>
        <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.overlay }} />
        <View style={[{ backgroundColor: t.bg, borderTopLeftRadius: radius.lg + 4, borderTopRightRadius: radius.lg + 4, paddingBottom: insets.bottom + space.md, maxHeight: '90%', height }, style]}>
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: t.border, marginTop: 8 }} />
          {(title || right) && (
            <Row style={{ justifyContent: 'space-between', paddingHorizontal: space.lg, paddingTop: space.md }}>
              <Title>{title ?? ''}</Title>
              <Row>
                {right}
                <IconButton name="close" onPress={onClose} />
              </Row>
            </Row>
          )}
          {children}
        </View>
      </KeyboardAvoid>
    </Modal>
  );
}
