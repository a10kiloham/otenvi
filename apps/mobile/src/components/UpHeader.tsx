/**
 * The header of a container or item page: what kind of thing this is in the middle, and on the left a
 * back arrow labelled with the parent's name ("‹ Top Shelf" on an item, "‹ Office" on a rack; one
 * line, cut when long). The arrow goes up to that parent even when the page was opened from search, a
 * scan or the tree. On the right, the
 * home button (back to the top of the tree) and, after it, the page's own button if it has one.
 */
import { Ionicons } from '@expo/vector-icons';
import { Stack, useNavigation, useRouter } from 'expo-router';
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { HomeButton } from '@/components/HomeButton';
import { useTheme } from '@/lib/theme';
import { upAction, type StackRoute, type UpTarget } from '@/lib/up';

export function UpHeader({ title, up, right }: { title?: string; up: UpTarget; right?: () => React.ReactNode }) {
  const t = useTheme();
  const router = useRouter();
  const navigation = useNavigation();

  const go = () => {
    if (!navigation.isFocused()) return; // a second tap while this page is already leaving
    const state = navigation.getState() as { index: number; routes: StackRoute[] } | undefined;
    const act = upAction(state?.routes ?? [], state?.index ?? 0, up);
    if (act.type === 'pop') {
      if (act.count === 1) router.back();
      else router.dismiss(act.count);
    } else if (act.type === 'replace') {
      router.replace({ pathname: '/container/[id]', params: { id: act.id, up: '1' } }); // `up` makes it slide like a back
    } else if (act.type === 'places') {
      router.dismissTo('/places');
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/places');
    }
  };

  return (
    <Stack.Screen
      options={{
        ...(title ? { title } : null),
        headerBackVisible: false,
        headerLeft: () => (
          <Pressable onPress={go} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Back to ${up.label}`} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 36, paddingRight: 5, opacity: pressed ? 0.5 : 1 })}>
            <Ionicons name="chevron-back" size={24} color={t.text} />
            <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: t.text, fontSize: 17, maxWidth: 120 }}>{up.label}</Text>
          </Pressable>
        ),
        headerRight: () => (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <HomeButton />
            {right ? right() : null}
          </View>
        ),
      }}
    />
  );
}
