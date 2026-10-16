import React from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, space, useTheme } from '@/lib/theme';
import { dismissToast, toastStore } from '@/lib/toast';
import { useStore } from '@/lib/store';
import { Txt } from './ui';

export function ToastHost() {
  const toasts = useStore(toastStore, (s) => s.toasts);
  const insets = useSafeAreaInsets();
  const t = useTheme();
  if (toasts.length === 0) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + 70, alignItems: 'center', gap: 6 }}>
      {toasts.map((x) => (
        <Pressable
          key={x.id}
          onPress={() => dismissToast(x.id)}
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
}
