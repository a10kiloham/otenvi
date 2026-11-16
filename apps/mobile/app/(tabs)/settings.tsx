import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import * as Updates from 'expo-updates';
import React, { useState } from 'react';
import { ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorMessage } from '@/api/client';
import { endpoints } from '@/api/endpoints';
import { serverSetting, useItemLabelsEnabled, useLabelSizes, usePrinters, useServerSettings } from '@/api/queries';
import { Button, Card, Chip, Input, Row, Screen, Section, Title, Txt } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { space, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { DEFAULT_SERVER_URL, normaliseServerUrl, updateSettings, useSettings } from '@/store/settings';
import { syncFromServer } from '@/store/sync';

export default function SettingsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const s = useSettings();
  const [url, setUrl] = useState(s.serverUrl);
  const [key, setKey] = useState(s.apiKey);
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const doSync = async () => {
    setSyncing(true);
    try {
      const r = await syncFromServer();
      qc.invalidateQueries();
      const n = r.sync.keys.filter((k) => k.configured).length;
      toast(`Synced: ${n} key${n === 1 ? '' : 's'} configured on the server${r.applied.length ? ` · ${r.applied.join(', ')}` : ''}`, { kind: 'success' });
      haptic.success();
    } catch (e) {
      toast(`Sync failed: ${errorMessage(e)}`, { kind: 'error' });
      haptic.error();
    } finally {
      setSyncing(false);
    }
  };
  const [health, setHealth] = useState<string | null>(null);
  const printers = usePrinters();
  const sizes = useLabelSizes();
  const server = useServerSettings();

  const applyServer = async () => {
    const u = normaliseServerUrl(url);
    setUrl(u);
    await updateSettings({ serverUrl: u, apiKey: key.trim() });
    qc.clear();
    setTesting(true);
    setHealth(null);
    try {
      const h = await endpoints.health();
      setHealth(`OK · v${h.version} · ${h.counts.items} items, ${h.counts.containers} containers`);
      haptic.success();
      qc.invalidateQueries();
    } catch (e) {
      setHealth(`Failed: ${errorMessage(e)}`);
      haptic.error();
    } finally {
      setTesting(false);
    }
  };

  const clearCache = async () => {
    qc.clear();
    await AsyncStorage.removeItem('inventory.query-cache.v1');
    toast('Cache cleared', { kind: 'success' });
  };

  const checkUpdate = async () => {
    try {
      if (!Updates.isEnabled) return toast('Updates are disabled in this build (dev client / Expo Go)');
      const r = await Updates.checkForUpdateAsync();
      if (!r.isAvailable) return toast('App is up to date');
      await Updates.fetchUpdateAsync();
      toast('Update downloaded — restarting', { kind: 'success' });
      await Updates.reloadAsync();
    } catch (e) {
      toast(errorMessage(e), { kind: 'error' });
    }
  };

  const version = `${Constants.expoConfig?.version ?? '?'} (${Updates.runtimeVersion ?? 'dev'}${Updates.updateId ? ` · ${Updates.updateId.slice(0, 8)}` : ''})`;
  const serverDefaultSize = serverSetting(server.data, 'default_item_label_size_id');
  const itemLabels = useItemLabelsEnabled();
  // one row per physical media: 4x6 and 4x6 landscape share a roll, so one printer choice covers both
  const mediaRows = (sizes.data ?? []).filter((sz, i, arr) => arr.findIndex((o) => o.width_dots === sz.width_dots && o.height_dots === sz.height_dots) === i);
  const sameMediaIds = (sz: { width_dots: number; height_dots: number }) => (sizes.data ?? []).filter((o) => o.width_dots === sz.width_dots && o.height_dots === sz.height_dots).map((o) => o.id);
  const setPrinterForMedia = (sz: { width_dots: number; height_dots: number }, printerId: string | null) => {
    const m = { ...s.printerBySize };
    for (const id of sameMediaIds(sz)) { if (printerId) m[id] = printerId; else delete m[id]; }
    updateSettings({ printerBySize: m });
  };

  return (
    <Screen padded={false} style={{ paddingTop: insets.top }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: 48 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        <Title large>Settings</Title>

        <Section title="Server">
          <Card style={{ gap: space.sm }}>
            <Input value={url} onChangeText={setUrl} placeholder={DEFAULT_SERVER_URL} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
            <Input value={key} onChangeText={setKey} placeholder="X-Inventory-Key (optional, set by the proxy)" autoCapitalize="none" autoCorrect={false} secureTextEntry />
            <Row>
              <Button title="Save & test" icon="pulse-outline" variant="primary" loading={testing} onPress={applyServer} style={{ flex: 1 }} />
              <Button title="Use default" onPress={() => setUrl(DEFAULT_SERVER_URL)} />
            </Row>
            {health ? <Txt size={13} color={health.startsWith('OK') ? t.success : t.danger}>{health}</Txt> : null}
            <Txt muted size={12}>LAN example: http://192.168.1.10:4949</Txt>
          </Card>
        </Section>

        <Section title="Printing">
          <Card style={{ gap: space.md }}>
            <View>
              <Txt size={13} weight="600" muted style={{ marginBottom: 6 }}>Default printer</Txt>
              <Row style={{ flexWrap: 'wrap' }}>
                <Chip small label="Server default" selected={s.defaultPrinterId === null} onPress={() => updateSettings({ defaultPrinterId: null })} />
                {(printers.data ?? []).map((p) => (
                  <Chip key={p.id} small label={p.name} selected={s.defaultPrinterId === p.id} onPress={() => updateSettings({ defaultPrinterId: p.id })} />
                ))}
              </Row>
              {printers.error ? <Txt size={12} color={t.danger}>{errorMessage(printers.error)}</Txt> : null}
            </View>
            <View>
              <Txt size={13} weight="600" muted style={{ marginBottom: 6 }}>Printer per media</Txt>
              <Txt muted size={12} style={{ marginBottom: 6 }}>Labels go on containers: 4x6 (portrait or landscape, same roll) and 3x3. "auto" lets the server pick the printer whose loaded media matches.</Txt>
              {mediaRows.map((sz) => (
                <Row key={sz.id} style={{ marginBottom: 6 }}>
                  <Txt size={13} style={{ width: 56 }}>{sz.name.replace(/ landscape$/, '')}</Txt>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    <Chip small label="auto" selected={!s.printerBySize[sz.id]} onPress={() => setPrinterForMedia(sz, null)} />
                    {(printers.data ?? []).map((p) => (
                      <Chip key={p.id} small label={p.name.replace(/\s*\(.*\)$/, '')} selected={s.printerBySize[sz.id] === p.id} onPress={() => setPrinterForMedia(sz, p.id)} />
                    ))}
                  </ScrollView>
                </Row>
              ))}
            </View>
            {itemLabels ? (
              <View>
                <Txt size={13} weight="600" muted style={{ marginBottom: 6 }}>Item label size {serverDefaultSize ? `(server default ${serverDefaultSize.replace('ls_', '')})` : ''}</Txt>
                <Row style={{ flexWrap: 'wrap' }}>
                  <Chip small label="Follow server" selected={s.itemLabelSizeId === null} onPress={() => updateSettings({ itemLabelSizeId: null })} />
                  {(sizes.data ?? []).filter((z) => z.variant === 'item' || z.variant === 'compartment').map((z) => (
                    <Chip key={z.id} small label={z.name} selected={s.itemLabelSizeId === z.id} onPress={() => updateSettings({ itemLabelSizeId: z.id })} />
                  ))}
                </Row>
              </View>
            ) : (
              <Txt muted size={12}>Item labels are off (server setting "Offer item labels"); only containers get labels.</Txt>
            )}
            {itemLabels ? (
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt>Auto-print label on save</Txt>
                <Switch value={s.autoPrintOnSave} onValueChange={(v) => updateSettings({ autoPrintOnSave: v })} trackColor={{ true: t.accent }} />
              </Row>
            ) : null}
          </Card>
        </Section>

        <Section title="AI & camera">
          <Card style={{ gap: space.md }}>
            <View>
              <Txt size={13} weight="600" muted style={{ marginBottom: 6 }}>Photo identification provider</Txt>
              <Row style={{ flexWrap: 'wrap' }}>
                <Chip small label="Server default" selected={s.aiProvider === null} onPress={() => updateSettings({ aiProvider: null })} />
                <Chip small label="Claude" selected={s.aiProvider === 'anthropic'} onPress={() => updateSettings({ aiProvider: 'anthropic' })} />
                <Chip small label="Gemini" selected={s.aiProvider === 'google'} onPress={() => updateSettings({ aiProvider: 'google' })} />
                <Chip small label="OpenRouter" selected={s.aiProvider === 'openrouter'} onPress={() => updateSettings({ aiProvider: 'openrouter' })} />
              </Row>
            </View>
            <Row style={{ justifyContent: 'space-between' }}>
              <Txt>Torch on by default</Txt>
              <Switch value={s.torchDefault} onValueChange={(v) => updateSettings({ torchDefault: v })} trackColor={{ true: t.accent }} />
            </Row>
            <Row style={{ justifyContent: 'space-between' }}>
              <Txt>Haptics</Txt>
              <Switch value={s.haptics} onValueChange={(v) => updateSettings({ haptics: v })} trackColor={{ true: t.accent }} />
            </Row>
          </Card>
        </Section>

        <Section title="API keys (server)">
          <Card style={{ gap: space.sm }}>
            <Txt muted size={12}>Keys live on the server and never leave it. Syncing pulls their status, the default AI provider and printer defaults into this app.</Txt>
            {(s.serverSync?.keys ?? []).filter((k) => k.group === 'ai' || k.group === 'suppliers').map((k) => (
              <Row key={k.key} style={{ justifyContent: 'space-between' }}>
                <Txt size={13} numberOfLines={1}>{k.label}</Txt>
                <Txt mono size={12} style={{ flexShrink: 0 }} color={k.needs_reentry ? t.danger : k.configured ? t.success : t.muted}>
                  {k.needs_reentry ? 'needs re-entry' : k.configured ? `••••${k.last4 ?? ''}` : 'not set'}
                </Txt>
              </Row>
            ))}
            {s.serverSync ? (
              <Txt muted size={12}>
                AI default: {s.serverSync.aiDefaultProvider === 'google' ? `Gemini (${s.serverSync.aiModels.google ?? '?'})` : s.serverSync.aiDefaultProvider === 'openrouter' ? `OpenRouter (${s.serverSync.aiModels.openrouter ?? '?'})` : `Claude (${s.serverSync.aiModels.anthropic ?? '?'})`} · synced {new Date(s.serverSync.at).toLocaleString()}
              </Txt>
            ) : (
              <Txt muted size={12}>Not synced yet.</Txt>
            )}
            <Row>
              <Button title="Sync from server" icon="sync-outline" variant="primary" small loading={syncing} onPress={doSync} style={{ flex: 1 }} />
              <Button title="Edit keys (web)" icon="open-outline" small onPress={() => Linking.openURL(`${s.serverUrl}/settings/keys`)} style={{ flex: 1 }} />
            </Row>
          </Card>
        </Section>

        <Section title="App">
          <Card style={{ gap: space.sm }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Txt muted>Version</Txt>
              <Txt mono size={12} numberOfLines={1}>{version}</Txt>
            </Row>
            <Row style={{ justifyContent: 'space-between' }}>
              <Txt muted>Channel</Txt>
              <Txt mono size={12}>{Updates.channel ?? 'development'}</Txt>
            </Row>
            <Row>
              <Button title="Check for update" icon="cloud-download-outline" small onPress={checkUpdate} style={{ flex: 1 }} />
              <Button title="Clear cache" icon="trash-outline" small onPress={clearCache} style={{ flex: 1 }} />
            </Row>
            <Txt muted size={12}>Scanning a label with the iPhone camera opens this app.</Txt>
          </Card>
        </Section>
      </ScrollView>
    </Screen>
  );
}
