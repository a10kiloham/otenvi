/**
 * Compact container label (4x2 nominal: 1200x600): band with kind/header line and the name,
 * zone-code cell at the right of the band, parent path, 3-4 content lines with counts, QR at the
 * bottom right, short code + kind + printed date bottom left.
 */
import type { LabelFields } from '@inventory/shared';
import type { Primitive, Size } from '../primitives.js';
import { capCentre, clamp, even, fitted, joinParts, line, marginFor, push, qrFit, upper } from './common.js';

export function container4x2(f: LabelFields, size: Size): Primitive[] {
  const out: Primitive[] = [];
  const M = marginFor(size), W = size.w, H = size.h, W2 = W - 2 * M;
  const bandH = clamp(even(H * 0.24), 72, 180);
  out.push({ t: 'box', x: M, y: M, w: W2, h: bandH, th: Math.min(W2, bandH), r: 0 });
  const pad = Math.round(bandH * 0.18);
  let bandRight = M + W2 - pad;
  if (f.zone_code) {
    const cell = bandH - 2 * Math.round(bandH * 0.1);
    const cx = M + W2 - Math.round(bandH * 0.1) - cell, cy = M + Math.round(bandH * 0.1);
    out.push({ t: 'box', x: cx, y: cy, w: cell, h: cell, th: clamp(Math.round(cell * 0.05), 3, 8), r: 2, rev: true });
    const zf = fitted(cx + 8, 0, f.zone_code, cell - 16, even(cell * 0.78), 24, { align: 'C', rev: true, minCondense: 0.7 });
    if (zf) { zf.y = capCentre(cy + cell / 2, zf.h); push(out, zf); }
    bandRight = cx - pad;
  }
  const smallH = clamp(even(bandH * 0.2), 22, 40);
  push(out, line(M + pad, M + Math.round(bandH * 0.12), smallH, joinParts(upper(f.container_kind), f.header_text), bandRight - M - pad, { rev: true }));
  const nameTop = M + Math.round(bandH * 0.12) + smallH + 6;
  push(out, fitted(M + pad, nameTop, f.name, bandRight - M - pad, even(M + bandH - Math.round(bandH * 0.1) - nameTop), 28, { rev: true, minCondense: 0.75 }));

  let y = M + bandH + Math.round(H * 0.03);
  const pathH = clamp(even(H * 0.055), 22, 40);
  push(out, line(M, y, pathH, f.parent_path, W2));
  y += pathH + Math.round(H * 0.035);

  const metaH = clamp(even(H * 0.045), 22, 32);
  const codeH = clamp(even(H * 0.08), 28, 64);
  const metaY = H - M - metaH;
  const codeY = metaY - 6 - codeH;

  const qrSide = Math.min(Math.round(H * 0.5), 264);
  const q = qrFit(0, 0, qrSide, f.qr_url, 'Q', 8);
  if (q) { q.prim.x = W - M - q.side; q.prim.y = H - M - q.reserve; out.push(q.prim); }
  const colW = (q ? q.prim.x - Math.round(W * 0.03) : W - M) - M;

  push(out, line(M, codeY, codeH, f.short_code, Math.round(colW * 0.6), { role: 'code' }));
  push(out, line(M, metaY, metaH, joinParts(upper(f.container_kind), f.printed_date, f.owner_initials), colW));

  const rowH = clamp(even(H * 0.06), 22, 40);
  const pitch = rowH + Math.round(rowH * 0.6);
  const bottom = codeY - Math.round(H * 0.03);
  const qtyW = Math.round(rowH * 2.4);
  const rows = f.contents ?? [];
  for (const c of rows) {
    if (y + rowH > bottom) break;
    push(out, line(M, y, rowH, (c.isChild ? '> ' : '') + c.text, colW - qtyW - 8));
    push(out, line(M, y, rowH, c.qty, colW, { align: 'R' }));
    out.push({ t: 'line', x: M, y: y + rowH + Math.round((pitch - rowH) / 2) - 1, len: colW, th: 3, dir: 'h' });
    y += pitch;
  }
  return out;
}
