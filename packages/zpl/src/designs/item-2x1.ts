/**
 * Pictorial item label (2x1 nominal: 600x300). Left column pictogram (screw profile + drive, or
 * component outline), primary dimension huge, secondary, detail lines; QR at the right with the
 * short code, category code and quantity stacked under it.
 */
import type { LabelFields } from '@inventory/shared';
import type { Primitive, Size } from '../primitives.js';
import { clamp, detailLines, even, fitted, joinParts, line, push, qrBudget, qrFit, qtyText, splitFastenerPrimary } from './common.js';
import { compose } from '../pictograms/index.js';

export function item2x1(f: LabelFields, size: Size): Primitive[] {
  const out: Primitive[] = [];
  const W = size.w, H = size.h;
  const M = clamp(Math.round(Math.min(W, H) * 0.08), 16, 48);
  const colW = Math.round(W * 0.25);
  out.push(...compose(f.pictogram, f.params ?? {}, { x: M, y: M, w: colW, h: H - 2 * M }, { code: f.category_code }));

  // QR column at the right
  const qrSide = qrBudget(Math.min(Math.round(H * 0.42), Math.round(W * 0.22)), H - 2 * M - 2, f.qr_url, 'M');
  const q = qrFit(0, M, qrSide, f.qr_url, 'M', 8);
  const qrX = W - M - (q ? q.side : 0);
  if (q) { q.prim.x = qrX; out.push(q.prim); }
  const rcX = qrX, rcW = W - M - rcX;
  const bottom = H - M;
  const codeH = clamp(even(H * 0.08), 18, 28);
  const qtyH = clamp(even(H * 0.12), 24, 44);
  const catH = clamp(even(H * 0.08), 22, 30);
  push(out, fitted(rcX, bottom - qtyH, qtyText(f), rcW, qtyH, 22, { align: 'R' }));
  const catY = bottom - qtyH - 6 - catH;
  const codeY = M + (q ? q.reserve : 0) + 2;
  if (codeY + codeH <= catY - 4) {
    push(out, line(rcX, catY, catH, joinParts(f.category_code, f.package), rcW, { align: 'R' }));
    push(out, line(rcX, codeY, codeH, f.short_code, rcW, { align: 'R', role: 'code' }));
  } else {
    // not enough height for both: the short code wins over the category line
    push(out, line(rcX, Math.max(codeY, catY), codeH, f.short_code, rcW, { align: 'R', role: 'code' }));
  }

  // text block
  const tx = M + colW + Math.round(W * 0.03), tw = qrX - Math.round(W * 0.03) - tx;
  const split = splitFastenerPrimary(f);
  const primary = split ? split[0] : f.primary_value || f.name;
  const secondary = split ? split[1] : f.line2;
  const details = split ? detailLines(f) : ([f.line3, joinParts(f.manufacturer, f.mpn)].filter(Boolean) as string[]);
  const detailH = clamp(even(H * 0.1), 22, 32);
  const avail = H - 2 * M;
  const nDet = Math.min(2, details.length);
  const detBlock = nDet * (detailH + 4);
  const secMax = secondary ? clamp(even(avail * 0.24), 24, 64) : 0;
  const priMax = clamp(even(avail - detBlock - (secondary ? secMax + 6 : 0) - 4), 40, 140);
  let y = M;
  const pf = fitted(tx, y, primary, tw, priMax, 36, { minCondense: 0.75 });
  if (pf) { push(out, pf); y += pf.h + 6; }
  if (secondary) {
    const sf = fitted(tx, y, secondary, tw, secMax, 24, { minCondense: 0.8 });
    if (sf) { push(out, sf); y += sf.h + 6; }
  }
  let dy = Math.max(y, H - M - nDet * (detailH + 4) + 4);
  for (let i = 0; i < nDet; i++) {
    if (dy + detailH > H - M) break;
    push(out, line(tx, dy, detailH, details[i], tw));
    dy += detailH + 4;
  }
  return out;
}
