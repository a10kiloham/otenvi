/**
 * Keeps a screen's content (and its bottom button bar) above the keyboard. React Native's
 * KeyboardAvoidingView needs the exact offset of everything above it (navigation header, modal sheet
 * inset), and gets it wrong inside modals, which left bottom bars hidden behind the keyboard. This
 * measures where the view really ends on screen and pads by exactly the overlap, so it is correct in
 * tabs, pushed screens and modal sheets alike.
 *
 * The padding changes in one step, on purpose. It must never be animated with React Native's
 * `LayoutAnimation` (which the stock KeyboardAvoidingView also uses): that animation holds back and
 * reorders the removal of views, Reanimated 4.7's view tracking assumes they arrive exactly as React
 * issued them, and the two together crashed the app (EXC_BAD_ACCESS in
 * `LayoutAnimationsProxy::updateLightNodeProps`, TestFlight crash reports of 16 and 18 Nov 2026).
 * A `configureNext` whose padding turned out unchanged also stayed armed and animated whatever was
 * drawn next: a message disappearing, a sheet closing. See docs/decisions-mobile.md.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, View, type KeyboardEvent, type StyleProp, type ViewStyle } from 'react-native';

export function KeyboardAvoid({ children, style, fill = true }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; /** take all the room there is (a whole screen or sheet); false for a strip that sizes to its content */ fill?: boolean }) {
  const ref = useRef<React.ComponentRef<typeof View>>(null);
  const kbTop = useRef<number | null>(null); // screen Y of the keyboard's top edge while it is shown
  const [pad, setPad] = useState(0);

  const apply = useCallback(() => {
    const top = kbTop.current;
    if (top === null) { setPad(0); return; }
    ref.current?.measureInWindow((_x: number, y: number, _w: number, h: number) => setPad(Math.max(0, Math.round(y + h - top))));
  }, []);

  useEffect(() => {
    const show = (e: KeyboardEvent) => { kbTop.current = e.endCoordinates.screenY; apply(); };
    const hide = () => { kbTop.current = null; apply(); };
    const subs = Platform.OS === 'ios'
      ? [Keyboard.addListener('keyboardWillShow', show), Keyboard.addListener('keyboardWillChangeFrame', show), Keyboard.addListener('keyboardWillHide', hide)]
      : [Keyboard.addListener('keyboardDidShow', show), Keyboard.addListener('keyboardDidHide', hide)];
    // a sheet can open while the keyboard is already up: no event will come, so ask where it is
    const now = Keyboard.metrics?.();
    if (now && now.height > 0) { kbTop.current = now.screenY; apply(); }
    return () => subs.forEach((s) => s.remove());
  }, [apply]);

  // the view's own frame can move after the keyboard is already up (modal settling, rotation)
  return <View ref={ref} onLayout={() => { if (kbTop.current !== null) apply(); }} style={[fill && { flex: 1 }, style, { paddingBottom: pad }]}>{children}</View>;
}
