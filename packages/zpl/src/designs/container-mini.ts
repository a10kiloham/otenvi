/**
 * Compact container label for bags/reels/envelopes/compartments on item-sized media
 * (1x1, 2x1, 1x0.5). Band with kind + zone + short code, name as large as fits, parent path, QR,
 * first content lines, printed date.
 */
import type { LabelFields } from '@inventory/shared';
import type { Primitive, Size } from '../primitives.js';
import { band, capCentre, clamp, even, fitted, joinParts, line, marginFor, measureText, push, qrBudget, qrFit, upper } from './common.js';

export function containerMini(f: LabelFields, size: Size): Primitive[] {
  const out: Primitive[] = [];
  const M = marginFor(size), W = size.w, H = size.h, W2 = W - 2 * M;
  const tall = H >= 200;
  let y = M;
  if (tall) {
    const bandH = clamp(even(H * 0.16), 36, 72);
    const b = band(out, M, M, W2, bandH, 'solid');
    const th = clamp(even(bandH * 0.5), 22, 40);
    const codeW = measureText(f.short_code, th);
    push(out, line(b.inner.x, capCentre(M + bandH / 2, th), th, joinParts(upper(f.container_kind), f.zone_code), b.inner.w - codeW - 12, { rev: true }));
    push(out, line(b.inner.x, capCentre(M + bandH / 2, th), th, f.short_code, b.inner.w, { rev: true, align: 'R', role: 'code' }));
    y = M + bandH + 8;
  }
  const qrSide = qrBudget(Math.min(Math.round(W2 * 0.45), Math.round(H * (tall ? 0.42 : 0.84))), tall ? H - y - 40 : H - 2 * M - 2, f.qr_url, 'M');
  const q = qrFit(0, 0, qrSide, f.qr_url, 'M', 8);
  const qrTop = tall ? H - M - (q ? q.reserve : 0) : Math.round((H - (q ? q.reserve : 0)) / 2);
  if (q) { q.prim.x = tall ? M : W - M - q.side; q.prim.y = qrTop; out.push(q.prim); }
  const nameW = tall ? W2 : (q ? q.prim.x - 10 : W - M) - M;
  const pathH = clamp(even(H * 0.08), 22, 28);
  const nameZoneH = tall ? qrTop - 8 - y - pathH - 4 : H - 2 * M - pathH - 4;
  const nf = fitted(M, y, f.name, nameW, clamp(even(nameZoneH), 28, 110), 26, { minCondense: 0.75 });
  if (nf) { nf.y = y + Math.round((nameZoneH - nf.h) / 2); push(out, nf); }
  const kindCode = joinParts(f.short_code, upper(f.container_kind));
  const pathText = tall ? f.parent_path : measureText(kindCode, pathH) <= nameW ? kindCode : f.short_code;
  push(out, line(M, tall ? qrTop - 8 - pathH : H - M - pathH, pathH, pathText, nameW));
  if (tall) {
    const cx = M + (q ? q.side + 12 : 0), cw = W - M - cx;
    let cy = qrTop;
    const lh = clamp(even(H * 0.08), 22, 28);
    for (const c of (f.contents ?? []).slice(0, 3)) {
      if (cy + lh > H - M - 20 - 6) break;
      push(out, line(cx, cy, lh, (c.isChild ? '> ' : '') + c.text, cw));
      cy += lh + 2;
    }
    push(out, line(cx, H - M - 20, 20, f.printed_date, cw, { align: 'R', role: 'code' }));
  }
  return out;
}
