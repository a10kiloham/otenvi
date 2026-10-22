/**
 * Primitive list -> ZPL II.
 *
 * Command reference (Zebra ZPL II Programming Guide, P1012728-010 rev. A unless noted):
 *   ^XA/^XZ   start/end format                          ^CI28  UTF-8 encoding (p.150; a = 28)
 *   ^PWa      print width in dots                       ^LLy   label length in dots
 *   ^LHx,y    label home                                ^PON   print orientation normal
 *   ^MNa      media tracking (Y = non-continuous web)   ^MMa   print mode (T = tear-off)
 *   ^MTa      media type (T = thermal transfer, D = direct thermal)         (p.245)
 *   ^PRp,s,b  print rate in ips (print, slew, backfeed; 2-14 on ZD621 300dpi; we send p only)
 *   ~SD##     set darkness 00-30 (absolute; ^MD is relative)                (p.330)
 *   ^PQq      print quantity
 *   ^FOx,y    field origin         ^FS field separator   ^FR field reverse print (XOR with what is under it)
 *   ^A0o,h,w  scalable font 0 (CG Triumvirate Bold Condensed), orientation N, height/width in dots (10-32000)
 *   ^FBa,b,c,d,e field block: width, max lines, line spacing delta, justification L/C/R/J, hanging indent (p.191)
 *   ^FH\      field hex indicator: `_xx` escapes a byte (UTF-8 bytes under ^CI28)            (p.199)
 *   ^GBw,h,t,c,r graphic box: width, height, border thickness (t >= min(w,h) fills), color B/W, rounding 0-8 (p.218)
 *   ^GCd,t,c  graphic circle: diameter 3-4095, border thickness 2-4095, color               (p.220)
 *   ^GEw,h,t,c graphic ellipse                                                               (p.222)
 *   ^GDw,h,t,c,o graphic diagonal line: w/h 3-32000, thickness, color, orientation R(/) or L(\) (p.221)
 *   ^BYw,r,h  bar code field defaults: module width 1-10, wide/narrow ratio, height         (p.141)
 *   ^BCo,h,f,g,e,m Code 128: orientation, height, interpretation line Y/N, line above Y/N, UCC check Y/N, mode N/U/A/D (p.73)
 *   ^BQa,b,c,d QR: orientation, model 2, magnification 1-10, ECC H/Q/M/L; ^FD<ecc>A,<data> = automatic input (p.108)
 *   ^BXo,h,s,c,r,f,g,a Data Matrix: orientation, module height, quality 200, columns, rows, format, escape, aspect (p.120)
 *
 * Nothing here ever emits ^GF/~DG (no bitmaps) — enforced by lint.ts.
 */
import { asciiSafe, labelSafe } from '@inventory/shared';
import type { Primitive, Size, TextPrim } from './primitives.js';

export interface EmitOptions {
  /** 0-30 (~SD). Omitted in 'reference' prologue. */
  darkness?: number;
  /** print speed in ips (^PR) */
  speed?: number;
  copies?: number;
  /** substitute Ω→R, µ→u, ×→x for printers lacking the glyphs */
  asciiSafe?: boolean;
  /** 'standard' (default) = full thermal-transfer prologue; 'reference' = the minimal prologue of docs/reference/labels.py */
  prologue?: 'standard' | 'reference';
  /** thermal transfer (default true) or direct thermal */
  thermalTransfer?: boolean;
  /** line ending (default '\n') */
  eol?: string;
}

/** Characters that must be hex-escaped inside ^FD under ^FH: ^ ~ _ \ and control chars. */
const NEEDS_HEX = /[\^~_\\\x00-\x1f\x7f]/;

const utf8 = new TextEncoder();

/** Escape text for ^FD. Returns the (possibly ^FH-prefixed) command fragment. */
export function fieldData(s: string): string {
  if (!NEEDS_HEX.test(s)) return `^FD${s}`;
  let out = '';
  for (const ch of s) {
    if (NEEDS_HEX.test(ch)) {
      if (/[\x00-\x1f\x7f]/.test(ch)) continue; // drop control characters
      for (const b of utf8.encode(ch)) out += '_' + b.toString(16).toUpperCase().padStart(2, '0');
    } else out += ch;
  }
  return `^FH\\^FD${out}`;
}

