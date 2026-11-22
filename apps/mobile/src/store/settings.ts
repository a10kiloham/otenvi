/**
 * App settings persisted in SecureStore (server URL + optional key header) and AsyncStorage
 * (everything else). Loaded once at startup via `loadSettings()`.
 */
import type { AiProviderId } from '@inventory/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { createStore, useStore } from '@/lib/store';

export const DEFAULT_SERVER_URL: string = (Constants.expoConfig?.extra?.defaultServerUrl as string | undefined) ?? 'https://otenvi.example.com';
/** The same server reached over Tailscale: used by itself whenever the home address does not get through. */
export const DEFAULT_TAILSCALE_URL: string = (Constants.expoConfig?.extra?.defaultTailscaleUrl as string | undefined) ?? 'https://host.example-tailnet.ts.net:4949';

export interface Settings {
  /** the home address of the server */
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
  serverUrl: DEFAULT_SERVER_URL,
  tailscaleUrl: DEFAULT_TAILSCALE_URL,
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
  settingsStore.set({ ...patch, loaded: true });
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

/** A typed address made whole; an empty one becomes `whenEmpty` (the home address has a default, the Tailscale one may be left out). */
export function normaliseServerUrl(input: string, whenEmpty: string = DEFAULT_SERVER_URL): string {
  let u = input.trim();
  if (!u) return whenEmpty;
  if (!/^https?:\/\//i.test(u)) u = (/^(localhost|\d+\.\d+\.\d+\.\d+)(:\d+)?$/.test(u) ? 'http://' : 'https://') + u;
  return u.replace(/\/+$/, '');
}
