/**
 * Container label, 3x3 (900x900): the portrait layout scaled down: tight identifier plate, name,
 * comma separated contents over as many rows as fit, QR (8-dot modules when the URL allows)
 * bottom-right with the short code and parent path beside it.
 */
import type { LabelFields } from '@inventory/shared';
import type { Primitive, Size } from '../primitives.js';
import { clamp, containerLayout, even } from './common.js';

export function container3x3(f: LabelFields, size: Size): Primitive[] {
  const unit = Math.min(size.w, size.h);
  const lineH = clamp(even(unit * 0.05), 26, 48);
  return containerLayout(f, size, {
    plateH: clamp(even(size.h * 0.28), 120, 270),
    capH: clamp(even(unit * 0.032), 22, 32),
    idMin: 80,
    pad: Math.round(unit * 0.022),
    name: { maxH: clamp(even(unit * 0.1), 44, 92), minH: clamp(even(unit * 0.066), 32, 60), wrapH: clamp(even(unit * 0.06), 30, 54) },
    lineH,
    lineGap: Math.round(lineH * 0.22),
    maxLineH: clamp(even(unit * 0.072), 32, 68),
    qr: { side: Math.round(unit * 0.3), ecc: 'M', max: 8 },
    codeH: clamp(even(unit * 0.064), 32, 60),
    metaH: clamp(even(unit * 0.03), 22, 28),
  });
}
