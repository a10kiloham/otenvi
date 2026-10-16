/**
 * Supplier bag barcode parsing.
 *
 * ISO/IEC 15434 format "[)>" RS "06" GS <DI><value> GS ... (Data Matrix / QR on Digi-Key and
 * Mouser bags). Field identifiers verified against Digi-Key's own documentation
 * (forum.digikey.com/t/41097) and InvenTree's ECIA field map:
 *   Digi-Key: P = customer reference (defaults to DK PN), 1P = MPN, 30P = Digi-Key PN,
 *             K = PO, 1K = sales order, 10K = invoice, 11K = packing list, 9D = date code,
 *             1T = lot, 4L = country, Q = qty, 11Z/12Z/13Z/20Z internal.
 *   Mouser:   header is ">[)>06" (quirk), K = PO/order, 14K = PO line, 1P = MPN,
 *             P = Mouser PN when present, 1V = manufacturer, Q = qty, 4L = country.
 * RS bags carry Code 128 with the stock number (NNN-NNNN).
 */

export type BarcodeKind = 'inventory-url' | 'ecia-2d' | 'rs-stock' | 'lcsc' | 'digikey-pn' | 'ean' | 'url' | 'text';

export interface ParsedBarcode {
  kind: BarcodeKind;
  raw: string;
  supplier?: 'digikey' | 'mouser' | 'rs' | 'lcsc' | 'unknown';
  supplierPN?: string;
  mpn?: string;
  manufacturer?: string;
  quantity?: number;
  salesOrder?: string;
  purchaseOrder?: string;
  invoice?: string;
  countryOfOrigin?: string;
  dateCode?: string;
  lotCode?: string;
  shortCode?: string;
  fields?: Record<string, string>;
  /** suggested lookup query */
  query: string;
}

const RS = '\u001e';
const GS = '\u001d';
const EOT = '\u0004';

function splitEcia(raw: string): Record<string, string> | null {
  let s = raw;
  // scanners sometimes deliver the printable stand-ins
  s = s.replace(/␞/g, RS).replace(/␝/g, GS).replace(/␄/g, EOT);
  // Mouser quirk: leading '>' before "[)>"
  const start = s.indexOf('[)>');
  if (start < 0) return null;
  s = s.slice(start + 3);
  if (s.startsWith(RS)) s = s.slice(1);
  if (!s.startsWith('06')) return null;
  s = s.slice(2);
  if (s.startsWith(GS)) s = s.slice(1);
  const end = s.indexOf(RS);
  if (end >= 0) s = s.slice(0, end);
  s = s.replace(new RegExp(EOT, 'g'), '');
  const parts = s.split(GS).filter((p) => p.length > 0);
  const fields: Record<string, string> = {};
  for (const p of parts) {
    const m = p.match(/^(\d{0,2}[A-Z])(.*)$/s);
    if (!m) continue;
    const di = m[1];
    if (!(di in fields)) fields[di] = m[2];
  }
  return fields;
}

export function parseBarcode(rawInput: string): ParsedBarcode {
  const raw = rawInput.replace(/\r?\n$/, '');
  const trimmed = raw.trim();

  const urlMatch = trimmed.match(/\/q\/([0-9A-Za-z]{5,6})(?:[/?#]|$)/);
  if (urlMatch) return { kind: 'inventory-url', raw, shortCode: urlMatch[1].toUpperCase(), query: urlMatch[1].toUpperCase() };

  if (trimmed.includes('[)>')) {
    const fields = splitEcia(trimmed);
    if (fields) {
      const isMouser = trimmed.startsWith('>[)>') || ('14K' in fields && !('30P' in fields));
      const supplier = isMouser ? 'mouser' : '30P' in fields || '12Z' in fields || /-ND$/i.test(fields.P ?? '') ? 'digikey' : 'unknown';
      const out: ParsedBarcode = { kind: 'ecia-2d', raw, supplier, fields, query: '' };
      out.mpn = fields['1P'] || undefined;
      if (supplier === 'digikey') {
        out.supplierPN = fields['30P'] || (/-ND$/i.test(fields.P ?? '') ? fields.P : undefined);
        out.salesOrder = fields['1K'];
        out.invoice = fields['10K'];
        out.purchaseOrder = fields.K || undefined;
      } else {
        out.supplierPN = fields.P && fields.P !== out.mpn ? fields.P : undefined;
        out.purchaseOrder = fields.K || undefined;
        out.salesOrder = fields['1K'] || undefined;
        out.invoice = fields['10K'] || fields['11K'] || undefined;
      }
      out.manufacturer = fields['1V'] || undefined;
      out.countryOfOrigin = fields['4L'] || undefined;
      out.dateCode = fields['9D'] || fields['10D'] || undefined;
      out.lotCode = fields['1T'] || undefined;
      const q = fields.Q ? parseInt(fields.Q, 10) : NaN;
      if (!isNaN(q)) out.quantity = q;
      out.query = out.supplierPN || out.mpn || '';
      return out;
    }
  }

  if (/^C\d{3,8}$/i.test(trimmed)) return { kind: 'lcsc', raw, supplier: 'lcsc', supplierPN: trimmed.toUpperCase(), query: trimmed.toUpperCase() };
  if (/^\d{3}-?\d{3,4}[A-Z]?$/i.test(trimmed)) {
    const pn = trimmed.replace(/[^0-9A-Z]/gi, '').toUpperCase();
    const formatted = pn.length >= 7 ? `${pn.slice(0, 3)}-${pn.slice(3)}` : pn;
    return { kind: 'rs-stock', raw, supplier: 'rs', supplierPN: formatted, query: formatted };
  }
  if (/-(?:ND|CT|TR|DKR)$/i.test(trimmed)) return { kind: 'digikey-pn', raw, supplier: 'digikey', supplierPN: trimmed, query: trimmed };
  if (/^\d{8}$|^\d{12,14}$/.test(trimmed)) return { kind: 'ean', raw, query: trimmed };
  if (/^https?:\/\//i.test(trimmed)) {
    // pull a part-ish token out of supplier URLs
    const lcsc = trimmed.match(/lcsc\.com\/.*?(C\d{3,8})/i);
    if (lcsc) return { kind: 'url', raw, supplier: 'lcsc', supplierPN: lcsc[1].toUpperCase(), query: lcsc[1].toUpperCase() };
    const rs = trimmed.match(/rs-online\.com\/web\/p\/[^/]+\/(\d{6,8})/i);
    if (rs) { const pn = `${rs[1].slice(0, 3)}-${rs[1].slice(3)}`; return { kind: 'url', raw, supplier: 'rs', supplierPN: pn, query: pn }; }
    return { kind: 'url', raw, query: trimmed };
  }
  return { kind: 'text', raw, query: trimmed };
}
