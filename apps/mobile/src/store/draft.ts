/**
 * The item being reviewed before save. One draft at a time; screens read it from here instead of
 * passing big objects through route params.
 */
import type { IdentifyCandidate, LookupCard, NormalizedPart, ParsedBarcode, ParsedQuery } from '@inventory/shared';
import { createStore, useStore } from '@/lib/store';

export interface DraftSupplier {
  supplier: string;
  supplier_part_number: string | null;
  url: string | null;
  unit_price: number | null;
  currency: string | null;
  price_qty: number | null;
  stock_hint: string | null;
}

export interface Draft {
  /** when set, Review edits this existing item (Repeat last / Edit) instead of creating */
  itemId: string | null;
  name: string;
  nameAuto: boolean;
  categoryId: string | null;
  categoryPath: string | null;
  params: Record<string, unknown>;
  package: string | null;
  manufacturer: string | null;
  mpn: string | null;
  description: string | null;
  datasheetUrl: string | null;
  notes: string | null;
  quantity: number;
  packQuantity: number | null;
  containerId: string | null;
  suppliers: DraftSupplier[];
  /** remote image (lookup) — server fetches it */
  imageUrl: string | null;
  /** local photo (camera / picker) uploaded after save */
  imageUri: string | null;
  /** token from POST /api/identify */
  imageToken: string | null;
  source: 'scan' | 'photo' | 'manual' | 'lookup';
  /** focus the primary field on open (Repeat last) */
  focusPrimary: boolean;
  /** raw barcode kept in extra for traceability */
  barcode: ParsedBarcode | null;
  /** the "add manually" line this draft came from: it is the name, and "Save and New" continues its sequence */
  typedText: string | null;
}

export const emptyDraft = (): Draft => ({
  itemId: null,
  name: '',
  nameAuto: true,
  categoryId: null,
  categoryPath: null,
  params: {},
  package: null,
  manufacturer: null,
  mpn: null,
  description: null,
  datasheetUrl: null,
  notes: null,
  quantity: 1,
  packQuantity: null,
  containerId: null,
  suppliers: [],
  imageUrl: null,
  imageUri: null,
  imageToken: null,
  source: 'manual',
  focusPrimary: false,
  barcode: null,
  typedText: null,
});

export const draftStore = createStore<{ draft: Draft }>({ draft: emptyDraft() });

export function useDraft(): Draft {
  return useStore(draftStore, (s) => s.draft);
}

export function setDraft(d: Draft) {
  draftStore.set({ draft: d });
}

export function patchDraft(patch: Partial<Draft> | ((d: Draft) => Partial<Draft>)) {
  draftStore.set((s) => ({ draft: { ...s.draft, ...(typeof patch === 'function' ? patch(s.draft) : patch) } }));
}

function bestPart(card: LookupCard): NormalizedPart | undefined {
  return [...card.parts].sort((a, b) => b.score - a.score)[0];
}

/** Build a draft from a supplier lookup card (+ the barcode that triggered it, if any). */
export function draftFromCard(card: LookupCard, opts: { containerId: string | null; barcode?: ParsedBarcode | null; quantity?: number | null }): Draft {
  const part = bestPart(card);
  const cls = card.classified;
  const qty = opts.quantity ?? opts.barcode?.quantity ?? part?.qtyPerPack ?? 1;
  return {
    ...emptyDraft(),
    nameAuto: true,
    name: '',
    categoryId: cls?.categoryId ?? null,
    categoryPath: cls?.categoryPath ?? null,
    params: { ...(cls?.params ?? {}) },
    package: cls?.package ?? part?.packaging ?? null,
    manufacturer: card.manufacturer ?? part?.manufacturer ?? null,
    mpn: card.mpn ?? part?.mpn ?? null,
    description: card.description || part?.description || null,
    datasheetUrl: card.datasheetUrl ?? part?.datasheetUrl ?? null,
    quantity: qty,
    packQuantity: part?.qtyPerPack ?? null,
    containerId: opts.containerId,
    suppliers: card.parts.map((p) => ({
      supplier: p.supplier,
      supplier_part_number: p.supplierPartNumber,
      url: p.productUrl,
      unit_price: p.unitPrice,
      currency: p.currency,
      price_qty: p.priceBreaks?.[0]?.qty ?? null,
      stock_hint: p.stock !== null ? String(p.stock) : null,
    })),
    imageUrl: card.imageUrl ?? part?.imageUrl ?? null,
    source: opts.barcode ? 'scan' : 'lookup',
    barcode: opts.barcode ?? null,
  };
}

/** Draft from an AI identify candidate. */
export function draftFromCandidate(c: IdentifyCandidate, opts: { containerId: string | null; imageUri: string | null; imageToken: string | null }): Draft {
  return {
    ...emptyDraft(),
    name: c.name,
    nameAuto: false,
    categoryPath: c.category_path_guess || null,
    params: { ...(c.params_guess ?? {}) },
    manufacturer: c.manufacturer_guess,
    mpn: c.mpn_guess,
    notes: c.notes || null,
    containerId: opts.containerId,
    imageUri: opts.imageUri,
    imageToken: opts.imageToken,
    source: 'photo',
  };
}

/** Draft from the smart text parser ("M3x10 socket cap A2 x100"). */
export function draftFromParsed(p: ParsedQuery, opts: { containerId: string | null; categoryId: string | null; categoryPath: string | null }): Draft {
  const params: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p.params)) params[k] = v.raw;
  for (const [k, v] of Object.entries(p.textParams)) params[k] = v;
  if (p.packages[0]) params.package = p.packages[0];
  return {
    ...emptyDraft(),
    params,
    package: p.packages[0] ?? null,
    quantity: p.quantity ?? 1,
    containerId: opts.containerId,
    categoryId: opts.categoryId,
    categoryPath: opts.categoryPath,
    description: p.text.length ? p.text.join(' ') : null,
    source: 'manual',
  };
}
