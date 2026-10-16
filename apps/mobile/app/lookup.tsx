import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo } from 'react';
import { parseBarcode } from '@inventory/shared';
import { LookupSheet, type LookupRequest } from '@/components/LookupSheet';
import { Screen } from '@/components/ui';
import { draftFromCard, emptyDraft, setDraft } from '@/store/draft';
import { usePlace } from '@/store/place';

/** Lookup opened from the Scan tab (supplier barcode) — same sheet as Quick Add. */
export default function LookupScreen() {
  const router = useRouter();
  const { q, raw, qty } = useLocalSearchParams<{ q: string; raw?: string; qty?: string }>();
  const place = usePlace((s) => s.place);
  const req = useMemo<LookupRequest | null>(() => {
    if (!q) return null;
    const barcode = raw ? parseBarcode(raw) : null;
    return { query: q, barcode, quantity: qty ? Number(qty) : barcode?.quantity ?? null, hint: barcode?.supplier };
  }, [q, raw, qty]);
  return (
    <Screen>
      <LookupSheet
        request={req}
        onClose={() => router.back()}
        onPick={(card, r) => {
          setDraft(draftFromCard(card, { containerId: place?.id ?? null, barcode: r.barcode, quantity: r.quantity }));
          router.replace('/review');
        }}
        onManual={(r) => {
          const d = emptyDraft();
          d.containerId = place?.id ?? null;
          d.mpn = r.barcode?.mpn ?? r.query;
          d.quantity = r.quantity ?? 1;
          d.barcode = r.barcode ?? null;
          setDraft(d);
          router.replace('/review');
        }}
      />
    </Screen>
  );
}
