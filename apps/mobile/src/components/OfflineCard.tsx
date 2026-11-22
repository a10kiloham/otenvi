/**
 * Settings → Offline: how much of the catalogue is saved on the phone and how old it is; while not
 * connected, when the app looks for the server next.
 */
import React, { useEffect, useState } from 'react';
import { connectionText, copyText } from '@/lib/offline-read';
import { space } from '@/lib/theme';
import { toast } from '@/lib/toast';
import { refreshOfflineCopy, useOfflineCopy } from '@/store/offline';
import { checkNow, useReconnect } from '@/store/reconnect';
import { Button, Card, Txt } from './ui';

export function OfflineCard() {
  const copy = useOfflineCopy();
  const r = useReconnect();
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  // the countdown to the next check
  useEffect(() => {
    if (!r.offline) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [r.offline, r.nextCheckAt]);

  const update = async () => {
    setBusy(true);
    try {
      if (r.offline && !(await checkNow())) return toast('Still not connected');
      const result = await refreshOfflineCopy();
      toast(result === 'failed' ? 'The copy could not be updated' : result === 'updated' ? 'Copy updated' : 'The copy is up to date', { kind: result === 'failed' ? 'error' : 'success' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ gap: space.sm }}>
      <Txt size={14}>{copyText(copy)}</Txt>
      <Txt muted size={12}>{connectionText(r, now)}</Txt>
      <Button title={r.offline ? 'Try again' : 'Update now'} icon={r.offline ? 'pulse-outline' : 'cloud-download-outline'} small loading={busy || (r.offline && r.checking)} onPress={() => void update()} />
    </Card>
  );
}
