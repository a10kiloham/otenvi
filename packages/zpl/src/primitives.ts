/**
 * Label primitives. Everything is in integer printer dots (12 dots/mm at 300 dpi), origin top-left.
 * A label is described ONCE as a list of primitives; `emitZpl()` and `renderSvg()` both consume
 * the same list, so the preview is an honest map of what the printer draws.
 *
 * Runs in Node and React Native: no fs, no Buffer, no DOM.
 */

import { qrModules, dataMatrixModules } from './qr.js';
import { code128Width } from './code128.js';

export type Align = 'L' | 'C' | 'R';

/**
 * Vertical offset of ^BQ/^BX symbols below the field origin: the printer draws them ^BY-height dots
 * down (default 10). The emitter resets ^BY height to 1 before every QR, so layouts reserve 2 dots.
 */
export const QR_Y_SLACK = 2;

export interface Size { w: number; h: number }
/** Field rotation: 'R' = 90° clockwise (ZPL ^A0R / ^BCR / ^BXR). ^FO stays the top-left of the rotated field. */
export type Rot = 'R';
export interface Box { x: number; y: number; w: number; h: number }

export interface TextPrim {
  t: 'text';
  x: number; y: number;
  /** font height in dots (^A0 h) */
  h: number;
  /** font width in dots (^A0 w); defaults to h */
  w?: number;
  s: string;
  align?: Align;
  /** field-block width; required for C/R alignment and for wrapping */
  width?: number;
  /** white-on-black (^FR) */
  rev?: boolean;
  /** ^FB max lines (default 1 when width is set) */
  maxLines?: number;
  /** ^FB extra line spacing in dots */
  lineSpacing?: number;
  /** 'code' = short code / tiny caption (min 18 dots), 'body' (default, min 22) */
  role?: 'code' | 'body';
  /** rotated 90° clockwise (text reads top to bottom); set by rotatePrimitives() */
  rot?: Rot;
}
export interface BoxPrim {
  t: 'box';
  x: number; y: number; w: number; h: number;
  /** border thickness; th >= min(w,h) means solid fill */
  th: number;
  /** corner rounding 0-8 (^GB) */
  r?: number;
  rev?: boolean;
}
export interface LinePrim {
  t: 'line';
  x: number; y: number;
  /** length along `dir` */
  len: number;
  /** thickness */
  th: number;
  dir: 'h' | 'v';
  rev?: boolean;
}
export interface CirclePrim {
  t: 'circle';
  x: number; y: number;
  /** diameter */
  d: number;
  /** ring thickness; th >= d/2 means solid */
  th: number;
  rev?: boolean;
}
export interface EllipsePrim {
  t: 'ellipse';
  x: number; y: number; w: number; h: number;
  th: number;
  rev?: boolean;
}
export interface DiagonalPrim {
  t: 'diagonal';
  x: number; y: number; w: number; h: number;
  th: number;
  /** 'R' = bottom-left to top-right (like /), 'L' = top-left to bottom-right (like \) */
  dir: 'R' | 'L';
  rev?: boolean;
}
export interface QrPrim {
  t: 'qr';
  x: number; y: number;
  /** module size in dots (^BQ magnification 1-10) */
  mag: number;
  data: string;
  ecc?: 'L' | 'M' | 'Q' | 'H';
}
export interface Code128Prim {
  t: 'code128';
  x: number; y: number;
  height: number;
  /** narrow bar width in dots (^BY) */
  module: number;
  data: string;
  /** print the interpretation line (default false) */
  text?: boolean;
  rot?: Rot;
}
export interface DataMatrixPrim {
  t: 'datamatrix';
  x: number; y: number;
  /** module size in dots (^BX element height) */
  module: number;
  data: string;
  rot?: Rot;
}

export type Primitive = TextPrim | BoxPrim | LinePrim | CirclePrim | EllipsePrim | DiagonalPrim | QrPrim | Code128Prim | DataMatrixPrim;

