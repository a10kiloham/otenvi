/**
 * Deep link target: `inventory://q/<code>` and `https://otenvi.example.com/q/<code>` (universal
 * link). Resolves the short code and replaces itself with the item/container screen. When the
 * link arrives while the Add tab is the place target (`?place=1`), a container sets the current place.
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { normaliseShortCode } from '@inventory/shared';
import { errorMessage } from '@/api/client';
import { endpoints } from '@/api/endpoints';
import { Button, Empty, Loading, Screen } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { placeFromResolved } from '@/lib/place-ref';
import { toast } from '@/lib/toast';
import { setPlace } from '@/store/place';

export default function QRoute() {
  const router = useRouter();
  const { code, place } = useLocalSearchParams<{ code: string; place?: string }>();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!code) return;
    let cancelled = false;
    endpoints
      .resolve(normaliseShortCode(code))
      .then(async (r) => {
        if (cancelled) return;
        haptic.success();
        if (r.kind === 'container' && place === '1') {
          setPlace(await placeFromResolved(r));
          toast(`Adding to: ${r.name}`, { kind: 'success' });
          router.replace('/add');
          return;
        }
        if (r.kind === 'item') router.replace({ pathname: '/item/[id]', params: { id: r.id } });
        else router.replace({ pathname: '/container/[id]', params: { id: r.id } });
      })
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [code, place, router]);
  return (
    <Screen style={{ justifyContent: 'center' }}>
      {error ? (
        <>
          <Empty icon="qr-code-outline" title={`Label ${code} not found`} hint={error} />
          <Button title="Go to Find" onPress={() => router.replace('/find')} />
        </>
      ) : (
        <Loading text={`Opening ${code}…`} />
      )}
    </Screen>
  );
}
