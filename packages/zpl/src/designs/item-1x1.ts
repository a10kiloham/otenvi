/**
 * Item label, square-ish sizes (1x1 nominal: 300x300). Band with category code + package and a
 * white pictogram, primary value as large as fits, QR bottom-left, right column with the secondary
 * line(s) / MPN / quantity / short code. Never shows a location.
 */
import type { LabelFields } from '@inventory/shared';
import type { Primitive, Size } from '../primitives.js';
import { band, capCentre, clamp, even, fitted, joinParts, line, lines, marginFor, push, qrBudget, qrFit, qtyText } from './common.js';
import { compose } from '../pictograms/index.js';

export function item1x1(f: LabelFields, size: Size): Primitive[] {
  const out: Primitive[] = [];
  const M = marginFor(size), W = size.w, H = size.h, W2 = W - 2 * M;
  const bandH = clamp(even(H * 0.18), 40, 96);
  const b = band(out, M, M, W2, bandH, f.label_style);
  const picto = clamp(Math.min(bandH - 14, b.inner.h - 4), 20, 80);
  const textW = b.inner.w - picto - 10;
  const bandText = joinParts(f.category_code || f.category_name, f.package);
  const th = clamp(even(bandH * 0.52), 22, 48);
  push(out, line(b.inner.x, capCentre(b.inner.y + b.inner.h / 2, th), th, bandText, textW, { rev: b.textRev }));
  const pb = { x: b.inner.x + b.inner.w - picto, y: b.inner.y + Math.round((b.inner.h - picto) / 2), w: picto, h: picto };
  out.push(...compose(f.pictogram, f.params ?? {}, pb, { rev: b.textRev, code: f.category_code }));

  // QR bottom-left (ECC M keeps a 34-byte URL at 29 modules)
  const qrSide = qrBudget(Math.min(Math.round(W2 * 0.45), Math.round(H * 0.42)), Math.min(W2 - 60, H - M - bandH - 40), f.qr_url, 'M');
  const q = qrFit(M, 0, qrSide, f.qr_url, 'M', 8);
  const qrTop = H - M - (q ? q.reserve : 0);
  if (q) { q.prim.y = qrTop; out.push(q.prim); }

  // primary value between band and the QR row
  const zoneTop = M + bandH + 6, zoneBottom = qrTop - 6;
  const zoneH = zoneBottom - zoneTop;
  const primary = f.primary_value || f.name;
  const pf = fitted(M, 0, primary, W2, clamp(even(zoneH), 36, 120), 32, { align: 'C', minCondense: 0.75 });
  if (pf) { pf.y = zoneTop + Math.round((zoneH - pf.h) / 2); push(out, pf); }

  // right column beside the QR: secondary (wrapped), then qty and short code anchored at the bottom
  const cx = M + (q ? q.side + 12 : 0), cw = W - M - cx;
  const bottom = H - M;
  const codeH = clamp(even(H * 0.08), 18, 28);
  const qtyH = clamp(even(H * 0.11), 24, 40);
  push(out, line(cx, bottom - codeH, codeH, f.short_code, cw, { align: 'R', role: 'code' }));
  const qty = qtyText(f);
  const qtyY = bottom - codeH - 4 - qtyH;
  if (qty) push(out, fitted(cx, qtyY, qty, cw, qtyH, 22, { align: 'R' }));
  const secBottom = (qty ? qtyY : bottom - codeH) - 6;
  const small = clamp(even(H * 0.08), 22, 28);
  // drop the package from the secondary line when the band already shows it
  const sec = (f.line2 ?? '').split(' · ').filter((t) => t && t !== f.package).join(' · ');
  const maxLines = Math.max(1, Math.floor((secBottom - qrTop + 2) / (small + 2)));
  const block = lines(cx, qrTop, small, sec, cw, Math.min(2, maxLines), 2);
  push(out, ...block.prims);
  const third = joinParts(f.line3) || joinParts(f.manufacturer, f.mpn);
  const ty = qrTop + block.height + (block.height ? 4 : 0);
  if (third && ty + 22 <= secBottom) push(out, line(cx, ty, 22, third, cw));
  return out;
}
