/**
 * A list row that slides left to uncover a red Delete button. Built on React Native's own touch
 * handling and Animated (no native gesture module), so it behaves the same in every build.
 *
 *  - Only a clearly sideways drag starts a swipe; up/down still scrolls the list. While a swipe is in
 *    progress the parent is told (`onSwipeChange`) so it can switch its own scrolling off.
 *  - One row is open at a time; tapping an open row, or starting to scroll, closes it.
 *  - Lists that reuse row components pass `resetKey` (the row's id) so a reused row starts closed.
 *  - `disabled` switches the swipe off (a list in select mode): the row stays put and closes if open.
 */
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, Text, View } from 'react-native';
import { haptic } from '@/lib/haptics';
import { useTheme } from '@/lib/theme';

const ACTION_W = 88;

let closeOpenRow: (() => void) | null = null;
/** Close whichever row is swiped open (call when the list starts scrolling). */
export function closeSwipeRows() {
  closeOpenRow?.();
}

/** Scroll lock for the list that holds the rows: `<ScrollView scrollEnabled={scrollEnabled}>` + `onSwipeChange` on each row. */
export function useSwipeScrollLock(): { scrollEnabled: boolean; onSwipeChange: (active: boolean) => void } {
  const [active, setActive] = useState(false);
  return { scrollEnabled: !active, onSwipeChange: setActive };
}

export function SwipeRow({ children, onDelete, onSwipeChange, resetKey, label = 'Delete', bg, disabled }: { children: React.ReactNode; onDelete: () => void; onSwipeChange?: (active: boolean) => void; resetKey?: string; label?: string; /** colour behind the row's content; defaults to the card colour */ bg?: string; disabled?: boolean }) {
  const t = useTheme();
  const x = useRef(new Animated.Value(0)).current;
  const rest = useRef(0); // resting position: 0 (closed) or -ACTION_W (open)
  const cb = useRef({ onSwipeChange, onDelete });
  cb.current = { onSwipeChange, onDelete };

  const api = useMemo(() => {
    const settle = (to: number) => {
      rest.current = to;
      Animated.spring(x, { toValue: to, useNativeDriver: false, bounciness: 0, speed: 22 }).start();
    };
    const close = () => {
      if (closeOpenRow === close) closeOpenRow = null;
      settle(0);
    };
    const open = () => {
      if (closeOpenRow && closeOpenRow !== close) closeOpenRow();
      closeOpenRow = close;
      settle(-ACTION_W);
    };
    return { close, open };
  }, [x]);

  const pan = useMemo(
    () =>
      PanResponder.create({
        // an open row takes the touch itself, so a tap closes it instead of opening the item
        onStartShouldSetPanResponderCapture: () => rest.current !== 0,
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 2 && (g.dx < 0 || rest.current !== 0),
        onPanResponderGrant: () => { x.stopAnimation(); cb.current.onSwipeChange?.(true); },
        onPanResponderMove: (_e, g) => {
          const raw = rest.current + g.dx;
          // follow the finger to the button's width, then drag with resistance
          const v = raw < -ACTION_W ? -ACTION_W + (raw + ACTION_W) * 0.25 : Math.min(0, raw);
          x.setValue(v);
        },
        onPanResponderRelease: (_e, g) => {
          cb.current.onSwipeChange?.(false);
          const moved = Math.abs(g.dx) > 6 || Math.abs(g.dy) > 6;
          if (!moved || Math.abs(g.dy) > Math.abs(g.dx)) return api.close(); // a tap, or an up/down drag, on an open row
          const end = rest.current + g.dx;
          if (end < -ACTION_W * 0.5 || g.vx < -0.6) { if (rest.current === 0) haptic.select(); api.open(); } else api.close();
        },
        onPanResponderTerminate: () => { cb.current.onSwipeChange?.(false); api.close(); },
        onPanResponderTerminationRequest: () => false,
      }),
    [api, x],
  );

  // a reused row (recycling list) must not inherit the previous item's open state
  useEffect(() => {
    x.stopAnimation();
    x.setValue(0);
    rest.current = 0;
    return () => { if (closeOpenRow === api.close) closeOpenRow = null; };
  }, [resetKey, api, x]);

  useEffect(() => {
    if (!disabled) return;
    cb.current.onSwipeChange?.(false); // a swipe cut short by select mode must not leave the list locked
    api.close();
  }, [disabled, api]);

  // the red layer only exists once the row has moved, so nothing red can show through at rest
  const reveal = x.interpolate({ inputRange: [-1, 0], outputRange: [1, 0], extrapolate: 'clamp' });
  return (
    <View style={{ overflow: 'hidden' }}>
      <Animated.View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: t.danger, opacity: reveal, alignItems: 'flex-end' }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={() => { api.close(); cb.current.onDelete(); }}
          style={({ pressed }) => ({ width: ACTION_W, flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, opacity: pressed ? 0.7 : 1 })}
        >
          <Ionicons name="trash-outline" size={20} color="#fff" />
          <Text numberOfLines={1} style={{ color: '#fff', fontSize: 12, fontWeight: '600' }}>{label}</Text>
        </Pressable>
      </Animated.View>
      <Animated.View {...(disabled ? null : pan.panHandlers)} style={{ transform: [{ translateX: x }], backgroundColor: bg ?? t.card }}>
        {children}
      </Animated.View>
    </View>
  );
}