/* ---------- constructors (terse, like the reference labels.py) ---------- */
export const text = (x: number, y: number, h: number, s: string, o: Partial<Omit<TextPrim, 't' | 'x' | 'y' | 'h' | 's'>> = {}): TextPrim => ({ t: 'text', x, y, h, s, ...o });
export const box = (x: number, y: number, w: number, h: number, th: number, r = 0, rev = false): BoxPrim => ({ t: 'box', x, y, w, h, th, r, rev });
/** solid black rectangle */
export const rect = (x: number, y: number, w: number, h: number, r = 0, rev = false): BoxPrim => box(x, y, w, h, Math.min(w, h), r, rev);
export const hline = (x: number, y: number, len: number, th: number, rev = false): LinePrim => ({ t: 'line', x, y, len, th, dir: 'h', rev });
export const vline = (x: number, y: number, len: number, th: number, rev = false): LinePrim => ({ t: 'line', x, y, len, th, dir: 'v', rev });
export const circle = (x: number, y: number, d: number, th: number, rev = false): CirclePrim => ({ t: 'circle', x, y, d, th, rev });
export const disc = (x: number, y: number, d: number, rev = false): CirclePrim => circle(x, y, d, Math.ceil(d / 2), rev);
export const ellipse = (x: number, y: number, w: number, h: number, th: number, rev = false): EllipsePrim => ({ t: 'ellipse', x, y, w, h, th, rev });
export const diagonal = (x: number, y: number, w: number, h: number, th: number, dir: 'R' | 'L', rev = false): DiagonalPrim => ({ t: 'diagonal', x, y, w, h, th, dir, rev });
export const qr = (x: number, y: number, mag: number, data: string, ecc: QrPrim['ecc'] = 'Q'): QrPrim => ({ t: 'qr', x, y, mag, data, ecc });
export const code128 = (x: number, y: number, height: number, module: number, data: string, withText = false): Code128Prim => ({ t: 'code128', x, y, height, module, data, text: withText });
export const datamatrix = (x: number, y: number, module: number, data: string): DataMatrixPrim => ({ t: 'datamatrix', x, y, module, data });

/* ---------- geometry ---------- */

/** Bounding box of a primitive (text uses the field block width or an estimate from h). */
export function bounds(p: Primitive, measure?: (p: TextPrim) => number): Box {
  switch (p.t) {
    case 'text': {
      const w = p.width ?? (measure ? measure(p) : Math.round(p.s.length * (p.w ?? p.h) * 0.55));
      const lines = p.maxLines ?? 1;
      const h = p.h * lines + (p.lineSpacing ?? 0) * (lines - 1);
      return p.rot ? { x: p.x, y: p.y, w: h, h: w } : { x: p.x, y: p.y, w, h };
    }
    case 'box': return { x: p.x, y: p.y, w: p.w, h: p.h };
    case 'line': return p.dir === 'h' ? { x: p.x, y: p.y, w: p.len, h: p.th } : { x: p.x, y: p.y, w: p.th, h: p.len };
    case 'circle': return { x: p.x, y: p.y, w: p.d, h: p.d };
    case 'ellipse': return { x: p.x, y: p.y, w: p.w, h: p.h };
    case 'diagonal': return { x: p.x, y: p.y, w: p.w, h: p.h };
    // ^BQ symbols print QR_Y_SLACK dots below the field origin (see emit-zpl.ts)
    case 'qr': { const n = qrModules(p.data, p.ecc ?? 'Q'); return { x: p.x, y: p.y, w: p.mag * n, h: p.mag * n + QR_Y_SLACK }; }
    case 'code128': { let w: number; try { w = code128Width(p.data) * p.module; } catch { w = p.module * 11 * (p.data.length + 3); } return p.rot ? { x: p.x, y: p.y, w: p.height, h: w } : { x: p.x, y: p.y, w, h: p.height }; }
    case 'datamatrix': { const n = dataMatrixModules(p.data); return { x: p.x, y: p.y, w: p.module * n, h: p.module * n }; }
  }
}

