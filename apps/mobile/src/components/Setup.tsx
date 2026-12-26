/**
 * The first page of a fresh install: the app has no catalogue of its own and has to be told where
 * the person's server is. Shown by the root layout for as long as no address is stored; once a
 * server has answered, the address is kept and the app proper takes its place.
 */
import { useQueryClient } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import React, { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { probeAddress } from '@/api/client';
import { KeyboardAvoid } from '@/components/KeyboardAvoid';
import { Button, Card, IconTile, Input, LinkButton, Row, Screen, Title, Txt } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { setupFailureText, setupFoundText } from '@/lib/setup';
import { space, useTheme } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { refreshOfflineCopy } from '@/store/offline';
import { normaliseServerUrl, SETUP_GUIDE_URL, SITE_URL, updateSettings } from '@/store/settings';
import { syncFromServer } from '@/store/sync';

export function Setup() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const connect = async () => {
    const u = normaliseServerUrl(url);
    if (!u) return setProblem('Enter the address of your server.');
    setUrl(u);
    setBusy(true);
    setProblem(null);
    try {
      // the key goes with every request, the test included
      await updateSettings({ apiKey: key.trim() });
      const r = await probeAddress(u, 8000);
      if (!r.ok) {
        haptic.error();
        return setProblem(setupFailureText(r.failure, !!key.trim()));
      }
      haptic.success();
      toast(setupFoundText(r), { kind: 'success' });
      qc.clear();
      // storing the address is what replaces this page with the app
      await updateSettings({ serverUrl: u, addressInUse: u });
      syncFromServer().catch(() => {});
      void refreshOfflineCopy();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen padded={false} style={{ paddingTop: insets.top }}>
      <KeyboardAvoid>
        <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingTop: space.xl, paddingBottom: insets.bottom + 48, gap: space.lg }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <View style={{ gap: space.md }}>
            <IconTile name="server-outline" size={56} />
            <Title large>Connect to your server</Title>
            <Txt muted>
              Otenvi is the phone side of a parts catalogue that you keep on a server of your own. Nothing is stored anywhere else, and there is no account to create. Enter the address your server answers at.
            </Txt>
          </View>
          <Card style={{ gap: space.sm }}>
            <Txt size={13} weight="600" muted>Server address</Txt>
            <Input value={url} onChangeText={setUrl} placeholder="inventory.example.com" autoCapitalize="none" autoCorrect={false} keyboardType="url" returnKeyType="go" onSubmitEditing={() => void connect()} />
            <Txt size={13} weight="600" muted>Access key</Txt>
            <Input value={key} onChangeText={setKey} placeholder="Only if your proxy asks for one" autoCapitalize="none" autoCorrect={false} secureTextEntry />
            {problem ? <Txt size={13} color={t.danger}>{problem}</Txt> : null}
            <Button title="Connect" icon="pulse-outline" variant="primary" loading={busy} onPress={() => void connect()} />
          </Card>
          <Txt muted size={13}>
            The server has no sign-in of its own. Reach it on your home network or over a VPN, or put it behind a reverse proxy that lets in only requests carrying your access key. An address for when you are out can be added later in Settings.
          </Txt>
          {SETUP_GUIDE_URL || SITE_URL ? (
            <Row style={{ justifyContent: 'space-between' }}>
              {SETUP_GUIDE_URL ? <LinkButton title="How to set up a server" onPress={() => void Linking.openURL(SETUP_GUIDE_URL)} /> : null}
              {SITE_URL ? <LinkButton title="Privacy policy" onPress={() => void Linking.openURL(`${SITE_URL}/privacy`)} /> : null}
            </Row>
          ) : null}
        </ScrollView>
      </KeyboardAvoid>
    </Screen>
  );
}
