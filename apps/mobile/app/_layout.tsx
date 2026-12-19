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
import { HomeButton } from '@/components/HomeButton';
import { Setup } from '@/components/Setup';
import { ToastHost } from '@/components/ToastHost';
import { useAppUpdate } from '@/hooks/useAppUpdate';
import { palette } from '@/lib/theme';
import { loadOfflineCopy, refreshOfflineCopy } from '@/store/offline';
import { loadPlace } from '@/store/place';
import { startReconnect } from '@/store/reconnect';
import { loadSettings, useSettings } from '@/store/settings';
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
  // a fresh install has no server yet: the set-up page stands in for the app until one has answered
  const hasServer = useSettings((x) => !!x.serverUrl);
  // a newer version of the app is fetched when the app comes back to the front, and offered once it is on the phone
  useAppUpdate();
  // not connected: the app answers from its own copy, and looks for the server again at intervals and
  // each time it comes back to the front (the network usually changes while it is in the background)
  useEffect(() => startReconnect(queryClient), []);
  useEffect(() => {
    // the copy of the catalogue is read after the settings: it belongs to the server they name
    Promise.all([loadSettings().then(loadOfflineCopy), loadPlace(AsyncStorage)])
      .catch(() => {})
      .finally(() => {
        setReady(true);
        SplashScreen.hideAsync().catch(() => {});
        // background refresh of server-side key status / defaults; failures are silent (offline, wrong URL)
        syncFromServer().catch(() => {});
        // and of the phone's own copy of the catalogue, for when the server cannot be reached
        void refreshOfflineCopy();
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
          {hasServer ? (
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
              {/* the photos kept with containers: the gallery, and one photo with what was added from it */}
              <Stack.Screen name="photos/index" options={{ title: 'Photos', headerBackTitle: 'Back' }} />
              <Stack.Screen name="photos/[id]" options={{ title: 'Photo', headerBackTitle: 'Back', headerRight: () => <HomeButton /> }} />
              <Stack.Screen name="lookup" options={{ title: 'Lookup', presentation: 'modal' }} />
              <Stack.Screen name="q/[code]" options={{ title: 'Opening…', headerShown: false }} />
            </Stack>
          ) : (
            <Setup />
          )}
          <ToastHost />
        </ThemeProvider>
      </PersistQueryClientProvider>
    </GestureHandlerRootView>
  );
}