/**
 * Rotate a primitive list laid out on `layout` (e.g. 1800×1200 landscape) 90° clockwise into the
 * physical label (1200×1800). Boxes/lines/ellipses swap their axes, diagonals flip, text and 1D
 * barcodes get `rot: 'R'` (^A0R/^BCR: field origin = top-left of the rotated field, verified on
 * Labelary), QR/Data Matrix are square and simply move. A point (x, y) maps to (layout.h - y - h, x).
 */
export function rotatePrimitives(prims: Primitive[], layout: Size, measure?: (p: TextPrim) => number): Primitive[] {
  const H = layout.h;
  const rx = (y: number, h: number) => H - y - h;
  return prims.map((p): Primitive => {
    switch (p.t) {
      case 'text': {
        const b = bounds(p, measure);
        return { ...p, x: rx(p.y, b.h), y: p.x, rot: 'R' };
      }
      case 'box': return { ...p, x: rx(p.y, p.h), y: p.x, w: p.h, h: p.w };
      case 'line': return p.dir === 'h'
        ? { ...p, x: rx(p.y, p.th), y: p.x, dir: 'v' }
        : { ...p, x: rx(p.y, p.len), y: p.x, dir: 'h' };
      case 'circle': return { ...p, x: rx(p.y, p.d), y: p.x };
      case 'ellipse': return { ...p, x: rx(p.y, p.h), y: p.x, w: p.h, h: p.w };
      case 'diagonal': return { ...p, x: rx(p.y, p.h), y: p.x, w: p.h, h: p.w, dir: p.dir === 'R' ? 'L' : 'R' };
      case 'qr': { const b = bounds(p); return { ...p, x: rx(p.y, b.w), y: p.x }; }
      case 'code128': return { ...p, x: rx(p.y, p.height), y: p.x, rot: 'R' };
      case 'datamatrix': { const b = bounds(p); return { ...p, x: rx(p.y, b.h), y: p.x, rot: 'R' }; }
    }
  });
}

export interface ValidateOptions {
  /** minimum distance from the label edge for any ink (default 12) */
  margin?: number;
  /** minimum rule/outline thickness (default 3) */
  minRule?: number;
  /** minimum QR module (default 4) */
  minQrMag?: number;
  /** minimum 1D module (default 3) */
  minBarModule?: number;
  /** minimum Data Matrix module (default 4) */
  minDmModule?: number;
  /** minimum text heights */
  minCodeText?: number;
  minBodyText?: number;
  /** text width measurer (for bounds) */
  measure?: (p: TextPrim) => number;
}

const isInt = (n: unknown) => typeof n === 'number' && Number.isInteger(n);