/** Normalise a string for font 0: glyph substitutions, flatten whitespace. */
export function prepareText(s: string, ascii: boolean): string {
  let t = labelSafe(String(s)).replace(/[\r\n\t]+/g, ' ');
  if (ascii) t = asciiSafe(t);
  return t;
}

function emitText(p: TextPrim, ascii: boolean): string {
  const s = prepareText(p.s, ascii);
  const fr = p.rev ? '^FR' : '';
  const w = p.w ?? p.h;
  const align = p.align ?? 'L';
  const o = p.rot ?? 'N';
  if (align === 'L' && !p.width) return `^FO${p.x},${p.y}${fr}^A0${o},${p.h},${w}${fieldData(s)}^FS`;
  return `^FO${p.x},${p.y}${fr}^A0${o},${p.h},${w}^FB${p.width},${p.maxLines ?? 1},${p.lineSpacing ?? 0},${align},0${fieldData(s)}^FS`;
}

export function emitPrimitive(p: Primitive, opts: EmitOptions = {}): string {
  const ascii = !!opts.asciiSafe;
  switch (p.t) {
    case 'text': return emitText(p, ascii);
    case 'box': return `^FO${p.x},${p.y}${p.rev ? '^FR' : ''}^GB${p.w},${p.h},${p.th},B,${p.r ?? 0}^FS`;
    case 'line': return p.dir === 'h'
      ? `^FO${p.x},${p.y}${p.rev ? '^FR' : ''}^GB${p.len},${p.th},${p.th},B,0^FS`
      : `^FO${p.x},${p.y}${p.rev ? '^FR' : ''}^GB${p.th},${p.len},${p.th},B,0^FS`;
    case 'circle': return `^FO${p.x},${p.y}${p.rev ? '^FR' : ''}^GC${p.d},${p.th},B^FS`;
    case 'ellipse': return `^FO${p.x},${p.y}${p.rev ? '^FR' : ''}^GE${p.w},${p.h},${p.th},B^FS`;
    case 'diagonal': return `^FO${p.x},${p.y}${p.rev ? '^FR' : ''}^GD${p.w},${p.h},${p.th},B,${p.dir}^FS`;
    // ^BQ/^BX symbols are drawn ^BY-height dots below the field origin (default 10; measured on
    // Labelary: a preceding ^BY4,3,90 moves the QR down 90 dots). Reset the height to 1 first so the
    // symbol sits at ^FO (+1 dot = QR_Y_SLACK). The 'reference' prologue keeps the raw form.
    case 'qr': { const ecc = p.ecc ?? 'Q'; return `${opts.prologue === 'reference' ? '' : '^BY2,3,1'}^FO${p.x},${p.y}^BQN,2,${p.mag},${ecc}^FD${ecc}A,${p.data}^FS`; }
    case 'code128': return `^FO${p.x},${p.y}^BY${p.module},3,${p.height}^BC${p.rot ?? 'N'},${p.height},${p.text ? 'Y' : 'N'},N,N,A^FD${p.data}^FS`;
    case 'datamatrix': return `${opts.prologue === 'reference' ? '' : '^BY2,3,1'}^FO${p.x},${p.y}^BX${p.rot ?? 'N'},${p.module},200,0,0,6,~,1^FD${p.data}^FS`;
  }
}

/** Full label: prologue + primitives + ^PQ + ^XZ. `size` is the physical label (^PW/^LL), never the rotated layout. */
export function emitZpl(prims: Primitive[], size: Size, opts: EmitOptions = {}): string {
  const eol = opts.eol ?? '\n';
  const out: string[] = ['^XA', '^CI28', `^PW${size.w}`, `^LL${size.h}`, '^LH0,0', '^PON', '^MNY'];
  if ((opts.prologue ?? 'standard') === 'reference') {
    out.push('^MMT');
  } else {
    out.push(opts.thermalTransfer === false ? '^MTD' : '^MTT', '^MMT');
    if (opts.speed) out.push(`^PR${Math.max(2, Math.min(14, Math.round(opts.speed)))}`);
    if (opts.darkness !== undefined && opts.darkness !== null) out.push(`~SD${String(Math.max(0, Math.min(30, Math.round(opts.darkness)))).padStart(2, '0')}`);
  }
  for (const p of prims) out.push(emitPrimitive(p, opts));
  out.push(`^PQ${Math.max(1, Math.round(opts.copies ?? 1))}`);
  out.push('^XZ');
  return out.join(eol) + eol;
}
