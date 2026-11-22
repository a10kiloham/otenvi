import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { baseUrl, findAddress } from '@/api/client';
import { ToastHost } from '@/components/ToastHost';
import { useAppUpdate } from '@/hooks/useAppUpdate';
import { useForeground } from '@/hooks/useForeground';
import { palette } from '@/lib/theme';
import { loadPlace } from '@/store/place';
import { loadSettings } from '@/store/settings';
import { syncFromServer } from '@/store/sync';

SplashScreen.preventAutoHideAsync().catch(() => {});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { gcTime: 1000 * 60 * 60 * 24, staleTime: 5_000, refetchOnWindowFocus: false, retry: 1 },
  },
});

const persister = createAsyncStoragePersister({ storage: AsyncStorage, key: 'inventory.query-cache.v1', throttleTime: 1000 });

export default function RootLayout() {
  const scheme = useColorScheme();
  const [ready, setReady] = useState(false);
  // a newer version of the app is fetched when the app comes back to the front, and offered once it is on the phone
  useAppUpdate();
  // the network usually changes while the app is in the background: find the address that works from here
  useForeground(() => {
    const before = baseUrl();
    void findAddress().then((url) => {
      // the page in front was loaded through the other address (or not at all): load it again through this one
      if (url && url !== before) void queryClient.invalidateQueries({ type: 'active' });
    });
  });
  useEffect(() => {
    Promise.all([loadSettings(), loadPlace(AsyncStorage)])
      .catch(() => {})
      .finally(() => {
        setReady(true);
        SplashScreen.hideAsync().catch(() => {});
        // background refresh of server-side key status / defaults; failures are silent (offline, wrong URL)
        syncFromServer().catch(() => {});
      });
  }, []);
  if (!ready) return null;
  const dark = scheme === 'dark';
  const p = dark ? palette.dark : palette.light;
  const navTheme = {
    ...(dark ? DarkTheme : DefaultTheme),
    colors: { ...(dark ? DarkTheme : DefaultTheme).colors, primary: p.accent, background: p.bg, card: p.card, text: p.text, border: p.border },
  };
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <PersistQueryClientProvider client={queryClient} persistOptions={{ persister, maxAge: 1000 * 60 * 60 * 24 * 7, dehydrateOptions: { shouldDehydrateQuery: (q) => q.state.status === 'success' && !String(q.queryKey[0]).startsWith('lookup') } }}>
        <ThemeProvider value={navTheme}>
          <StatusBar style={dark ? 'light' : 'dark'} />
          <Stack screenOptions={{ headerTintColor: p.text, headerStyle: { backgroundColor: p.card }, contentStyle: { backgroundColor: p.bg } }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="review" options={{ title: 'Review', presentation: 'modal' }} />
            <Stack.Screen name="manual" options={{ title: 'Add manually', presentation: 'modal' }} />
            <Stack.Screen name="guided/index" options={{ title: 'Category', presentation: 'modal' }} />
            <Stack.Screen name="guided/[categoryId]" options={{ title: 'Category' }} />
            <Stack.Screen name="picker/container" options={{ title: 'Choose container', presentation: 'modal' }} />
            <Stack.Screen name="picker/category" options={{ title: 'Choose category', presentation: 'modal' }} />
            {/* item and container pages draw their own back arrow (components/UpHeader): it goes up to the parent entry */}
            <Stack.Screen name="item/[id]/index" options={{ title: 'Item', headerBackVisible: false }} />
            <Stack.Screen name="item/[id]/edit" options={{ title: 'Edit item', presentation: 'modal' }} />
            {/* going up to a parent that is not already underneath replaces this page; `up` makes that slide like a back */}
            <Stack.Screen name="container/[id]/index" options={({ route }) => ({ title: 'Container', headerBackVisible: false, animationTypeForReplace: (route.params as { up?: string } | undefined)?.up ? 'pop' : 'push' })} />
            <Stack.Screen name="container/[id]/edit" options={{ title: 'Edit container', presentation: 'modal' }} />
            <Stack.Screen name="container/new" options={{ title: 'New container', presentation: 'modal' }} />
            <Stack.Screen name="lookup" options={{ title: 'Lookup', presentation: 'modal' }} />
            <Stack.Screen name="q/[code]" options={{ title: 'Opening…', headerShown: false }} />
          </Stack>
          <ToastHost />
        </ThemeProvider>
      </PersistQueryClientProvider>
    </GestureHandlerRootView>
  );
}
