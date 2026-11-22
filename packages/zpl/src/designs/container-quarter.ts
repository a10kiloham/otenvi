/**
 * Container label on a quarter of the media: only the top-left quarter of a 3x3 is printed (450x450
 * of the 900x900 label, 1.5 x 1.5 in), for a container too small for a whole label. The other three
 * quarters stay blank and are cut off by hand along the two guide lines.
 *
 * The quarter is the 3x3 layout scaled down: identifier plate, name, comma separated contents over
 * as many rows as fit, QR bottom-right with the short code and parent path beside it.
 */
import type { LabelFields } from '@inventory/shared';
import type { Primitive, Size } from '../primitives.js';
import { clamp, containerLayout, edgeMargin, even } from './common.js';

/** Thickness of the cut guides (the thinnest rule the printer draws cleanly). */
const GUIDE = 3;
/** Extra room between the print and the two cut lines (2 mm in all): a cut by hand is easily a millimetre out. */
const CUT_CLEAR = 12;

/** The part of the media that is printed and kept: its top-left quarter. */
export function quarterOf(size: Size): Size {
  return { w: Math.floor(size.w / 2), h: Math.floor(size.h / 2) };
}

export function containerQuarter(f: LabelFields, size: Size): Primitive[] {
  const q = quarterOf(size);
  const area: Size = { w: q.w - CUT_CLEAR, h: q.h - CUT_CLEAR };
  const unit = Math.min(area.w, area.h);
  const lineH = clamp(even(unit * 0.058), 26, 40);
  const out = containerLayout(f, area, {
    plateH: clamp(even(area.h * 0.26), 96, 200),
    capH: clamp(even(unit * 0.05), 22, 32),
    idMin: 56,
    pad: Math.round(unit * 0.022),
    name: { maxH: clamp(even(unit * 0.11), 40, 80), minH: clamp(even(unit * 0.075), 32, 56), wrapH: clamp(even(unit * 0.07), 30, 50) },
    lineH,
    lineGap: Math.round(lineH * 0.2),
    maxLineH: clamp(even(unit * 0.075), 30, 56),
    qr: { side: Math.round(unit * 0.34), ecc: 'M', max: 6 },
    codeH: clamp(even(unit * 0.075), 32, 56),
    metaH: clamp(even(unit * 0.05), 22, 28),
  });
  // where to cut: one line down the middle of the label and one across, each just outside the quarter
  const m = edgeMargin(q);
  out.push({ t: 'line', x: q.w, y: m, len: q.h + GUIDE - m, th: GUIDE, dir: 'v' });
  out.push({ t: 'line', x: m, y: q.h, len: q.w - m, th: GUIDE, dir: 'h' });
  return out;
}
