/**
 * Keeps a screen's content (and its bottom button bar) above the keyboard. React Native's
 * KeyboardAvoidingView needs the exact offset of everything above it (navigation header, modal sheet
 * inset), and gets it wrong inside modals, which left bottom bars hidden behind the keyboard. This
 * measures where the view really ends on screen and pads by exactly the overlap, so it is correct in
 * tabs, pushed screens and modal sheets alike.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, LayoutAnimation, Platform, View, type KeyboardEvent, type StyleProp, type ViewStyle } from 'react-native';

export function KeyboardAvoid({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const ref = useRef<React.ComponentRef<typeof View>>(null);
  const kbTop = useRef<number | null>(null); // screen Y of the keyboard's top edge while it is shown
  const [pad, setPad] = useState(0);

  const apply = useCallback((animate: boolean) => {
    const top = kbTop.current;
    if (top === null) { if (animate) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut); setPad(0); return; }
    ref.current?.measureInWindow((_x: number, y: number, _w: number, h: number) => {
      const overlap = Math.max(0, Math.round(y + h - top));
      if (animate) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setPad(overlap);
    });
  }, []);

  useEffect(() => {
    const show = (e: KeyboardEvent) => { kbTop.current = e.endCoordinates.screenY; apply(true); };
    const hide = () => { kbTop.current = null; apply(true); };
    const subs = Platform.OS === 'ios'
      ? [Keyboard.addListener('keyboardWillShow', show), Keyboard.addListener('keyboardWillChangeFrame', show), Keyboard.addListener('keyboardWillHide', hide)]
      : [Keyboard.addListener('keyboardDidShow', show), Keyboard.addListener('keyboardDidHide', hide)];
    return () => subs.forEach((s) => s.remove());
  }, [apply]);

  // the view's own frame can move after the keyboard is already up (modal settling, rotation)
  return <View ref={ref} onLayout={() => { if (kbTop.current !== null) apply(false); }} style={[{ flex: 1 }, style, { paddingBottom: pad }]}>{children}</View>;
}
