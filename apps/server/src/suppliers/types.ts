import type { NormalizedPart, SupplierId } from '@inventory/shared';
import type { Ctx } from '../context.js';
import type { FetchOptions, FetchResult } from './http.js';

export type AdapterId = Exclude<SupplierId, 'other'>;
export const ADAPTER_IDS: AdapterId[] = ['lcsc', 'rs', 'digikey', 'mouser', 'octopart'];

export type SupplierMode = 'api' | 'scrape' | 'disabled';

/** Fetch function handed to adapters: already queued/spaced per supplier and block-aware. */
export type SupplierFetch = (url: string, opts?: FetchOptions) => Promise<FetchResult>;

/** Everything an adapter needs; constructed by the orchestrator (or by tests with fakes). */
export interface AdapterEnv {
  ctx: Ctx;
  fetch: SupplierFetch;
  /** read a setting (secrets decrypted) */
  setting: (key: string) => string | null;
  country: string;
  currency: string;
  /** bypass the response cache */
  fresh?: boolean;
}

export interface SupplierAdapter {
  id: AdapterId;
  mode(): SupplierMode;
  /** 0..1 confidence that `s` is one of this supplier's own part numbers */
  looksLikeTheirPartNumber(s: string): number;
  searchByPartNumber(pn: string): Promise<NormalizedPart[]>;
  searchByKeyword(q: string): Promise<NormalizedPart[]>;
  fetchByUrl?(url: string): Promise<NormalizedPart | null>;
  /** one harmless call used by the Settings "test" button */
  test(): Promise<{ ok: boolean; sample?: string; error?: string }>;
}

/** Thrown by adapters when a key is missing or the mode is disabled; the orchestrator reports it softly. */
export class AdapterUnavailable extends Error {
  constructor(message: string) { super(message); this.name = 'AdapterUnavailable'; }
}

export function emptyPart(supplier: AdapterId, supplierPartNumber: string): NormalizedPart {
  return {
    supplier, supplierPartNumber, mpn: null, manufacturer: null, description: '', categoryHints: [], parameters: {},
    packaging: null, qtyPerPack: null, unitPrice: null, currency: null, priceBreaks: [], stock: null, imageUrl: null,
    datasheetUrl: null, productUrl: null, score: 0,
  };
}

const norm = (s: string | null | undefined) => (s ?? '').replace(/[^a-z0-9]/gi, '').toLowerCase();

/**
 * Score a normalised part against the query. Exact supplier PN 1.0, exact MPN 0.9, keyword matches
 * lower; +0.05 for an image and +0.05 for parameters.
 */
export function scorePart(part: NormalizedPart, query: string, kind: 'pn' | 'mpn' | 'keyword'): number {
  const q = norm(query);
  let s: number;
  if (q && norm(part.supplierPartNumber) === q) s = 1.0;
  else if (q && norm(part.mpn) === q) s = 0.9;
  else if (q && part.mpn && norm(part.mpn).startsWith(q)) s = 0.7;
  else if (q && (norm(part.mpn).includes(q) || norm(part.supplierPartNumber).includes(q))) s = 0.6;
  else {
    // keyword: fraction of query tokens present in description/mpn/hints
    const toks = query.toLowerCase().split(/\s+/).filter(Boolean);
    const hay = [part.description, part.mpn, part.manufacturer, ...part.categoryHints, ...Object.values(part.parameters)].join(' ').toLowerCase();
    const hit = toks.filter((t) => hay.includes(t)).length;
    s = toks.length ? 0.2 + 0.3 * (hit / toks.length) : 0.3;
    if (kind !== 'keyword') s = Math.min(s, 0.45);
  }
  if (part.imageUrl) s += 0.05;
  if (Object.keys(part.parameters).length) s += 0.05;
  return Math.round(Math.min(1.1, s) * 1000) / 1000;
}
