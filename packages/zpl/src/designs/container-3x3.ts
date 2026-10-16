/**
 * Box label (3x3 nominal: 900x900), in the spirit of docs/reference/box_3x3.zpl: rounded outer
 * frame, header band with kind/header line, big name and a zone cell; parent path; CONTENTS/QTY
 * table; QR (>= 260 dots) in the right column with the short code under it; Code 128 + date footer.
 */
import type { LabelFields } from '@inventory/shared';
import type { Primitive, Size } from '../primitives.js';
import { capCentre, clamp, even, fitted, joinParts, line, marginFor, push, qrFit, upper } from './common.js';
import { code128Width } from '../code128.js';

export function container3x3(f: LabelFields, size: Size): Primitive[] {
  const out: Primitive[] = [];
  const M = marginFor(size), W = size.w, H = size.h, W2 = W - 2 * M, H2 = H - 2 * M;
  const frameTh = clamp(Math.round(W2 * 0.007), 4, 8);
  out.push({ t: 'box', x: M, y: M, w: W2, h: H2, th: frameTh, r: 2 });
  const bandH = clamp(even(H * 0.2), 80, 220);
  // band with rounded top corners (matches the frame) and square bottom corners
  out.push({ t: 'box', x: M, y: M, w: W2, h: bandH, th: Math.min(W2, bandH), r: 2 });
  out.push({ t: 'box', x: M, y: M + Math.round(bandH / 2), w: W2, h: bandH - Math.round(bandH / 2), th: Math.min(W2, bandH - Math.round(bandH / 2)), r: 0 });
  const pad = clamp(Math.round(W2 * 0.045), 16, 48);
  const ix = M + pad, iw = W2 - 2 * pad;
  let bandRight = ix + iw;
  if (f.zone_code) {
    const cell = bandH - 2 * Math.round(bandH * 0.12);
    const cx = ix + iw - cell, cy = M + Math.round(bandH * 0.12);
    out.push({ t: 'box', x: cx, y: cy, w: cell, h: cell, th: clamp(Math.round(cell * 0.05), 3, 8), r: 2, rev: true });
    const zf = fitted(cx + 8, 0, f.zone_code, cell - 16, even(cell * 0.78), 24, { align: 'C', rev: true, minCondense: 0.7 });
    if (zf) { zf.y = capCentre(cy + cell / 2, zf.h); push(out, zf); }
    bandRight = cx - pad;
  }
  const smallH = clamp(even(bandH * 0.18), 22, 40);
  push(out, line(ix, M + Math.round(bandH * 0.14), smallH, joinParts(upper(f.container_kind), f.header_text), bandRight - ix, { rev: true }));
  const nameTop = M + Math.round(bandH * 0.14) + smallH + 8;
  push(out, fitted(ix, nameTop, f.name, bandRight - ix, even(M + bandH - Math.round(bandH * 0.12) - nameTop), 28, { rev: true, minCondense: 0.75 }));

  let y = M + bandH + Math.round(H * 0.03);
  const pathH = clamp(even(H * 0.036), 22, 40);
  push(out, line(ix, y, pathH, f.parent_path, iw));
  y += pathH + Math.round(H * 0.03);

  // footer: Code 128 + date line (from the bottom)
  const dateH = clamp(even(H * 0.03), 22, 32);
  const bcH = clamp(even(H * 0.1), 60, 120);
  const dateY = H - M - frameTh - Math.round(H * 0.02) - dateH;
  const bcY = dateY - 10 - bcH;
  const code = f.short_code;
  const bcModule = clamp(Math.floor((iw * 0.5) / code128Width(code)), 3, 5);
  out.push({ t: 'code128', x: ix, y: bcY, height: bcH, module: bcModule, data: code });
  push(out, line(ix, dateY, dateH, joinParts(code, f.printed_date, f.owner_initials, upper(f.container_kind)), iw));
  const footerTop = bcY - Math.round(H * 0.025);
  out.push({ t: 'line', x: ix, y: footerTop, len: iw, th: 4, dir: 'h' });

  // right column: QR with the short code under it
  const qrSide = Math.min(Math.round(iw * 0.34), Math.round((footerTop - y) * 0.6));
  const q = qrFit(0, y, qrSide, f.qr_url, 'Q', 8);
  let leftW = iw;
  if (q) {
    q.prim.x = ix + iw - q.side; out.push(q.prim);
    push(out, fitted(q.prim.x, y + q.reserve + 6, code, q.side, clamp(even(q.side * 0.2), 24, 60), 22, { align: 'C', role: 'code' }));
    leftW = iw - q.side - pad;
  }

  // contents table
  const hdrH = clamp(even(H * 0.034), 22, 36);
  push(out, line(ix, y, hdrH, 'CONTENTS', leftW * 0.6));
  push(out, line(ix, y, hdrH, 'QTY', leftW, { align: 'R' }));
  out.push({ t: 'line', x: ix, y: y + hdrH + 10, len: leftW, th: 4, dir: 'h' });
  y += hdrH + 24;
  const rowH = clamp(even(H * 0.038), 22, 44);
  const pitch = rowH + Math.round(rowH * 0.6);
  const qtyW = Math.round(rowH * 2.2);
  const bottom = footerTop - Math.round(H * 0.015);
  for (const c of (f.contents ?? []).slice(0, 8)) {
    if (y + rowH > bottom) break;
    push(out, line(ix, y, rowH, (c.isChild ? '> ' : '') + c.text, leftW - qtyW - 8, { w: rowH - 2 }));
    push(out, line(ix, y, rowH, c.qty, leftW, { align: 'R' }));
    out.push({ t: 'line', x: ix, y: y + rowH + Math.round((pitch - rowH) / 2) - 1, len: leftW, th: 3, dir: 'h' });
    y += pitch;
  }
  return out;
}
