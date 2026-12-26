/**
 * Settings, in the order they are used: printing, AI and camera, the photos kept with containers, the
 * offline copy, then the things set once: the server's address (one row saying where the app is
 * connected; tap it for the form), the keys held on the server (only those that are set are listed)
 * and the app itself.
 */
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import * as Updates from 'expo-updates';
import React, { useState } from 'react';
import { ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { baseUrl, errorMessage, probeAddress, type Probe } from '@/api/client';
import { serverSetting, useItemLabelsEnabled, useKeptPhotos, useLabelSizes, usePrinters, useServerSettings } from '@/api/queries';
import { OfflineCard } from '@/components/OfflineCard';
import { Button, Card, Cell, Chip, Group, IconTile, Input, Row, Screen, Section, Title, Txt } from '@/components/ui';
import { restartIntoUpdate, usePendingUpdate } from '@/hooks/useAppUpdate';
import { keptText } from '@/lib/contents-photo';
import { haptic } from '@/lib/haptics';
import { addressName, serverLine } from '@/lib/server-address';
import { space, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { clearOfflineCopy, refreshOfflineCopy } from '@/store/offline';
import { checkNow, useReconnect } from '@/store/reconnect';
import { normaliseServerUrl, SITE_URL, updateSettings, useSettings } from '@/store/settings';
import { syncFromServer } from '@/store/sync';

export default function SettingsScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const router = useRouter();
  const keptPhotos = useKeptPhotos();
  const s = useSettings();
  const [url, setUrl] = useState(s.serverUrl);
  const [tsUrl, setTsUrl] = useState(s.tailscaleUrl);
  const [key, setKey] = useState(s.apiKey);
  const updateWaiting = usePendingUpdate();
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
  const [health, setHealth] = useState<Array<{ ok: boolean; text: string }> | null>(null);
  const printers = usePrinters();
  const sizes = useLabelSizes();
  const server = useServerSettings();

  // Save both addresses, then ask each one whether the server is there and use the first that answers.
  const applyServer = async () => {
    const u = normaliseServerUrl(url);
    if (!u) return toast('Enter the address of your server', { kind: 'error' });
    const ts = normaliseServerUrl(tsUrl);
    setUrl(u);
    setTsUrl(ts);
    const otherServer = u !== s.serverUrl;
    await updateSettings({ serverUrl: u, tailscaleUrl: ts === u ? '' : ts, addressInUse: null, apiKey: key.trim() });
    qc.clear();
    if (otherServer) await clearOfflineCopy(); // the saved copy is of the server the address named before
    setTesting(true);
    setHealth(null);
    try {
      const said = (name: string, r: Probe, whenSilent: string) => ({
        ok: r.ok,
        text: `${name}: ${r.ok ? `OK · v${r.version} · ${r.items} items, ${r.containers} containers` : r.failure === 'signin' ? 'asks for a sign-in (the phone is not on the home network)' : whenSilent}`,
      });
      const home = await probeAddress(u);
      const away = ts && ts !== u ? await probeAddress(ts) : null;
      const using = home.ok ? u : away?.ok ? ts : null;
      if (using) await updateSettings({ addressInUse: using });
      setHealth([said('Home address', home, 'no answer'), ...(away ? [said('Tailscale address', away, 'no answer (is Tailscale switched on?)')] : [])]);
      // the app may have been not connected until now: let it find out, then fetch the copy of the catalogue
      if (using) { haptic.success(); qc.invalidateQueries(); void checkNow().then(() => refreshOfflineCopy()); } else haptic.error();
    } finally {
      setTesting(false);
    }
  };
  const inUse = addressName({ home: s.serverUrl, tailscale: s.tailscaleUrl }, s.addressInUse);
  const offline = useReconnect((x) => x.offline);
  // the address is set once: its form stays folded away unless there is something to put right
  const [serverOpen, setServerOpen] = useState(() => offline || !s.serverUrl);
  // only the keys that are set (or must be typed again) are listed; the rest are one line
  const keyRows = (s.serverSync?.keys ?? []).filter((k) => k.group === 'ai' || k.group === 'suppliers');
  const setKeys = keyRows.filter((k) => k.configured || k.needs_reentry);
  const unsetKeys = keyRows.length - setKeys.length;
  const keysLine = !keyRows.length ? null : !setKeys.length ? 'No keys are set on the server.' : unsetKeys ? `${unsetKeys} other${unsetKeys === 1 ? '' : 's'} not set` : null;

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

        <Section title="Printing">
          <Card style={{ gap: space.md }}>
            <View>
              <Txt size={13} weight="600" muted style={{ marginBottom: 6 }}>Printer</Txt>
              <Row style={{ flexWrap: 'wrap' }}>
                <Chip small label="Automatic" selected={s.defaultPrinterId === null} onPress={() => updateSettings({ defaultPrinterId: null })} />
                {(printers.data ?? []).map((p) => (
                  <Chip key={p.id} small label={p.name} selected={s.defaultPrinterId === p.id} onPress={() => updateSettings({ defaultPrinterId: p.id })} />
                ))}
              </Row>
              <Txt muted size={12} style={{ marginTop: 6 }}>Automatic sends each label to the printer that has its roll loaded.</Txt>
              {printers.error ? <Txt size={12} color={t.danger}>{errorMessage(printers.error)}</Txt> : null}
            </View>
            <View>
              <Txt size={13} weight="600" muted style={{ marginBottom: 6 }}>A fixed printer for one roll</Txt>
              <Txt muted size={12} style={{ marginBottom: 6 }}>Only if labels on one roll must always go to the same printer.</Txt>
              {mediaRows.map((sz) => (
                <Row key={sz.id} style={{ marginBottom: 6 }}>
                  <Txt size={13} style={{ width: 56 }}>{sz.name.replace(/ landscape$/, '')}</Txt>
                  <ScrollView horizontal bounces={false} alwaysBounceVertical={false} overScrollMode="never" directionalLockEnabled showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    <Chip small label="Not fixed" selected={!s.printerBySize[sz.id]} onPress={() => setPrinterForMedia(sz, null)} />
                    {(printers.data ?? []).map((p) => (
                      <Chip key={p.id} small label={p.name.replace(/\s*\(.*\)$/, '')} selected={s.printerBySize[sz.id] === p.id} onPress={() => setPrinterForMedia(sz, p.id)} />
                    ))}
                  </ScrollView>
                </Row>
              ))}
            </View>
            {itemLabels ? (
              <View>
                <Txt size={13} weight="600" muted style={{ marginBottom: 6 }}>Size of an item label</Txt>
                <Row style={{ flexWrap: 'wrap' }}>
                  <Chip small label={serverDefaultSize ? `As on the server (${serverDefaultSize.replace('ls_', '')})` : 'As on the server'} selected={s.itemLabelSizeId === null} onPress={() => updateSettings({ itemLabelSizeId: null })} />
                  {(sizes.data ?? []).filter((z) => z.variant === 'item' || z.variant === 'compartment').map((z) => (
                    <Chip key={z.id} small label={z.name} selected={s.itemLabelSizeId === z.id} onPress={() => updateSettings({ itemLabelSizeId: z.id })} />
                  ))}
                </Row>
              </View>
            ) : (
              <Txt muted size={12}>Only containers get labels. Labels for single items are switched on in the server's settings, under Labels.</Txt>
            )}
            {itemLabels ? (
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt>Print a label when an item is saved</Txt>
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
            <Txt muted size={12}>A photo you ask to have read goes to your server, which sends it to this provider with the key saved on the server.</Txt>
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

        {/* every photo kept with a container, for looking through and clearing out */}
        <Section title="Photos">
          <Group>
            <Cell title="Photos of containers" subtitle={keptPhotos.data?.length ? keptText(keptPhotos.data) : 'Every photo kept with a container'} left={<IconTile name="images-outline" tone="muted" />} onPress={() => router.push('/photos')} />
          </Group>
        </Section>

        <Section title="Offline">
          <OfflineCard />
        </Section>

        <Section title="Server">
          <Group>
            <Cell
              title="Address"
              subtitle={serverLine({ home: s.serverUrl, tailscale: s.tailscaleUrl }, s.addressInUse, offline)}
              left={<IconTile name="server-outline" tone="muted" />}
              right={<Ionicons name={serverOpen ? 'chevron-up' : 'chevron-down'} size={16} color={t.muted} />}
              chevron={false}
              onPress={() => setServerOpen((o) => !o)}
            />
          </Group>
          {serverOpen ? (
          <Card style={{ gap: space.sm, marginTop: space.sm }}>
            <Txt size={13} weight="600" muted>Home address</Txt>
            <Input value={url} onChangeText={setUrl} placeholder="inventory.example.com" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
            <Txt size={13} weight="600" muted>Tailscale address (for when you are out)</Txt>
            <Input value={tsUrl} onChangeText={setTsUrl} placeholder="None" autoCapitalize="none" autoCorrect={false} keyboardType="url" />
            <Input value={key} onChangeText={setKey} placeholder="Access key (only if your proxy asks for one)" autoCapitalize="none" autoCorrect={false} secureTextEntry />
            <Button title="Save & test" icon="pulse-outline" variant="primary" loading={testing} onPress={applyServer} />
            {(health ?? []).map((h) => <Txt key={h.text} size={13} color={h.ok ? t.success : t.danger}>{h.text}</Txt>)}
            <Txt muted size={12}>
              {inUse && !offline ? `Connected through the ${inUse === 'home' ? 'home' : 'Tailscale'} address. ` : ''}The app uses whichever address answers and changes over by itself. Away from home, switch Tailscale on.
            </Txt>
          </Card>
          ) : null}
        </Section>

        <Section title="API keys (server)">
          <Card style={{ gap: space.sm }}>
            <Txt muted size={12}>Keys live on the server and never leave it. Syncing pulls their status, the default AI provider and printer defaults into this app.</Txt>
            {setKeys.map((k) => (
              <Row key={k.key} style={{ justifyContent: 'space-between' }}>
                <Txt size={13} numberOfLines={1}>{k.label}</Txt>
                <Txt mono size={12} style={{ flexShrink: 0 }} color={k.needs_reentry ? t.danger : k.configured ? t.success : t.muted}>
                  {k.needs_reentry ? 'needs re-entry' : k.configured ? `••••${k.last4 ?? ''}` : 'not set'}
                </Txt>
              </Row>
            ))}
            {keysLine ? <Txt muted size={13}>{keysLine}</Txt> : null}
            {s.serverSync ? (
              <Txt muted size={12}>
                AI default: {s.serverSync.aiDefaultProvider === 'google' ? `Gemini (${s.serverSync.aiModels.google ?? '?'})` : s.serverSync.aiDefaultProvider === 'openrouter' ? `OpenRouter (${s.serverSync.aiModels.openrouter ?? '?'})` : `Claude (${s.serverSync.aiModels.anthropic ?? '?'})`} · synced {new Date(s.serverSync.at).toLocaleString()}
              </Txt>
            ) : (
              <Txt muted size={12}>Not synced yet.</Txt>
            )}
            <Row>
              <Button title="Sync from server" icon="sync-outline" variant="primary" small loading={syncing} onPress={doSync} style={{ flex: 1 }} />
              <Button title="Edit keys (web)" icon="open-outline" small onPress={() => Linking.openURL(`${baseUrl()}/settings/keys`)} style={{ flex: 1 }} />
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
              {updateWaiting ? (
                <Button title="Restart to update" icon="refresh-outline" variant="primary" small onPress={restartIntoUpdate} style={{ flex: 1 }} />
              ) : (
                <Button title="Check for update" icon="cloud-download-outline" small onPress={checkUpdate} style={{ flex: 1 }} />
              )}
              <Button title="Clear cache" icon="trash-outline" small onPress={clearCache} style={{ flex: 1 }} />
            </Row>
            <Txt muted size={12}>{updateWaiting ? 'A newer version has been downloaded and is used after a restart.' : 'The app looks for a newer version by itself each time it is opened.'}</Txt>
          </Card>
          {SITE_URL ? (
            <Group style={{ marginTop: space.md }}>
              <Cell title="Privacy policy" subtitle="What the app keeps and what it sends" left={<IconTile name="lock-closed-outline" tone="muted" />} onPress={() => void Linking.openURL(`${SITE_URL}/privacy`)} />
              <Cell title="Help" subtitle="Connecting, common problems, contact" left={<IconTile name="help-circle-outline" tone="muted" />} onPress={() => void Linking.openURL(`${SITE_URL}/support`)} />
              <Cell title="Terms of use" left={<IconTile name="document-text-outline" tone="muted" />} onPress={() => void Linking.openURL(`${SITE_URL}/terms`)} />
            </Group>
          ) : null}
        </Section>
      </ScrollView>
    </Screen>
  );
}