/** Returns a list of human-readable problems; empty = valid. */
export function validatePrimitives(prims: Primitive[], size: Size, opts: ValidateOptions = {}): string[] {
  const margin = opts.margin ?? 12, minRule = opts.minRule ?? 3, minQr = opts.minQrMag ?? 4, minBar = opts.minBarModule ?? 3, minDm = opts.minDmModule ?? 4;
  const minCode = opts.minCodeText ?? 18, minBody = opts.minBodyText ?? 22;
  const errs: string[] = [];
  prims.forEach((p, i) => {
    const tag = `#${i} ${p.t}`;
    for (const [k, v] of Object.entries(p)) {
      if (typeof v === 'number' && !Number.isInteger(v)) errs.push(`${tag}: ${k}=${v} is not an integer`);
    }
    const b = bounds(p, opts.measure);
    if (!isInt(b.x) || !isInt(b.y)) return;
    if (b.x < margin || b.y < margin || b.x + b.w > size.w - margin || b.y + b.h > size.h - margin) {
      errs.push(`${tag} at ${b.x},${b.y} ${b.w}x${b.h} breaks the ${margin}-dot margin of ${size.w}x${size.h}`);
    }
    switch (p.t) {
      case 'text': {
        const min = p.role === 'code' ? minCode : minBody;
        if (p.h < min) errs.push(`${tag} "${p.s}" height ${p.h} < ${min}`);
        if ((p.w ?? p.h) < 10) errs.push(`${tag} width ${p.w} < 10`);
        if ((p.align === 'C' || p.align === 'R') && !p.width) errs.push(`${tag} align ${p.align} needs width`);
        if (p.s.length === 0) errs.push(`${tag} empty string`);
        break;
      }
      case 'box':
        if (p.w < 1 || p.h < 1) errs.push(`${tag} degenerate ${p.w}x${p.h}`);
        if (p.th < Math.min(p.w, p.h) && p.th < minRule) errs.push(`${tag} outline ${p.th} < ${minRule}`);
        if ((p.r ?? 0) < 0 || (p.r ?? 0) > 8) errs.push(`${tag} rounding ${p.r} outside 0-8`);
        break;
      case 'line':
        if (p.th < minRule) errs.push(`${tag} thickness ${p.th} < ${minRule}`);
        if (p.len < 1) errs.push(`${tag} length ${p.len}`);
        break;
      case 'circle':
        if (p.d < 3) errs.push(`${tag} diameter ${p.d} < 3`);
        if (p.th < Math.ceil(p.d / 2) && p.th < minRule) errs.push(`${tag} ring ${p.th} < ${minRule}`);
        break;
      case 'ellipse':
        if (p.w < 3 || p.h < 3) errs.push(`${tag} ${p.w}x${p.h} < 3`);
        if (p.th < Math.ceil(Math.min(p.w, p.h) / 2) && p.th < minRule) errs.push(`${tag} ring ${p.th} < ${minRule}`);
        break;
      case 'diagonal':
        if (p.w < 3 || p.h < 3) errs.push(`${tag} ${p.w}x${p.h} < 3 (^GD minimum)`);
        if (p.th < minRule) errs.push(`${tag} thickness ${p.th} < ${minRule}`);
        break;
      case 'qr':
        if (p.mag < minQr) errs.push(`${tag} magnification ${p.mag} < ${minQr}`);
        if (p.mag > 10) errs.push(`${tag} magnification ${p.mag} > 10 (^BQ maximum)`);
        if (!p.data) errs.push(`${tag} empty data`);
        break;
      case 'code128':
        if (p.module < minBar) errs.push(`${tag} module ${p.module} < ${minBar}`);
        if (p.module > 10) errs.push(`${tag} module ${p.module} > 10 (^BY maximum)`);
        if (p.height < 30) errs.push(`${tag} height ${p.height} < 30`);
        if (!/^[\x20-\x7e]+$/.test(p.data) || /[>^~]/.test(p.data)) errs.push(`${tag} data must be printable ASCII without > ^ ~`);
        break;
      case 'datamatrix':
        if (p.module < minDm) errs.push(`${tag} module ${p.module} < ${minDm}`);
        if (!p.data) errs.push(`${tag} empty data`);
        break;
    }
  });
  return errs;
}

/** True when every primitive lies inside `b` (used by pictogram tests). */
export function insideBox(prims: Primitive[], b: Box, measure?: (p: TextPrim) => number): string[] {
  const errs: string[] = [];
  prims.forEach((p, i) => {
    const pb = bounds(p, measure);
    if (pb.x < b.x || pb.y < b.y || pb.x + pb.w > b.x + b.w || pb.y + pb.h > b.y + b.h) errs.push(`#${i} ${p.t} ${pb.x},${pb.y} ${pb.w}x${pb.h} outside ${b.x},${b.y} ${b.w}x${b.h}`);
  });
  return errs;
}
