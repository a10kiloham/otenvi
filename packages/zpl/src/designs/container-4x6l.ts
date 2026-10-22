/**
 * Container label, 4x6 landscape (laid out 1800x1200 and rotated onto the 4x6 media): a full-height
 * identifier plate on the left; the name and one or two content lines at the top of the right
 * column; QR on the right edge with the short code and the quiet path/date lines beside it.
 */
import type { LabelFields } from '@inventory/shared';
import type { Primitive, Size } from '../primitives.js';
import { clamp, contentLines, even, footerBlock, idPlate, marginFor, nameBlock, push, qrFit } from './common.js';

export function container4x6l(f: LabelFields, size: Size): Primitive[] {
  const out: Primitive[] = [];
  const M = marginFor(size), W = size.w, H = size.h, H2 = H - 2 * M;
  const unit = Math.min(H, W / 1.5); // 1200 on the nominal layout
  const pad = Math.round(unit * 0.033);

  // identifier plate (left column, full height)
  const plateW = clamp(even(W * 0.36), 300, 800);
  idPlate(out, { x: M, y: M, w: plateW, h: H2 }, f, { pad, capH: clamp(even(unit * 0.034), 24, 44), idMin: 120 });

  // right column: QR bottom-right, code + quiet lines beside it
  const rx = M + plateW + Math.round(unit * 0.045), rw = W - M - rx;
  const q = qrFit(0, 0, Math.round(unit * 0.31), f.qr_url, 'Q', 10);
  const footH = q ? q.reserve : Math.round(unit * 0.2);
  const footTop = H - M - footH;
  let leftW = rw;
  if (q) { q.prim.x = W - M - q.side; q.prim.y = footTop; out.push(q.prim); leftW = rw - q.side - pad; }
  footerBlock(out, rx, H - M, leftW, f, clamp(even(unit * 0.08), 40, 96), clamp(even(unit * 0.03), 24, 40));
  const ruleY = footTop - Math.round(unit * 0.03);
  out.push({ t: 'line', x: rx, y: ruleY, len: rw, th: 4, dir: 'h' });

  // name, then contents
  let y = M + Math.round(unit * 0.01);
  const nb = nameBlock(rx, y, f.name, rw, clamp(even(unit * 0.12), 50, 150), clamp(even(unit * 0.08), 40, 100), clamp(even(unit * 0.075), 36, 92));
  push(out, ...nb.prims);
  if (nb.height) y += nb.height + Math.round(unit * 0.04);
  const lineH = clamp(even(unit * 0.07), 32, 84);
  const limit = ruleY - Math.round(unit * 0.025);
  if (limit - y >= lineH) {
    const cl = contentLines(f, rx, y, rw, lineH, clamp(even(lineH * 0.6), 24, lineH), Math.round(lineH * 0.3));
    push(out, ...cl.prims.filter((p) => p.y + p.h <= limit));
  }
  return out;
}
