/**
 * Shared handling of a scanned payload: own QR → resolve → navigate / callback; supplier barcode →
 * lookup; unknown → text. Used by the Scan tab, the Add tab and the deep-link route.
 */
import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { isShortCode, normaliseShortCode, parseBarcode, type ParsedBarcode } from '@inventory/shared';
import { errorMessage, isNotFound } from '@/api/client';
import type { Resolved } from '@/api/endpoints';
import { read } from '@/api/queries';
import { haptic } from '@/lib/haptics';
import { toast } from '@/lib/toast';

export type ScanOutcome =
  | { kind: 'item'; resolved: Resolved }
  | { kind: 'container'; resolved: Resolved }
  | { kind: 'supplier'; barcode: ParsedBarcode }
  | { kind: 'text'; barcode: ParsedBarcode };

/** Classify a payload. Short codes typed by hand (5–6 chars) are treated like our QR. */
export async function classifyScan(data: string): Promise<ScanOutcome> {
  const parsed = parseBarcode(data);
  let code: string | null = null;
  if (parsed.kind === 'inventory-url' && parsed.shortCode) code = normaliseShortCode(parsed.shortCode);
  else if (parsed.kind === 'text' && isShortCode(normaliseShortCode(parsed.raw))) code = normaliseShortCode(parsed.raw);
  if (code) {
    try {
      const r = await read.resolve(code);
      return { kind: r.kind, resolved: r };
    } catch (e) {
      if (!isNotFound(e)) throw e;
      if (parsed.kind === 'inventory-url') throw new Error(`Label ${code} is not in this inventory`);
      // a 5-char word that is not a code → fall through to text
    }
  }
  if (parsed.kind === 'text' || (parsed.kind === 'url' && !parsed.supplierPN)) return { kind: 'text', barcode: parsed };
  return { kind: 'supplier', barcode: parsed };
}

export function useOpenResolved() {
  const router = useRouter();
  return useCallback(
    (r: Resolved) => {
      if (r.kind === 'item') router.push({ pathname: '/item/[id]', params: { id: r.id } });
      else router.push({ pathname: '/container/[id]', params: { id: r.id } });
    },
    [router],
  );
}

/** Generic scan: navigate to the thing or open a lookup; returns false if it could not be handled. */
export function useGenericScan() {
  const router = useRouter();
  const open = useOpenResolved();
  return useCallback(
    async (data: string) => {
      haptic.scan();
      try {
        const o = await classifyScan(data);
        if (o.kind === 'item' || o.kind === 'container') {
          open(o.resolved);
          return o;
        }
        if (o.kind === 'supplier') {
          router.push({ pathname: '/lookup', params: { q: o.barcode.query, raw: o.barcode.raw, qty: o.barcode.quantity ? String(o.barcode.quantity) : '' } });
          return o;
        }
        toast(`Unknown code: ${o.barcode.raw.slice(0, 60)}`, { action: { label: 'Search this', onPress: () => router.push({ pathname: '/find', params: { q: o.barcode.raw } }) } });
        return o;
      } catch (e) {
        haptic.error();
        toast(errorMessage(e), { kind: 'error' });
        return null;
      }
    },
    [router, open],
  );
}
