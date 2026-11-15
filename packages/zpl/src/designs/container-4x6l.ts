/**
 * Container label, 4x6 landscape (laid out 1800x1200 and rotated onto the 4x6 media): the same
 * layout as the portrait label on a wider page, so the content rows are long: tight identifier
 * plate top-left, name, comma separated contents, QR bottom-right, short code + path bottom-left.
 */
import type { LabelFields } from '@inventory/shared';
import type { Primitive, Size } from '../primitives.js';
import { clamp, containerLayout, even } from './common.js';

export function container4x6l(f: LabelFields, size: Size): Primitive[] {
  const unit = Math.min(size.h, size.w / 1.5); // 1200 on the nominal layout
  const lineH = clamp(even(unit * 0.056), 30, 72);
  return containerLayout(f, size, {
    plateH: clamp(even(size.h * 0.31), 160, 420),
    capH: clamp(even(unit * 0.034), 24, 44),
    idMin: 120,
    pad: Math.round(unit * 0.025),
    name: { maxH: clamp(even(unit * 0.115), 50, 140), minH: clamp(even(unit * 0.08), 40, 96), wrapH: clamp(even(unit * 0.07), 36, 84) },
    lineH,
    lineGap: Math.round(lineH * 0.25),
    maxLineH: clamp(even(unit * 0.085), 40, 104),
    qr: { side: Math.round(unit * 0.31), ecc: 'Q', max: 10 },
    codeH: clamp(even(unit * 0.07), 40, 84),
    metaH: clamp(even(unit * 0.03), 24, 36),
  });
}
