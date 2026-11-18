/**
 * The one action at the right of the navigation bar on a form (Save, Create).
 *
 * Since iOS 26 the system draws its own glass capsule, with a shadow, behind every item in the
 * navigation bar. A button that brings its own colour sat on top of that capsule without matching
 * it: a coloured rounded rectangle inside a larger, rounder shadowed shape. The button is now
 * declared as a header item with the system background switched off (`hidesSharedBackground`), so
 * the only shape drawn is the button's own, and it is a capsule like the other controls in the bar.
 */
import React from 'react';
import { radius } from '@/lib/theme';
import { Button } from './ui';

export interface HeaderActionProps {
  title: string;
  onPress: () => void;
  loading?: boolean;
}

function HeaderButton({ title, onPress, loading }: HeaderActionProps) {
  return <Button title={title} small variant="primary" loading={loading} onPress={onPress} style={{ borderRadius: radius.pill, minHeight: 36, paddingHorizontal: 16 }} />;
}

/** Screen options that put the action in the navigation bar: `<Stack.Screen options={{ ...headerAction({ … }) }} />`. */
export function headerAction(props: HeaderActionProps) {
  const button = <HeaderButton {...props} />;
  return {
    headerRight: () => button, // where header items are not supported
    unstable_headerRightItems: () => [{ type: 'custom' as const, element: button, hidesSharedBackground: true }],
  };
}
