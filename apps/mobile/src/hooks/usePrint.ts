/**
 * Printing from the phone: `POST /api/print` with the printer chosen from Settings (per-size
 * mapping → default printer → server default). A 409 `media_mismatch` is surfaced to the caller
 * so the UI can offer "Print anyway". Share fallback: download the PNG/ZPL and open the iOS share
 * sheet (AirPrint lives there).
 */
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useCallback } from 'react';
import { rollSizeId } from '@inventory/shared';
import { ApiError, api, errorMessage } from '@/api/client';
import { endpoints, imageHeaders, labelPreviewUrl, type MediaMismatch, type PrintResponse } from '@/api/endpoints';
import { serverSetting, useServerSettings } from '@/api/queries';
import { haptic } from '@/lib/haptics';
import { toast } from '@/lib/toast';
import { settingsStore, useSettings } from '@/store/settings';

export interface PrintTarget {
  kind: 'item' | 'container';
  id: string;
}

export type PrintOutcome = { ok: true; res: PrintResponse } | { ok: false; mismatch: MediaMismatch } | { ok: false; error: string };

/**
 * Printer for a size: the per-media mapping from Settings → the mapping of the size whose roll it is
 * printed on (4x6 landscape follows 4x6, Quarter 3x3 follows 3x3: a mapping chosen before the size
 * existed does not name it) → default printer → undefined (the server then picks by loaded media).
 */
export function printerForSize(sizeId: string | null | undefined): string | undefined {
  const s = settingsStore.get();
  if (sizeId && s.printerBySize[sizeId]) return s.printerBySize[sizeId];
  const roll = sizeId ? rollSizeId(sizeId) : null;
  if (roll && s.printerBySize[roll]) return s.printerBySize[roll];
  return s.defaultPrinterId ?? undefined;
}

export async function printLabels(targets: PrintTarget[], opts: { sizeId?: string | null; copies?: number; confirm?: boolean } = {}): Promise<PrintOutcome> {
  try {
    const res = await endpoints.print({
      targets,
      size_id: opts.sizeId ?? undefined,
      printer_id: printerForSize(opts.sizeId),
      copies: opts.copies ?? 1,
      confirm_mismatch: opts.confirm ?? undefined,
    });
    if (res.error && !res.sent) return { ok: false, error: res.error };
    return { ok: true, res };
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && e.body?.code === 'media_mismatch') return { ok: false, mismatch: e.body as MediaMismatch };
    return { ok: false, error: errorMessage(e) };
  }
}

export function describeMismatch(m: MediaMismatch): string {
  const name = (x: unknown) => (x && typeof x === 'object' && 'name' in (x as any) ? (x as any).name : String(x ?? '?'));
  return `${m.printer?.name ?? 'Printer'} has ${name(m.loaded)} loaded, label needs ${name(m.requested)}`;
}

/** Download the label PNG (or ZPL text) into the cache and open the share sheet. */
export async function shareLabel(target: PrintTarget, sizeId: string | null | undefined, fmt: 'png' | 'zpl'): Promise<void> {
  try {
    const dir = new Directory(Paths.cache, 'labels');
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    const base = `${target.kind}-${target.id}${sizeId ? `-${sizeId}` : ''}`;
    let file: File;
    if (fmt === 'png') {
      file = new File(dir, `${base}.png`);
      if (file.exists) file.delete();
      file = await File.downloadFileAsync(labelPreviewUrl(target.kind, target.id, sizeId, 'png'), file, { headers: imageHeaders(), idempotent: true });
    } else {
      const zpl = await api<string>(`/api/labels/${target.kind}/${target.id}.zpl${sizeId ? `?size=${encodeURIComponent(sizeId)}` : ''}`, { headers: { Accept: 'text/plain' } });
      file = new File(dir, `${base}.zpl`);
      if (file.exists) file.delete();
      file.create();
      await file.write(typeof zpl === 'string' ? zpl : JSON.stringify(zpl));
    }
    if (!(await Sharing.isAvailableAsync())) {
      toast('Sharing is not available on this device', { kind: 'error' });
      return;
    }
    await Sharing.shareAsync(file.uri, { mimeType: fmt === 'png' ? 'image/png' : 'text/plain', UTI: fmt === 'png' ? 'public.png' : 'public.plain-text', dialogTitle: 'Label' });
  } catch (e) {
    toast(errorMessage(e), { kind: 'error' });
  }
}

/** Default item label size (only used when the server offers item labels): Settings override → server default → 1x1. */
export function useDefaultItemSize(): string {
  const override = useSettings((s) => s.itemLabelSizeId);
  const server = useServerSettings();
  return override ?? serverSetting(server.data, 'default_item_label_size_id') ?? 'ls_1x1';
}

export function usePrint() {
  return useCallback(async (targets: PrintTarget[], opts: { sizeId?: string | null; copies?: number; confirm?: boolean; onMismatch?: (m: MediaMismatch) => void } = {}): Promise<boolean> => {
    const out = await printLabels(targets, opts);
    if (out.ok) {
      haptic.success();
      toast(out.res.sent ? `Printed on ${out.res.printer?.name ?? 'printer'}` : 'Print queued', { kind: 'success' });
      return true;
    }
    if ('mismatch' in out) {
      haptic.warning();
      opts.onMismatch?.(out.mismatch);
      return false;
    }
    haptic.error();
    toast(out.error, { kind: 'error' });
    return false;
  }, []);
}
