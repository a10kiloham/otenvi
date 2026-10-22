/** Shared layout helpers for the label designs. */
import type { LabelFields, LabelStyle } from '@inventory/shared';
import { fitText, measureText, truncate, wrapText } from '../fit-text.js';
import { Pen } from '../pictograms/pen.js';
import { qrMagFor, qrModules, type Ecc } from '../qr.js';
import { QR_Y_SLACK, type Box, type Primitive, type QrPrim, type Size, type TextPrim } from '../primitives.js';

export const GRID = 12;
export const DOT = '·';
export const SEP = ' · ';

export const even = (n: number) => Math.round(n) - (Math.round(n) % 2);
export const snap = (n: number, g = GRID) => Math.round(n / g) * g;
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** margin: 12 dots on small labels, growing to 48 on 4x6 */
export function marginFor(size: Size): number {
  return clamp(Math.round(Math.min(size.w, size.h) * 0.04), 12, 48);
}

export function joinParts(...parts: Array<string | null | undefined>): string {
  return parts.map((p) => (p ?? '').trim()).filter(Boolean).join(SEP);
}

export function upper(s: string): string { return (s ?? '').toUpperCase(); }

/** y for a text of height h whose cap centre sits at cy (caps span 0..0.75h) */
export function capCentre(cy: number, h: number): number { return Math.round(cy - h * 0.375); }

/**
 * Centre/right alignment is done here from the calibrated widths rather than with ^FB: a ^FB field
 * whose text is wider than the block wraps and overprints itself (max lines 1), which is far worse
 * than a 1-2 % alignment error. Designs therefore never emit ^FB.
 */
function placed(x: number, y: number, h: number, w: number, s: string, width: number, o: Partial<TextPrim>): TextPrim {
  const { align, width: _w, ...rest } = o;
  const tw = measureText(s, h, w);
  let px = x;
  if (align === 'C') px = Math.round(x + (width - tw) / 2);
  else if (align === 'R') px = Math.round(x + width - tw);
  return { t: 'text', x: Math.max(px, x), y, h, w, s, ...rest };
}

/** fitted text primitive; returns null when the text is empty */
export function fitted(x: number, y: number, s: string, width: number, maxH: number, minH: number, o: Partial<TextPrim> & { minCondense?: number } = {}): TextPrim | null {
  if (!s || !s.trim()) return null;
  const { minCondense, ...rest } = o;
  const f = fitText(s, width, maxH, minH, { minCondense });
  if (!f.text) return null;
  return placed(x, y, f.h, f.w, f.text, width, rest);
}

/** single-line text at a fixed height, truncated with ... to fit width */
export function line(x: number, y: number, h: number, s: string, width: number, o: Partial<TextPrim> = {}): TextPrim | null {
  if (!s || !s.trim()) return null;
  const t = truncate(s.trim(), width, h, o.w ?? h);
  return placed(x, y, h, o.w ?? h, t, width, o);
}

/** word-wrapped lines (max n) as separate single-line primitives; returns the primitives and the height used */
export function lines(x: number, y: number, h: number, s: string, width: number, maxLines: number, gap = 4, o: Partial<TextPrim> = {}): { prims: TextPrim[]; height: number } {
  if (!s || !s.trim()) return { prims: [], height: 0 };
  const ls = wrapText(s.trim(), width, h, o.w ?? h, maxLines);
  const prims = ls.map((l, i) => placed(x, y + i * (h + gap), h, o.w ?? h, l, width, o));
  return { prims, height: ls.length * h + (ls.length - 1) * gap };
}

export function push(out: Primitive[], ...prims: Array<Primitive | null | undefined>): void {
  for (const p of prims) if (p) out.push(p);
}

export { QR_Y_SLACK };

/** QR side budget: the design's preferred size, but never below a mag-4 symbol when `avail` allows it. */
export function qrBudget(desired: number, avail: number, data: string, ecc: Ecc): number {
  const min4 = qrModules(data, ecc) * 4;
  return Math.max(desired, Math.min(avail, min4));
}

/**
 * QR sized to the largest magnification (<= max) whose symbol fits `side` dots; `reserve` is the
 * vertical space to keep (side + QR_Y_SLACK).
 */
export function qrFit(x: number, y: number, side: number, data: string, ecc: Ecc, max = 10): { prim: QrPrim; side: number; mag: number; reserve: number } | null {
  const mag = qrMagFor(data, side, ecc, max);
  if (!mag) return null;
  const n = qrModules(data, ecc);
  return { prim: { t: 'qr', x, y, mag, data, ecc }, side: n * mag, mag, reserve: n * mag + QR_Y_SLACK };
}

export interface BandResult { textRev: boolean; inner: Box }

/**
 * Category/kind band treatment. `solid` = black band with white text; `double-rule` = black band
 * with a white double rule along the bottom; `outline` = outlined band, black text; `black-corner`
 * = outlined band with a solid triangle in the top-left corner.
 */
