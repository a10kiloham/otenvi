/**
 * One quiet line on the pages that show the catalogue, while the app is not connected: what is on
 * screen comes from the phone's own copy, how old that is, and a way to try again. Nothing when connected.
 */
import React from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { offlineNoteText } from '@/lib/offline-read';
import { useOfflineCopy } from '@/store/offline';
import { checkNow, useReconnect } from '@/store/reconnect';
import { toast } from '@/lib/toast';
import { LinkButton, Row, Txt } from './ui';

export function OfflineNote({ style }: { style?: StyleProp<ViewStyle> }) {
  const offline = useReconnect((s) => s.offline);
  const checking = useReconnect((s) => s.checking);
  const checkedAt = useOfflineCopy((s) => s.checkedAt);
  if (!offline) return null;
  const again = async () => {
    if (!(await checkNow())) toast('Still not connected');
  };
  return (
    <Row style={[{ justifyContent: 'space-between' }, style]}>
      <Txt muted size={12} numberOfLines={2} style={{ flex: 1 }}>{offlineNoteText(checkedAt)}</Txt>
      <LinkButton title={checking ? 'Checking…' : 'Try again'} onPress={checking ? undefined : () => void again()} />
    </Row>
  );
}
