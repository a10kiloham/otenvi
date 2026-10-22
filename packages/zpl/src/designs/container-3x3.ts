/**
 * Container label, 3x3 (900x900): identifier plate on top, name, two content lines, QR (>= 6-dot
 * modules, 7 when it fits) bottom-right with the short code and the quiet path/date lines left.
 */
import type { LabelFields } from '@inventory/shared';
import type { Primitive, Size } from '../primitives.js';
import { clamp, contentLines, even, footerBlock, idPlate, marginFor, nameBlock, push, qrFit } from './common.js';

export function container3x3(f: LabelFields, size: Size): Primitive[] {
  const out: Primitive[] = [];
  const M = marginFor(size), W = size.w, H = size.h, W2 = W - 2 * M;
  const unit = Math.min(W, H);
  const pad = Math.round(unit * 0.03);

  // identifier plate
  const plateH = clamp(even(H * 0.33), 120, 420);
  idPlate(out, { x: M, y: M, w: W2, h: plateH }, f, { pad, capH: clamp(even(unit * 0.032), 22, 36), idMin: 80 });

  // footer: QR bottom-right, code + quiet lines left
  const q = qrFit(0, 0, Math.round(unit * 0.26), f.qr_url, 'M', 10);
  const footH = q ? q.reserve : Math.round(unit * 0.18);
  const footTop = H - M - footH;
  let leftW = W2;
  if (q) { q.prim.x = W - M - q.side; q.prim.y = footTop; out.push(q.prim); leftW = W2 - q.side - pad; }
  footerBlock(out, M, H - M, leftW, f, clamp(even(unit * 0.072), 32, 72), clamp(even(unit * 0.03), 22, 32));
  const ruleY = footTop - Math.round(unit * 0.03);
  out.push({ t: 'line', x: M, y: ruleY, len: W2, th: 3, dir: 'h' });

  // name + contents
  let y = M + plateH + Math.round(unit * 0.03);
  const nb = nameBlock(M, y, f.name, W2, clamp(even(unit * 0.1), 44, 100), clamp(even(unit * 0.07), 32, 70), clamp(even(unit * 0.06), 30, 60));
  push(out, ...nb.prims);
  if (nb.height) y += nb.height + Math.round(unit * 0.026);
  const lineH = clamp(even(unit * 0.054), 28, 56);
  const limit = ruleY - Math.round(unit * 0.02);
  if (limit - y >= lineH) {
    const cl = contentLines(f, M, y, W2, lineH, clamp(even(lineH * 0.6), 22, lineH), Math.round(lineH * 0.28));
    push(out, ...cl.prims.filter((p) => p.y + p.h <= limit));
  }
  return out;
}