export function band(out: Primitive[], x: number, y: number, w: number, h: number, style: LabelStyle | null | undefined): BandResult {
  const th = clamp(Math.round(h * 0.07), 3, 8);
  switch (style) {
    case 'outline':
      out.push({ t: 'box', x, y, w, h, th, r: 0 });
      return { textRev: false, inner: { x: x + th + 6, y: y + th, w: w - 2 * th - 12, h: h - 2 * th } };
    case 'black-corner': {
      out.push({ t: 'box', x, y, w, h, th, r: 0 });
      const s = clamp(Math.round(h * 0.6), 18, 72);
      const pen = new Pen({ x, y, w: s, h: s });
      pen.fillPoly([[0, 0], [100, 0], [0, 100]]);
      out.push(...pen.prims);
      return { textRev: false, inner: { x: x + s + 6, y: y + th, w: w - s - 12 - th, h: h - 2 * th } };
    }
    case 'double-rule': {
      out.push({ t: 'box', x, y, w, h, th: Math.min(w, h), r: 0 });
      const rt = clamp(Math.round(h * 0.05), 3, 6);
      const inset = Math.round(h * 0.1);
      out.push({ t: 'line', x: x + inset, y: y + h - inset - rt * 3, len: w - 2 * inset, th: rt, dir: 'h', rev: true });
      out.push({ t: 'line', x: x + inset, y: y + h - inset - rt, len: w - 2 * inset, th: rt, dir: 'h', rev: true });
      return { textRev: true, inner: { x: x + inset, y, w: w - 2 * inset, h: h - inset - rt * 3 - 2 } };
    }
    case 'solid':
    default:
      out.push({ t: 'box', x, y, w, h, th: Math.min(w, h), r: 0 });
      return { textRev: true, inner: { x: x + Math.round(h * 0.2), y, w: w - 2 * Math.round(h * 0.2), h } };
  }
}

export function qtyText(f: LabelFields): string { return (f.qty ?? '').trim(); }

/* ---------- container labels (distance-reading designs) ---------- */

/** The big box identifier: zone code if set, else the short code without its kind prefix (C-7KD3M → 7KD3M). */
export function boxId(f: LabelFields): string {
  const z = (f.zone_code ?? '').trim();
  if (z) return z;
  const sc = (f.short_code ?? '').trim().replace(/^[A-Z]-/, '');
  return sc || '?';
}

/**
 * What goes on the one or two content lines, as term lists: `content_hint` lines (rows without a
 * qty and not a child) win; otherwise child containers by item count on one line and category
 * groups on the other; a single list flows over both lines.
 */
export function contentTerms(f: LabelFields): { lines: string[][]; hint: boolean } {
  const c = f.contents ?? [];
  const hints = c.filter((x) => !x.isChild && !(x.qty ?? '').trim()).map((x) => x.text.trim()).filter(Boolean);
  if (hints.length) return { lines: hints.slice(0, 2).map((h) => [h]), hint: true };
  const kids = c.filter((x) => x.isChild).map((x) => x.text.trim()).filter(Boolean);
  const groups = c.filter((x) => !x.isChild).map((x) => x.text.trim()).filter(Boolean);
  if (kids.length && groups.length) return { lines: [kids, groups], hint: false };
  const all = kids.length ? kids : groups;
  return { lines: all.length ? [all] : [], hint: false };
}

/**
 * Greedy "A · B · C" packing of terms into at most `maxLines` lines that fit `width` at h/w. Terms
 * that do not fit are summarised as "+N" on the last line; a lone term wider than the line is
 * ellipsised.
 */
export function packTerms(terms: string[], width: number, h: number, w: number, maxLines: number): string[] {
  const fits = (s: string) => measureText(s, h, w) <= width;
  const out: string[] = [];
  let i = 0;
  while (i < terms.length && out.length < maxLines) {
    const last = out.length === maxLines - 1;
    let cur = terms[i++];
    while (i < terms.length) {
      const cand = cur + SEP + terms[i];
      const rem = terms.length - i - 1;
      const probe = last && rem > 0 ? cand + SEP + '+' + rem : cand;
      if (!fits(probe)) break;
      cur = cand; i++;
    }
    if (last && i < terms.length) {
      const tail = SEP + '+' + (terms.length - i);
      cur = fits(cur + tail) ? cur + tail : truncate(cur, Math.max(0, width - measureText(tail, h, w)), h, w) + tail;
      i = terms.length;
    }
    out.push(truncate(cur, width, h, w));
  }
  return out;
}

/**
 * One or two content lines for a container label at height `h` (hint lines are fitted from `h`
 * down to `minH` instead of being cut). Returns the primitives and the height used.
 */
export function contentLines(f: LabelFields, x: number, y: number, width: number, h: number, minH: number, gap: number, o: Partial<TextPrim> = {}): { prims: TextPrim[]; height: number } {
  const { lines: groups, hint } = contentTerms(f);
  const prims: TextPrim[] = [];
  let cy = y;
  const texts: string[] = hint
    ? groups.map((g) => g[0])
    : groups.length === 1 ? packTerms(groups[0], width, h, h, 2) : groups.map((g) => packTerms(g, width, h, h, 1)[0] ?? '');
  for (const t of texts.filter(Boolean).slice(0, 2)) {
    const prim = hint ? fitted(x, cy, t, width, h, minH, { ...o, minCondense: 0.85 }) : line(x, cy, h, t, width, o);
    if (!prim) continue;
    // keep the baseline grid: a shrunk hint still occupies the full row
    prims.push(prim);
    cy += h + gap;
  }
  return { prims, height: prims.length ? cy - y - gap : 0 };
}

