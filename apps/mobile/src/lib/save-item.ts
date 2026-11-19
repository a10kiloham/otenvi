/**
 * Save pipeline for the Review screen. Runs after the UI has already returned to the camera:
 * create/patch → image (token / local photo / remote supplier image) → optional print.
 */
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { errorMessage } from '@/api/client';
import { endpoints, imageFormData, thumbUrlAbs, type ItemInput } from '@/api/endpoints';
import { invalidateItem } from '@/api/queries';
import { printLabels, describeMismatch } from '@/hooks/usePrint';
import { haptic } from '@/lib/haptics';
import { toast } from '@/lib/toast';
import type { Draft } from '@/store/draft';
import { rememberLastAdded, rememberValues, setLastItem } from '@/store/place';

export function draftToInput(d: Draft): ItemInput {
  const extra: Record<string, unknown> = {};
  if (d.barcode) extra.barcode = { kind: d.barcode.kind, raw: d.barcode.raw, supplier: d.barcode.supplier, salesOrder: d.barcode.salesOrder, dateCode: d.barcode.dateCode, lotCode: d.barcode.lotCode };
  const params = { ...d.params };
  if (d.package && !params.package) params.package = d.package;
  return {
    name: d.nameAuto ? null : d.name || null,
    name_auto: d.nameAuto,
    category_id: d.categoryId,
    description: d.description,
    manufacturer: d.manufacturer,
    mpn: d.mpn,
    package: d.package ?? (typeof params.package === 'string' ? params.package : null),
    quantity: d.quantity,
    pack_quantity: d.packQuantity,
    container_id: d.containerId,
    datasheet_url: d.datasheetUrl,
    notes: d.notes,
    params,
    source: d.source,
    extra: Object.keys(extra).length ? extra : undefined,
    suppliers: d.suppliers.length ? d.suppliers.map((s) => ({ ...s })) : undefined,
  };
}

async function remoteImageToBase64(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const r = new FileReader();
      r.onloadend = () => {
        const s = String(r.result ?? '');
        const i = s.indexOf(',');
        resolve(i >= 0 ? s.slice(i + 1) : null);
      };
      r.onerror = () => resolve(null);
      r.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export interface SaveOptions {
  print: boolean;
  sizeId: string | null;
  qc: QueryClient;
}

export async function saveDraft(d: Draft, opts: SaveOptions): Promise<string | null> {
  const input = draftToInput(d);
  let id: string;
  try {
    if (d.itemId) {
      const it = await endpoints.updateItem(d.itemId, input);
      id = it.id;
    } else {
      const it = await endpoints.createItem(input);
      id = it.id;
      rememberLastAdded(it.name, it.category_id ?? d.categoryId ?? null);
    }
  } catch (e) {
    haptic.error();
    toast(`Save failed: ${errorMessage(e)}`, { kind: 'error', duration: 6000 });
    return null;
  }
  haptic.success();
  setLastItem(id);
  rememberValues(d.containerId, { category_id: d.categoryId, params: d.params, package: d.package, quantity: d.quantity });
  invalidateItem(opts.qc, id, [d.containerId]);

  // image, best effort
  try {
    if (d.imageToken) await endpoints.setItemImage(id, { image_token: d.imageToken });
    else if (d.imageUri) await endpoints.setItemImage(id, imageFormData(d.imageUri));
    else if (d.imageUrl) {
      const b64 = await remoteImageToBase64(thumbUrlAbs(d.imageUrl, 800));
      if (b64) await endpoints.setItemImage(id, { image_base64: b64 });
    }
    opts.qc.invalidateQueries({ queryKey: ['item', id] });
  } catch (e) {
    toast(`Saved, but image upload failed: ${errorMessage(e)}`, { kind: 'error' });
  }

  if (opts.print) {
    const out = await printLabels([{ kind: 'item', id }], { sizeId: opts.sizeId });
    if (!out.ok && 'mismatch' in out) {
      toast(describeMismatch(out.mismatch), {
        kind: 'info',
        duration: 8000,
        action: {
          label: 'Print anyway',
          onPress: () => printLabels([{ kind: 'item', id }], { sizeId: opts.sizeId, confirm: true }).then((r) => toast(r.ok ? 'Printed' : 'error' in r ? r.error : 'Not printed', { kind: r.ok ? 'success' : 'error' })),
        },
      });
    } else if (!out.ok) toast(`Saved. Print failed: ${out.error}`, { kind: 'error' });
    else toast('Saved and printed', { kind: 'success' });
  } else {
    toast(d.itemId ? 'Updated' : 'Saved', { kind: 'success' });
  }
  return id;
}

export function useSaveDraft() {
  const qc = useQueryClient();
  return (d: Draft, opts: Omit<SaveOptions, 'qc'>) => saveDraft(d, { ...opts, qc });
}
