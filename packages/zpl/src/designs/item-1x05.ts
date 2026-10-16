/**
 * Compartment label (1x0.5 nominal: 300x150): primary value large, tiny pictogram, short code and
 * quantity; QR at the right when a 4-dot module fits, otherwise short code only.
 */
import type { LabelFields } from '@inventory/shared';
import type { Primitive, Size } from '../primitives.js';
import { clamp, even, fitted, joinParts, line, marginFor, measureText, push, qrFit, qtyText } from './common.js';
import { compose } from '../pictograms/index.js';

export function item1x05(f: LabelFields, size: Size): Primitive[] {
  const out: Primitive[] = [];
  const M = marginFor(size), W = size.w, H = size.h;
  const q = qrFit(0, 0, Math.min(H - 2 * M - 10, Math.round(W * 0.4)), f.qr_url, 'M', 6);
  if (q) { q.prim.x = W - M - q.side; q.prim.y = Math.round((H - q.reserve) / 2); out.push(q.prim); }
  const tx = M, tw = (q ? q.prim.x - 10 : W - M) - tx;
  const rowH = clamp(even(H * 0.3), 36, 56);
  const topH = H - 2 * M - rowH - 4;
  const pf = fitted(tx, M, f.primary_value || f.name, tw, clamp(even(topH), 28, 96), 26, { minCondense: 0.75 });
  if (pf) { pf.y = M + Math.round((topH - pf.h) / 2); push(out, pf); }
  const ry = H - M - rowH;
  out.push(...compose(f.pictogram, f.params ?? {}, { x: tx, y: ry, w: rowH, h: rowH }, { code: f.category_code }));
  const cx = tx + rowH + 8, cw = tw - rowH - 8;
  const codeH = clamp(even(rowH * 0.42), 18, 24);
  const codeLine = measureText(joinParts(f.short_code, f.category_code), codeH) <= cw ? joinParts(f.short_code, f.category_code) : f.short_code;
  push(out, line(cx, ry, codeH, codeLine, cw, { role: 'code' }));
  const qh = clamp(even(rowH * 0.46), 22, 28);
  const qtyLine = measureText(joinParts(qtyText(f), f.package), qh) <= cw ? joinParts(qtyText(f), f.package) : qtyText(f);
  push(out, line(cx, ry + rowH - qh, qh, qtyLine, cw));
  return out;
}