/**
 * Container name: one fitted line between maxH and minH1; when it still does not fit, two wrapped
 * lines at wrapH (the second ellipsised). Returns primitives and height used.
 */
export function nameBlock(x: number, y: number, name: string, width: number, maxH: number, minH1: number, wrapH: number, o: Partial<TextPrim> = {}): { prims: TextPrim[]; height: number } {
  if (!name || !name.trim()) return { prims: [], height: 0 };
  const f = fitText(name, width, maxH, minH1, { minCondense: 1 });
  if (f.fits) { const p = fitted(x, y, name, width, maxH, minH1, { ...o, minCondense: 1 }); return { prims: p ? [p] : [], height: f.h }; }
  const gap = Math.round(wrapH * 0.18);
  return lines(x, y, wrapH, name, width, 2, gap, o);
}

/**
 * Identifier plate: band treatment (`label_style`, solid by default) with the kind caption in the
 * top-right corner, the box identifier as large as the plate allows (vertically centred) and,
 * optionally, the name at the foot. Insets are our own (band()'s inner box is for one-line bands).
 */
export function idPlate(out: Primitive[], b: Box, f: LabelFields, o: { pad: number; capH: number; idMin: number; name?: { maxH: number; minH: number; wrapH: number } }): void {
  const plate = band(out, b.x, b.y, b.w, b.h, f.label_style);
  const rev = plate.textRev;
  const th = clamp(Math.round(Math.min(b.w, b.h) * 0.07), 3, 8);
  const inset = f.label_style === 'outline' || f.label_style === 'black-corner' ? th + o.pad : o.pad;
  const ix = b.x + inset, iw = b.w - 2 * inset;
  const top = b.y + inset;
  const cap = line(ix, top, o.capH, upper(f.container_kind), iw, { rev, role: 'code', align: 'R', width: iw });
  push(out, cap);
  let bottom = b.y + b.h - inset;
  if (o.name) {
    const nb = nameBlock(ix, 0, f.name, iw, o.name.maxH, o.name.minH, o.name.wrapH, { rev });
    if (nb.height) {
      const nt = bottom - nb.height;
      for (const p of nb.prims) p.y += nt;
      push(out, ...nb.prims);
      bottom = nt - Math.round(o.pad * 1.2);
    }
  }
  // the identifier may use the full plate height; it only yields to the caption when it would collide
  const idW = boxId(f);
  let id = fitted(ix, top, idW, iw, even(bottom - top), o.idMin, { rev, minCondense: 0.75 });
  if (id && cap) {
    const idRight = id.x + measureText(id.s, id.h, id.w ?? id.h);
    if (idRight > cap.x - o.pad && id.y < cap.y + cap.h + 4) {
      const t2 = cap.y + cap.h + Math.round(o.pad * 0.4);
      id = fitted(ix, t2, idW, iw, even(bottom - t2), o.idMin, { rev, minCondense: 0.75 });
      if (id) id.y = capCentre((t2 + bottom) / 2, id.h);
    } else id.y = capCentre((top + bottom) / 2, id.h);
  }
  push(out, id);
}

/**
 * Footer stacked up from `bottom`: meta line (header text · initials · printed date, when any is
 * set), parent path, then the human short code in large type. Returns the top y of the block.
 */
export function footerBlock(out: Primitive[], x: number, bottom: number, width: number, f: LabelFields, codeH: number, metaH: number): number {
  let y = bottom;
  const meta = joinParts(f.header_text, f.owner_initials, f.printed_date ? `printed ${f.printed_date}` : '');
  const gap = Math.round(metaH * 0.35);
  if (meta) { y -= metaH; push(out, line(x, y, metaH, meta, width, { role: 'code' })); y -= gap; }
  if (f.parent_path) { y -= metaH; push(out, line(x, y, metaH, f.parent_path, width, { role: 'code' })); y -= gap; }
  y -= codeH;
  push(out, line(x, y, codeH, f.short_code, width, { w: even(codeH * 0.9) }));
  return y;
}

/** "M3×10" → ["M3", "10 mm"] for fasteners with thread + length; otherwise null */
export function splitFastenerPrimary(f: LabelFields): [string, string] | null {
  const p = f.params ?? {};
  if (!p.thread || p.length === undefined || p.length === null || p.length === '') return null;
  const m = (f.primary_value ?? '').match(/^(.+?)×(.+)$/);
  if (!m) return null;
  return [m[1].trim(), `${m[2].trim()} mm`];
}

export function detailLines(f: LabelFields): string[] {
  const out: string[] = [];
  if (f.line2) out.push(f.line2);
  if (f.line3) out.push(f.line3);
  const mm = joinParts(f.manufacturer, f.mpn);
  if (mm) out.push(mm);
  return out;
}

export { measureText };
