/**
 * The home button in the bar at the top of a page: back to the top of the tree (the Places list),
 * however deep the page is and however it was reached.
 */
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable } from 'react-native';
import { useTheme } from '@/lib/theme';

export function HomeButton() {
  const t = useTheme();
  const router = useRouter();
  return (
    <Pressable onPress={() => router.dismissTo('/places')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Home: the list of places" style={({ pressed }) => ({ padding: 8, opacity: pressed ? 0.5 : 1 })}>
      <Ionicons name="home-outline" size={22} color={t.text} />
    </Pressable>
  );
}
