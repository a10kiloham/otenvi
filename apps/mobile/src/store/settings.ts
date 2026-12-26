/**
 * App settings persisted in SecureStore (server URL + optional key header) and AsyncStorage
 * (everything else). Loaded once at startup via `loadSettings()`.
 */
import type { AiProviderId } from '@inventory/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { addressKept } from '@/lib/address-kept';
import { createStore, useStore } from '@/lib/store';

/**
 * Where the guide to setting up a server is, shown on the first page of a fresh install
 * (`components/Setup.tsx`). Empty in a build whose publisher has no such page.
 */
export const SETUP_GUIDE_URL: string = (Constants.expoConfig?.extra?.setupGuideUrl as string | undefined) ?? '';

/**
 * Where the publisher's pages about the app are (`/privacy`, `/terms`, `/support`), linked from the first
 * page and from Settings → App. Empty in a build whose publisher has none.
 */
export const SITE_URL: string = ((Constants.expoConfig?.extra?.siteUrl as string | undefined) ?? '').replace(/\/+$/, '');

export interface Settings {
  /** the home address of the server ('' = none yet: the app shows the set-up page) */
  serverUrl: string;
  /** its address over Tailscale ('' = none); see `lib/server-address.ts` */
  tailscaleUrl: string;
  /** which of the two got the last request through (null: not known yet, the home one is tried first) */
  addressInUse: string | null;
  apiKey: string;
  /** printer id used when no per-size mapping matches */
  defaultPrinterId: string | null;
  /** label size id → printer id */
  printerBySize: Record<string, string>;
  /** override of the server's default_item_label_size_id; null = follow server */
  itemLabelSizeId: string | null;
  autoPrintOnSave: boolean;
  aiProvider: AiProviderId | null;
  torchDefault: boolean;
  haptics: boolean;
  /** last "Sync from server": key status + AI defaults, so the app knows what the server can do */
  serverSync: ServerSync | null;
  loaded: boolean;
}

export interface ServerKeyStatus {
  key: string;
  label: string;
  group: string;
  configured: boolean;
  last4: string | null;
  needs_reentry: boolean;
  updated_at: string | null;
}

export interface ServerSync {
  at: string;
  serverUrl: string;
  keys: ServerKeyStatus[];
  configuredProviders: AiProviderId[];
  aiDefaultProvider: AiProviderId | null;
  aiModels: Partial<Record<AiProviderId, string | null>>;
  defaultItemLabelSizeId: string | null;
  defaultPrinterId: string | null;
}

const SECURE_KEYS: Array<keyof Settings> = ['serverUrl', 'apiKey'];
const ASYNC_KEY = 'inventory.settings.v1';

export const settingsStore = createStore<Settings>({
  serverUrl: '',
  tailscaleUrl: '',
  addressInUse: null,
  apiKey: '',
  defaultPrinterId: null,
  printerBySize: {},
  itemLabelSizeId: null,
  autoPrintOnSave: false,
  aiProvider: null,
  torchDefault: false,
  haptics: true,
  serverSync: null,
  loaded: false,
});

export function useSettings<R = Settings>(selector?: (s: Settings) => R): R {
  return useStore(settingsStore, selector);
}

export async function loadSettings(): Promise<void> {
  const patch: Partial<Settings> = {};
  try {
    const url = await SecureStore.getItemAsync('inventory.serverUrl');
    if (url) patch.serverUrl = url;
    const key = await SecureStore.getItemAsync('inventory.apiKey');
    if (key) patch.apiKey = key;
  } catch {
    /* SecureStore unavailable (e.g. simulator without keychain) — keep defaults */
  }
  try {
    const raw = await AsyncStorage.getItem(ASYNC_KEY);
    if (raw) Object.assign(patch, JSON.parse(raw));
  } catch {
    /* ignore corrupt settings */
  }
  // The app once came with its maker's server built in and stored the address only when it was
  // changed. An install from then knows its server from what it kept about it; it is stored now.
  let found: string | null = null;
  if (!patch.serverUrl) {
    found = addressKept(patch);
    if (found) {
      patch.serverUrl = found;
      if (patch.tailscaleUrl === found) patch.tailscaleUrl = '';
    }
  }
  settingsStore.set({ ...patch, loaded: true });
  if (found) await updateSettings({ serverUrl: found });
}

export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  settingsStore.set(patch);
  const s = settingsStore.get();
  for (const k of SECURE_KEYS) {
    if (k in patch) {
      try {
        const v = String(s[k] ?? '');
        if (v) await SecureStore.setItemAsync(`inventory.${k}`, v);
        else await SecureStore.deleteItemAsync(`inventory.${k}`);
      } catch {
        /* ignore */
      }
    }
  }
  const { serverUrl: _u, apiKey: _k, loaded: _l, ...rest } = s;
  try {
    await AsyncStorage.setItem(ASYNC_KEY, JSON.stringify(rest));
  } catch {
    /* ignore */
  }
}

/** A typed address made whole; an empty one stays empty. */
export function normaliseServerUrl(input: string): string {
  let u = input.trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = (/^(localhost|\d+\.\d+\.\d+\.\d+)(:\d+)?$/.test(u) ? 'http://' : 'https://') + u;
  return u.replace(/\/+$/, '');
}
