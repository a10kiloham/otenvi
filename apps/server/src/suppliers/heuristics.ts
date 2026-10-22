/**
 * Decide what a lookup query is before hitting any supplier. Built on the shared `parseBarcode`
 * (ECIA 2D bag codes, RS stock numbers, LCSC codes, EAN, our own URLs) plus Digi-Key / Mouser
 * part-number shapes and a generic "looks like an MPN" test.
 */
import { parseBarcode, type ParsedBarcode, type SupplierId } from '@inventory/shared';
import type { AdapterId } from './types.js';

export type DetectedKind = 'inventory-url' | 'ecia-2d' | 'supplier-pn' | 'mpn' | 'keyword' | 'ean' | 'url';

export interface Detected {
  kind: DetectedKind;
  /** adapter that should run a part-number search first */
  supplier?: AdapterId;
  /** the value to use for that adapter's PN search */
  value: string;
  /** manufacturer part number to search everywhere (when known) */
  mpn?: string | null;
  manufacturer?: string | null;
  quantity?: number | null;
  shortCode?: string;
  barcode?: ParsedBarcode;
}

/** Mouser part numbers start with a numeric manufacturer prefix: `71-RC0603FR-0710KL`, `511-STM32F103C8T6`. */
const MOUSER_PREFIXES = new Set(['71', '80', '81', '140', '511', '512', '523', '538', '556', '571', '576', '579', '581', '584', '595', '603', '610', '621', '625', '652', '660', '667', '700', '710', '720', '755', '771', '810', '841', '855', '863', '865', '871', '926', '941', '942', '996']);

export function digikeyPnScore(s: string): number {
  const t = s.trim();
  if (/-(ND|CT|TR|DKR|1-ND|2-ND|6-ND)$/i.test(t)) return 1;
  if (/^\d{2,4}-[A-Z0-9.]{2,}-(1|2|6)?-?(ND|CT|TR)$/i.test(t)) return 1;
  return 0;
}

export function mouserPnScore(s: string): number {
  const t = s.trim();
  const m = t.match(/^(\d{2,3})-([A-Z0-9][A-Z0-9.\-/+#]{2,})$/i);
  if (!m) return 0;
  if (/^\d{3,4}[A-Z]?$/i.test(m[2])) return 0; // that's an RS stock number
  return MOUSER_PREFIXES.has(m[1]) ? 0.9 : 0.4;
}

export function rsStockScore(s: string): number {
  const t = s.trim();
  if (/^\d{3}-\d{3,4}[A-Z]?$/i.test(t)) return 1;
  if (/^\d{6,8}$/.test(t)) return 0.8;
  return 0;
}

export function lcscScore(s: string): number {
  return /^C\d{3,8}$/i.test(s.trim()) ? 1 : 0;
}

/** Does this look like a manufacturer part number rather than words? */
export function looksLikeMpn(s: string): boolean {
  const t = s.trim();
  if (!t || /\s/.test(t)) return false;
  if (t.length < 4 || t.length > 40) return false;
  if (!/\d/.test(t)) return false;
  if (!/[A-Za-z]/.test(t) && t.length < 6) return false;
  if (/^[0-9.]+[kmunpµu]?[ΩFHVAWf]?$/i.test(t)) return false; // "10k", "100nF" are values, not MPNs
  return /^[A-Za-z0-9][A-Za-z0-9._\-/+#]*$/.test(t);
}

export function detect(query: string, hint?: string | null): Detected {
  const raw = query.trim();
  const bc = parseBarcode(raw);
  if (bc.kind === 'inventory-url') return { kind: 'inventory-url', value: bc.shortCode ?? raw, shortCode: bc.shortCode, barcode: bc };
  if (bc.kind === 'ecia-2d') {
    const sup = toAdapter(bc.supplier);
    return { kind: 'ecia-2d', supplier: sup ?? undefined, value: bc.supplierPN ?? bc.mpn ?? raw, mpn: bc.mpn ?? null, manufacturer: bc.manufacturer ?? null, quantity: bc.quantity ?? null, barcode: bc };
  }
  if (bc.kind === 'lcsc') return { kind: 'supplier-pn', supplier: 'lcsc', value: bc.supplierPN!, barcode: bc };
  if (bc.kind === 'digikey-pn') return { kind: 'supplier-pn', supplier: 'digikey', value: bc.supplierPN!, barcode: bc };
  if (bc.kind === 'rs-stock') return { kind: 'supplier-pn', supplier: 'rs', value: bc.supplierPN!, barcode: bc };
  if (bc.kind === 'url' && bc.supplier) return { kind: 'url', supplier: toAdapter(bc.supplier) ?? undefined, value: bc.supplierPN ?? raw, barcode: bc };
  if (bc.kind === 'url') return { kind: 'url', value: raw, barcode: bc };
  if (bc.kind === 'ean') return { kind: 'ean', value: raw, barcode: bc };

  if (hint === 'rs' && /^\d{6,8}$|^\d{3}-\d{3,4}$/.test(raw)) return { kind: 'supplier-pn', supplier: 'rs', value: fmtRs(raw) };
  if (digikeyPnScore(raw) >= 1) return { kind: 'supplier-pn', supplier: 'digikey', value: raw };
  if (mouserPnScore(raw) >= 0.9) return { kind: 'supplier-pn', supplier: 'mouser', value: raw };
  if (looksLikeMpn(raw) && hint !== 'keyword') return { kind: 'mpn', value: raw, mpn: raw };
  return { kind: 'keyword', value: raw };
}

function fmtRs(s: string): string {
  const d = s.replace(/\D/g, '');
  return d.length >= 7 ? `${d.slice(0, 3)}-${d.slice(3)}` : d;
}

function toAdapter(s: SupplierId | 'unknown' | undefined): AdapterId | null {
  if (!s || s === 'unknown' || s === 'other') return null;
  return s;
}

export function googleSearchUrl(query: string, det: Detected, extra: string[] = []): string {
  const terms = [query.trim()];
  if (det.kind === 'supplier-pn' && det.supplier) terms.push({ rs: 'RS Components', lcsc: 'LCSC', digikey: 'Digi-Key', mouser: 'Mouser', octopart: 'Octopart' }[det.supplier]);
  if (det.kind === 'mpn' || det.kind === 'ecia-2d') terms.push('datasheet');
  for (const e of extra) if (e && !terms.includes(e)) terms.push(e);
  return 'https://www.google.com/search?q=' + encodeURIComponent(terms.join(' '));
}

/** Direct link to the supplier's own site for a detected supplier part number (lets the user tap through when scraping is blocked). */
export function supplierSearchUrl(det: Detected): string | null {
  if (!det.supplier || (det.kind !== 'supplier-pn' && det.kind !== 'ecia-2d' && det.kind !== 'url')) return null;
  const v = encodeURIComponent(det.value);
  switch (det.supplier) {
    case 'rs': return `https://uk.rs-online.com/web/c/?searchTerm=${v}`;
    case 'digikey': return `https://www.digikey.co.uk/en/products/result?keywords=${v}`;
    case 'mouser': return `https://www.mouser.co.uk/c/?q=${v}`;
    case 'lcsc': return `https://www.lcsc.com/search?q=${v}`;
    case 'octopart': return `https://octopart.com/search?q=${v}`;
    default: return null;
  }
}
