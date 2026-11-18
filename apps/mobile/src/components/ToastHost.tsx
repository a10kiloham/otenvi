/**
 * The short messages at the bottom of the screen ("Saved", "Moved to Box B · Undo", errors).
 *
 * They have to be in front of whatever the person is looking at, which is not always the app's own
 * root view: an edit or add page is a sheet, and iOS draws a sheet as a separate layer on top of the
 * root. A message drawn in the root was hidden behind it, so a failed Save on a sheet looked as if
 * the button did nothing. On iOS the messages are therefore also drawn in a window-level overlay,
 * which is in front of sheets. The keyboard is in front of everything, so while it is up the
 * messages sit just above it.
 */
import React from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';
import { useKeyboardHeight } from '@/hooks/useKeyboardVisible';
import { radius, space, useTheme } from '@/lib/theme';
import { dismissToast, toastStore } from '@/lib/toast';
import { useStore } from '@/lib/store';
import { Txt } from './ui';

export function ToastHost() {
  const toasts = useStore(toastStore, (s) => s.toasts);
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const t = useTheme();
  if (toasts.length === 0) return null;
  const bottom = keyboard > 0 ? keyboard + 12 : insets.bottom + 70;
  const stack = (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom, alignItems: 'center', gap: 6 }}>
      {toasts.map((x) => (
        <Pressable
          key={x.id}
          onPress={() => dismissToast(x.id)}
          accessibilityRole={x.kind === 'error' ? 'alert' : undefined}
          style={{ backgroundColor: x.kind === 'error' ? t.danger : x.kind === 'success' ? t.success : t.dark ? '#2a303c' : '#1f2937', borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: space.md, maxWidth: '92%' }}
        >
          <Txt color="#fff" weight="500" style={{ flexShrink: 1 }}>{x.text}</Txt>
          {x.action ? (
            <Pressable onPress={() => { x.action?.onPress(); dismissToast(x.id); }} hitSlop={8}>
              <Txt color="#fcd34d" weight="700">{x.action.label}</Txt>
            </Pressable>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
  if (Platform.OS !== 'ios') return stack;
  // Both copies are in the same place, so on an ordinary page they look like one. The copy in the root
  // view is what there has always been: it stays, still tappable, in case the overlay is ever not
  // drawn. The overlay copy is the one that shows over a sheet; it lets touches through everywhere
  // except on a message itself, and is only there while a message is showing.
  return (
    <>
      <View pointerEvents="box-none" accessibilityElementsHidden style={StyleSheet.absoluteFill}>
        {stack}
      </View>
      <FullWindowOverlay unstable_accessibilityContainerViewIsModal={false}>{stack}</FullWindowOverlay>
    </>
  );
}
