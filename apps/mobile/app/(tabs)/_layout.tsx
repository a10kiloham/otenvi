import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router/js-tabs';
import React from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '@/lib/theme';

export default function TabLayout() {
  const t = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.accent,
        tabBarInactiveTintColor: t.muted,
        tabBarStyle: { backgroundColor: t.card, borderTopColor: t.border },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="places" options={{ title: 'Places', tabBarIcon: ({ color, size }) => <Ionicons name="file-tray-stacked-outline" size={size} color={color as string} /> }} />
      <Tabs.Screen name="scan" options={{ title: 'Scan', tabBarIcon: ({ color, size }) => <Ionicons name="scan-outline" size={size} color={color as string} /> }} />
      <Tabs.Screen
        name="add"
        options={{
          title: 'Add',
          tabBarLabel: () => null,
          tabBarIcon: () => null,
          tabBarButton: (props) => (
            <Pressable
              onPress={props.onPress}
              onLongPress={props.onLongPress}
              accessibilityLabel="Add item"
              accessibilityRole="button"
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
            >
              <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center', marginTop: -22, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 6, borderWidth: 3, borderColor: t.card }}>
                <Ionicons name="add" size={34} color={t.accentText} />
              </View>
            </Pressable>
          ),
        }}
      />
      <Tabs.Screen name="find" options={{ title: 'Find', tabBarIcon: ({ color, size }) => <Ionicons name="search" size={size} color={color as string} /> }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarIcon: ({ color, size }) => <Ionicons name="settings-outline" size={size} color={color as string} /> }} />
      <Tabs.Screen name="index" options={{ href: null }} />
    </Tabs>
  );
}
