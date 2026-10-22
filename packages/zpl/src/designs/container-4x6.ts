/**
 * Container label, 4x6 portrait (1200x1800), designed to be read across a room: a black plate with
 * the box identifier (zone code, else the short code) as large as the width allows, the name in
 * large type, one or two content lines, and a phone-scannable QR (mag 10) with the human short
 * code. The parent path and the printed date (plus header text / initials when set) are quiet lines.
 */
import type { LabelFields } from '@inventory/shared';
import type { Primitive, Size } from '../primitives.js';
import { clamp, contentLines, even, footerBlock, idPlate, marginFor, nameBlock, push, qrFit } from './common.js';

export function container4x6(f: LabelFields, size: Size): Primitive[] {
  const out: Primitive[] = [];
  const M = marginFor(size), W = size.w, H = size.h, W2 = W - 2 * M;
  const unit = Math.min(W, H / 1.5); // 1200 on the nominal label; everything scales from it
  const pad = Math.round(unit * 0.033);

  // identifier plate
  const plateH = clamp(even(H * 0.37), 160, 700);
  idPlate(out, { x: M, y: M, w: W2, h: plateH }, f, { pad, capH: clamp(even(unit * 0.034), 24, 44), idMin: 120 });

  // footer: QR bottom-right, short code + quiet lines bottom-left
  const q = qrFit(0, 0, Math.round(unit * 0.31), f.qr_url, 'Q', 10);
  const footH = q ? q.reserve : Math.round(unit * 0.2);
  const footTop = H - M - footH;
  let leftW = W2;
  if (q) { q.prim.x = W - M - q.side; q.prim.y = footTop; out.push(q.prim); leftW = W2 - q.side - pad; }
  footerBlock(out, M, H - M, leftW, f, clamp(even(unit * 0.08), 40, 96), clamp(even(unit * 0.03), 24, 40));
  const ruleY = footTop - Math.round(unit * 0.03);
  out.push({ t: 'line', x: M, y: ruleY, len: W2, th: 4, dir: 'h' });

  // name + contents between plate and footer
  let y = M + plateH + Math.round(unit * 0.04);
  const nb = nameBlock(M, y, f.name, W2, clamp(even(unit * 0.14), 60, 170), clamp(even(unit * 0.09), 40, 110), clamp(even(unit * 0.085), 40, 104));
  push(out, ...nb.prims);
  if (nb.height) y += nb.height + Math.round(unit * 0.04);
  const lineH = clamp(even(unit * 0.08), 32, 96);
  const limit = ruleY - Math.round(unit * 0.025);
  if (limit - y >= lineH) {
    const cl = contentLines(f, M, y, W2, lineH, clamp(even(lineH * 0.6), 24, lineH), Math.round(lineH * 0.3));
    push(out, ...cl.prims.filter((p) => p.y + p.h <= limit)); // never spill into the footer
  }
  return out;
}
