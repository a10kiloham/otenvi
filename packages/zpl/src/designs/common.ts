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

/** Comma separator of the content list on container labels. */
export const LIST_SEP = ', ';

/** Edge margin for container labels: 2 % of the short side, 12..24 dots (the ZD621 prints to ~1 mm of the edge). */
export function edgeMargin(size: Size): number {
  return clamp(Math.round(Math.min(size.w, size.h) * 0.02), 12, 24);
}

/** The big box identifier: zone code if set, else the short code without its kind prefix (C-7KD3M → 7KD3M). */
export function boxId(f: LabelFields): string {
  const z = (f.zone_code ?? '').trim();
  if (z) return z;
  // legacy codes are shown as "C-7KD3M": drop the prefix; structured codes (US-B001) are shown whole
  const sc = (f.short_code ?? '').trim().replace(/^[IC]-(?=[0-9A-Z]{5,6}$)/, '');
  return sc || '?';
}

/**
 * Everything worth listing under the name, most important first: `content_hint` entries (rows
 * without a qty and not a child), then child containers (already ordered by item count), then
 * category groups (by count). Duplicates (case-insensitive) are dropped.
 */
export function contentTerms(f: LabelFields): string[] {
  const c = f.contents ?? [];
  const hints = c.filter((x) => !x.isChild && !(x.qty ?? '').trim()).map((x) => x.text.trim());
  const kids = c.filter((x) => x.isChild).map((x) => x.text.trim());
  const groups = c.filter((x) => !x.isChild && (x.qty ?? '').trim()).map((x) => x.text.trim());
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of [...hints, ...kids, ...groups]) {
    const k = t.toLowerCase();
    if (!t || seen.has(k)) continue;
    seen.add(k); out.push(t);
  }
  return out;
}

/**
 * Greedy "A, B, C" packing of terms into rows whose widths are given by `widths` (one entry per
 * available row, in order). Terms that do not fit are summarised as "+N" at the end of the last
 * row; a lone term wider than its row is ellipsised. Returns one string per row used.
 */
export function packFlow(terms: string[], widths: number[], h: number, w: number, sep = LIST_SEP): string[] {
  return packFlowInfo(terms, widths, h, w, sep).rows;
}

/** packFlow() plus whether every term made it onto a row without a "+N" summary or ellipsis. */
export function packFlowInfo(terms: string[], widths: number[], h: number, w: number, sep = LIST_SEP): { rows: string[]; complete: boolean } {
  const out: string[] = [];
  let i = 0;
  let complete = true;
  for (let r = 0; r < widths.length && i < terms.length; r++) {
    const width = widths[r];
    const fits = (s: string) => measureText(s, h, w) <= width;
    const last = r === widths.length - 1;
    let cur = terms[i++];
    while (i < terms.length) {
      const cand = cur + sep + terms[i];
      const rem = terms.length - i - 1;
      const probe = last && rem > 0 ? cand + sep + '+' + rem : cand;
      if (!fits(probe)) break;
      cur = cand; i++;
    }
    if (last && i < terms.length) {
      const tail = sep + '+' + (terms.length - i);
      cur = fits(cur + tail) ? cur + tail : truncate(cur, Math.max(0, width - measureText(tail, h, w)), h, w) + tail;
      i = terms.length;
      complete = false;
    }
    if (!fits(cur)) complete = false;
    out.push(truncate(cur, width, h, w));
  }
  if (i < terms.length) complete = false;
  return { rows: out, complete };
}

