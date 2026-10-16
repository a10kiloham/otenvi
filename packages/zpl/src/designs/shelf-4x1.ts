/**
 * Shelf strip (4x1 nominal: 1200x300): zone code reversed in a square at the left, name huge,
 * kind + parent path, Code 128 of the short code with the code and date beside it, small QR right.
 */
import type { LabelFields } from '@inventory/shared';
import type { Primitive, Size } from '../primitives.js';
import { capCentre, clamp, even, fitted, joinParts, line, marginFor, push, qrFit, upper } from './common.js';
import { code128Width } from '../code128.js';

export function shelf4x1(f: LabelFields, size: Size): Primitive[] {
  const out: Primitive[] = [];
  const M = marginFor(size), W = size.w, H = size.h, H2 = H - 2 * M;
  let x = M;
  if (f.zone_code) {
    out.push({ t: 'box', x: M, y: M, w: H2, h: H2, th: H2, r: 1 });
    const zf = fitted(M + 10, 0, f.zone_code, H2 - 20, even(H2 * 0.8), 28, { align: 'C', rev: true, minCondense: 0.7 });
    if (zf) { zf.y = capCentre(M + H2 / 2, zf.h); push(out, zf); }
    x = M + H2 + Math.round(W * 0.025);
  }
  const q = qrFit(0, M, Math.min(H2 - 10, Math.round(W * 0.16)), f.qr_url, 'Q', 6);
  let right = W - M;
  if (q) {
    q.prim.x = W - M - q.side; out.push(q.prim);
    const codeH = clamp(even(H2 * 0.1), 18, 28);
    if (q.reserve + 4 + codeH <= H2) push(out, line(q.prim.x, M + q.reserve + 4, codeH, f.short_code, q.side, { align: 'C', role: 'code' }));
    right = q.prim.x - Math.round(W * 0.025);
  }
  const tw = right - x;
  const pathH = clamp(even(H2 * 0.14), 22, 36);
  const bcH = clamp(even(H2 * 0.34), 40, 100);
  const nameMax = even(H2 - pathH - bcH - 20);
  const nf = fitted(x, M, f.name, tw, nameMax, 32, { minCondense: 0.7 });
  push(out, nf);
  push(out, line(x, M + (nf ? nf.h : 0) + 8, pathH, joinParts(upper(f.container_kind), f.parent_path), tw));
  const bcModule = clamp(Math.floor((tw * 0.45) / code128Width(f.short_code)), 3, 5);
  const by = H - M - bcH;
  out.push({ t: 'code128', x, y: by, height: bcH, module: bcModule, data: f.short_code });
  const bcW = code128Width(f.short_code) * bcModule;
  const mx = x + bcW + 24, mw = tw - bcW - 24;
  const codeH = clamp(even(bcH * 0.34), 22, 32), dateH = clamp(even(bcH * 0.26), 20, 24);
  push(out, line(mx, by + bcH - dateH - 4 - codeH, codeH, f.short_code, mw));
  push(out, line(mx, by + bcH - dateH, dateH, joinParts(f.printed_date, f.owner_initials), mw, { role: 'code' }));
  return out;
}
