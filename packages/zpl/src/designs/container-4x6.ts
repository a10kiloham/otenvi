/**
 * Container label, 4x6 portrait (1200x1800), read across a room: a tight black plate with the box
 * identifier (zone code, else the short code) in white, the name in large type, then the comma
 * separated contents flowing down as many rows as fit (full width, then beside the QR), a
 * phone-scannable QR (mag 10) bottom-right with the human short code and parent path bottom-left.
 */
import type { LabelFields } from '@inventory/shared';
import type { Primitive, Size } from '../primitives.js';
import { clamp, containerLayout, even } from './common.js';

export function container4x6(f: LabelFields, size: Size): Primitive[] {
  const unit = Math.min(size.w, size.h / 1.5); // 1200 on the nominal label; everything scales from it
  const lineH = clamp(even(unit * 0.056), 30, 72);
  return containerLayout(f, size, {
    plateH: clamp(even(size.h * 0.21), 160, 420),
    capH: clamp(even(unit * 0.034), 24, 44),
    idMin: 120,
    pad: Math.round(unit * 0.025),
    name: { maxH: clamp(even(unit * 0.125), 56, 150), minH: clamp(even(unit * 0.08), 40, 96), wrapH: clamp(even(unit * 0.075), 36, 90) },
    lineH,
    lineGap: Math.round(lineH * 0.25),
    maxLineH: clamp(even(unit * 0.085), 40, 104),
    qr: { side: Math.round(unit * 0.31), ecc: 'Q', max: 10 },
    codeH: clamp(even(unit * 0.07), 40, 84),
    metaH: clamp(even(unit * 0.03), 24, 36),
  });
}
