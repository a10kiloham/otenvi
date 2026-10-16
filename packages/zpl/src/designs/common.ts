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