/** packFlow() over `maxLines` rows of one width. */
export function packTerms(terms: string[], width: number, h: number, w: number, maxLines: number): string[] {
  return packFlow(terms, Array.from({ length: maxLines }, () => width), h, w);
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
 * Identifier fitting prefers height over glyph width: at each height from maxH down, a condensed
 * width (down to 0.75 h) is tried before giving up a step of height, so a 5-character code stays
 * tall on a narrow label. Ellipsised at minH / 0.75 as the last resort.
 */
export function fitId(text: string, boxWidth: number, maxH: number, minH: number): { text: string; h: number; w: number } {
  const s = text.trim();
  maxH = even(maxH); minH = Math.min(even(minH), maxH);
  for (let h = maxH; h >= minH; h -= 2) {
    for (const ratio of [1, 0.9, 0.8, 0.75]) {
      const w = even(h * ratio);
      if (measureText(s, h, w) <= boxWidth) return { text: s, h, w };
    }
  }
  const w = even(minH * 0.75);
  return { text: truncate(s, boxWidth, minH, w), h: minH, w };
}

/**
 * Identifier plate: a band (`label_style`, solid by default) only as wide as the box identifier
 * needs (never wider than `maxW`), the identifier white-on-black as large as `h` allows and the
 * kind caption in black to the right of the plate when there is room. Returns the plate width.
 */
export function idPlate(out: Primitive[], b: { x: number; y: number; maxW: number; h: number }, f: LabelFields, o: { pad: number; capH: number; idMin: number }): { w: number; capBottom: number; inset: number } {
  const th = clamp(Math.round(Math.min(b.maxW, b.h) * 0.07), 3, 8);
  const outlined = f.label_style === 'outline' || f.label_style === 'black-corner';
  const inset = outlined ? th + o.pad : o.pad;
  const padX = Math.round(o.pad * 1.4) + (outlined ? th : 0);
  const idH = even(b.h - 2 * inset);
  const idText = boxId(f);
  const fit = fitId(idText, b.maxW - 2 * padX, idH, o.idMin);
  const tw = measureText(fit.text, fit.h, fit.w);
  const plateW = Math.min(b.maxW, Math.max(even(tw + 2 * padX), b.h));
  const plate = band(out, b.x, b.y, plateW, b.h, f.label_style);
  const rev = plate.textRev;
  const ix = b.x + Math.round((plateW - tw) / 2);
  out.push({ t: 'text', x: Math.max(ix, b.x + padX), y: capCentre(b.y + b.h / 2, fit.h), h: fit.h, w: fit.w, s: fit.text, rev });
  const cap = upper(f.container_kind);
  const capX = b.x + plateW + Math.round(o.pad * 1.2);
  const capW = b.x + b.maxW - capX;
  let capBottom = b.y + inset;
  if (cap && capW >= measureText(cap, o.capH, o.capH)) { push(out, line(capX, b.y + inset, o.capH, cap, capW, { role: 'code' })); capBottom = b.y + inset + o.capH; }
  return { w: plateW, capBottom, inset };
}

/**
 * Name beside the plate: wrapped lines in the free area right of the plate (under the kind
 * caption), and when they do not all fit there, one more line under the plate at full width.
 * The largest height whose lines fit in (beside rows + 1) wins. Returns the y where the content
 * list starts, or null when the free area is too narrow to be worth it.
 */
export function nameBesidePlate(out: Primitive[], f: LabelFields, g: { x: number; y: number; w: number; plateW: number; plateH: number; capBottom: number; pad: number }, n: { maxH: number; minH: number }): number | null {
  const name = (f.name ?? '').trim();
  if (!name) return null;
  const bx = g.x + g.plateW + Math.round(g.pad * 1.2);
  const bw = g.x + g.w - bx;
  if (bw < g.w * 0.4) return null;
  const top = g.capBottom + Math.round(g.pad * 0.5);
  const bottom = g.y + g.plateH;
  // pass 1: the largest height at which the whole name fits beside the plate; pass 2: the largest at
  // which it fits with one overflow line under the plate; else the smallest height, overflow truncated
  let pick: { h: number; gap: number; beside: string[]; rest: string } | null = null;
  const attempt = (h: number) => {
    const gap = Math.round(h * 0.18);
    const rows = Math.floor((bottom - top + gap) / (h + gap));
    if (rows < 1) return null;
    const ls = wrapText(name, bw, h, h, 99);
    return { h, gap, rows, ls };
  };
  for (const extra of [0, 1]) {
    for (let h = even(n.maxH); h >= even(n.minH) && !pick; h -= 2) {
      const a = attempt(h);
      if (a && a.ls.length <= a.rows + extra) pick = { h, gap: a.gap, beside: a.ls.slice(0, a.rows), rest: a.ls.slice(a.rows).join(' ') };
    }
    if (pick) break;
  }
  if (!pick) { const a = attempt(even(n.minH)); if (!a) return null; pick = { h: a.h, gap: a.gap, beside: a.ls.slice(0, a.rows), rest: a.ls.slice(a.rows).join(' ') }; }
  // vertically centre the beside rows between caption and plate bottom when they do not fill it
  const used = pick.beside.length * pick.h + (pick.beside.length - 1) * pick.gap;
  const y0 = pick.rest ? top : Math.max(top, Math.round((top + bottom - used) / 2));
  pick.beside.forEach((t, i) => push(out, line(bx, y0 + i * (pick!.h + pick!.gap), pick!.h, t, bw)));
  let y = g.y + g.plateH + Math.round(g.pad * 1.1);
  if (pick.rest) { push(out, line(g.x, y, pick.h, pick.rest, g.w)); y += pick.h + Math.round(g.pad * 1.1); }
  return y;
}

/**
 * Footer stacked up from `bottom`: meta line (header text · initials, when the setting is on),
 * parent path, then the human short code in large type. No date. Returns the top y of the block.
 */
export function footerBlock(out: Primitive[], x: number, bottom: number, width: number, f: LabelFields, codeH: number, metaH: number): number {
  let y = bottom;
  const meta = joinParts(f.header_text, f.owner_initials);
  const gap = Math.round(metaH * 0.35);
  if (meta) { y -= metaH; push(out, line(x, y, metaH, meta, width, { role: 'code' })); y -= gap; }
  if (f.parent_path) { y -= metaH; push(out, line(x, y, metaH, f.parent_path, width, { role: 'code' })); y -= gap; }
  y -= codeH;
  push(out, line(x, y, codeH, f.short_code, width, { w: even(codeH * 0.9) }));
  return y;
}

/** Height footerBlock() will use, so the content list can stop above it. */
export function footerHeight(f: LabelFields, codeH: number, metaH: number): number {
  const gap = Math.round(metaH * 0.35);
  let h = codeH;
  if (joinParts(f.header_text, f.owner_initials)) h += metaH + gap;
  if (f.parent_path) h += metaH + gap;
  return h;
}

export interface ContainerScale {
  /** identifier plate height */
  plateH: number;
  capH: number;
  idMin: number;
  pad: number;
  name: { maxH: number; minH: number; wrapH: number };
  /** content list row height (the smallest used) and gap; rows grow towards maxLineH when every term fits */
  lineH: number;
  lineGap: number;
  maxLineH?: number;
  /** QR side budget, ECC and max magnification */
  qr: { side: number; ecc: Ecc; max: number };
  codeH: number;
  metaH: number;
}

/**
 * The one container layout, parameterised per size: tight identifier plate top-left (kind caption
 * beside it), the name, then the comma-separated content list flowing down as many rows as fit,
 * full width above the QR and narrower beside it, leaving the QR bottom-right and the short code,
 * parent path (and header meta) bottom-left untouched.
 */
export function containerLayout(f: LabelFields, size: Size, p: ContainerScale): Primitive[] {
  const out: Primitive[] = [];
  const M = edgeMargin(size), W = size.w, H = size.h, W2 = W - 2 * M;

  const plate = idPlate(out, { x: M, y: M, maxW: W2, h: p.plateH }, f, { pad: p.pad, capH: p.capH, idMin: p.idMin });

  // footer geometry first, so the list knows where to stop
  const q = qrFit(0, 0, p.qr.side, f.qr_url, p.qr.ecc, p.qr.max);
  const qrTop = q ? H - M - q.reserve : H - M;
  let leftW = W2;
  if (q) { q.prim.x = W - M - q.side; q.prim.y = qrTop; out.push(q.prim); leftW = W2 - q.side - p.pad * 2; }
  const footH = footerHeight(f, p.codeH, p.metaH);
  footerBlock(out, M, H - M, leftW, f, p.codeH, p.metaH);
  const footTop = H - M - footH;

  // name: beside the plate (wrapping, one overflow line under it) when there is room, else under it
  let y: number;
  const beside = nameBesidePlate(out, f, { x: M, y: M, w: W2, plateW: plate.w, plateH: p.plateH, capBottom: plate.capBottom, pad: p.pad }, { maxH: p.name.maxH, minH: p.name.minH });
  if (beside !== null) y = beside;
  else {
    y = M + p.plateH + Math.round(p.pad * 1.2);
    const nb = nameBlock(M, y, f.name, W2, p.name.maxH, p.name.minH, p.name.wrapH);
    push(out, ...nb.prims);
    if (nb.height) y += nb.height + Math.round(p.pad * 1.1);
  }

  // content list: rows full width down to the QR, then beside the QR down to the footer text.
  // The row height is the largest (<= maxLineH) at which every term still fits; otherwise the
  // smallest, which gives the most rows and a "+N" tail.
  const terms = contentTerms(f);
  if (terms.length) {
    const gapAboveQr = Math.round(p.pad * 0.8);
    const rowsAt = (lh: number) => {
      const rows: Array<{ y: number; w: number }> = [];
      const step = lh + Math.round(lh * (p.lineGap / p.lineH));
      for (let ry = y; ry + lh <= qrTop - gapAboveQr; ry += step) rows.push({ y: ry, w: W2 });
      let ry = rows.length ? rows[rows.length - 1].y + step : y;
      for (; ry + lh <= footTop - gapAboveQr; ry += step) rows.push({ y: ry, w: leftW });
      return rows;
    };
    let lh = p.lineH, rows = rowsAt(lh), texts = packFlow(terms, rows.map((r) => r.w), lh, lh);
    for (let cand = even(p.maxLineH ?? p.lineH); cand > p.lineH; cand -= 4) {
      const r = rowsAt(cand);
      const packed = packFlowInfo(terms, r.map((x) => x.w), cand, cand);
      if (packed.complete) { lh = cand; rows = r; texts = packed.rows; break; }
    }
    texts.forEach((t, i) => push(out, line(M, rows[i].y, lh, t, rows[i].w)));
  }
  return out;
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
