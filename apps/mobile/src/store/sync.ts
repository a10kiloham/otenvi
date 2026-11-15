/**
 * "Sync from server": pulls the server's settings (API key status, AI defaults, printers,
 * label sizes) into the app. Keys themselves never leave the server (the API only exposes
 * configured / last4); the app only needs to know which providers are usable and the defaults.
 */
import { AI_PROVIDERS, type AiProviderId } from '@inventory/shared';
import { endpoints } from '@/api/endpoints';
import { settingsStore, updateSettings, type ServerKeyStatus, type ServerSync } from './settings';

export interface SyncResult { sync: ServerSync; applied: string[] }

export async function syncFromServer(): Promise<SyncResult> {
  const s = settingsStore.get();
  const [settings, providers, printers, sizes] = await Promise.all([
    endpoints.settings(),
    endpoints.identifyProviders().catch(() => ({ configured: [] as string[] })),
    endpoints.printers().catch(() => []),
    endpoints.labelSizes().catch(() => []),
  ]);
  const val = (k: string) => settings.settings.find((x) => x.key === k)?.value ?? null;
  const keys: ServerKeyStatus[] = settings.settings
    .filter((x) => x.is_secret)
    .map((x) => ({ key: x.key, label: x.label ?? x.key, group: x.group ?? 'other', configured: !!x.configured, last4: x.last4 ?? null, needs_reentry: !!x.needs_reentry, updated_at: x.updated_at ?? null }));
  const isProvider = (p: unknown): p is AiProviderId => typeof p === 'string' && (AI_PROVIDERS as string[]).includes(p);
  const configuredFromApi = (providers.configured ?? []).filter(isProvider);
  const configuredFromKeys = ([['anthropic', 'anthropic_api_key'], ['google', 'google_ai_api_key'], ['openrouter', 'openrouter_api_key']] as const).filter(([, k]) => keys.find((x) => x.key === k)?.configured).map(([p]) => p);
  const configuredProviders: AiProviderId[] = configuredFromApi.length ? configuredFromApi : configuredFromKeys;
  const aiDefaultRaw = val('ai_default_provider');
  const aiDefaultProvider = isProvider(aiDefaultRaw) ? aiDefaultRaw : null;
  const defaultPrinter = printers.find((p) => p.is_default) ?? null;
  const sync: ServerSync = {
    at: new Date().toISOString(),
    serverUrl: s.serverUrl,
    keys,
    configuredProviders,
    aiDefaultProvider,
    aiModels: { anthropic: val('ai_anthropic_model'), google: val('ai_google_model'), openrouter: val('ai_openrouter_model') },
    defaultItemLabelSizeId: val('default_item_label_size_id'),
    defaultPrinterId: defaultPrinter?.id ?? null,
  };
  const applied: string[] = [];
  const patch: Parameters<typeof updateSettings>[0] = { serverSync: sync };
  // printer per label size from the server's per-size defaults (only fills gaps the user has not set)
  const bySize = { ...s.printerBySize };
  for (const z of sizes) if (z.default_printer_id && !bySize[z.id]) { bySize[z.id] = z.default_printer_id; applied.push(`${z.name} → ${printers.find((p) => p.id === z.default_printer_id)?.name ?? 'printer'}`); }
  patch.printerBySize = bySize;
  const auto = val('auto_print_on_save');
  if (auto !== null) { const v = auto === '1' || auto === 'true'; if (v !== s.autoPrintOnSave) { patch.autoPrintOnSave = v; applied.push(`auto-print ${v ? 'on' : 'off'}`); } }
  // if the chosen AI provider has no key on the server, fall back to the server default
  if (s.aiProvider && configuredProviders.length && !configuredProviders.includes(s.aiProvider)) { patch.aiProvider = null; applied.push('AI provider → server default'); }
  await updateSettings(patch);
  return { sync, applied };
}

/** Providers the Identify sheet should offer: configured ones, else all (unknown until synced). */
export function availableProviders(sync: ServerSync | null): AiProviderId[] {
  return sync?.configuredProviders.length ? sync.configuredProviders : [...AI_PROVIDERS];
}
