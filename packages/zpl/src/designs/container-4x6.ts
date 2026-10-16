/**
 * Storage/crate label (4x6 nominal: 1200x1800), in the spirit of docs/reference/storage_4x6.zpl:
 * header band with the header text, huge name, short code line and zone cells (ancestor zone
 * codes, then this container's); parent path; CONTENTS/QTY table in one or two columns (children
 * first); footer with the QR (mag 10, ECC H), Code 128 of the short code, short code, printed date.
 */
import type { LabelFields } from '@inventory/shared';
import type { Primitive, Size } from '../primitives.js';
import { capCentre, clamp, even, fitted, joinParts, line, marginFor, push, qrFit, upper } from './common.js';
import { code128Width } from '../code128.js';

export function container4x6(f: LabelFields, size: Size): Primitive[] {
  const out: Primitive[] = [];
  const M = marginFor(size), W = size.w, H = size.h, W2 = W - 2 * M;
  const bandH = clamp(even(H * 0.167), 120, 360);
  out.push({ t: 'box', x: M, y: M, w: W2, h: bandH, th: Math.min(W2, bandH), r: 0 });
  const pad = Math.round(bandH * 0.13);
  const cells = (f.zone_cells && f.zone_cells.length ? f.zone_cells : f.zone_code ? [{ label: upper(f.container_kind), code: f.zone_code }] : []).slice(-3);
  const cellH = Math.round(bandH * 0.6), cellW = Math.round(cellH * 0.94), gap = Math.round(cellW * 0.18);
  let bandRight = M + W2 - pad;
  if (cells.length) {
    const total = cells.length * cellW + (cells.length - 1) * gap;
    let cx = M + W2 - pad - total;
    const cy = M + Math.round((bandH - cellH) / 2);
    for (const c of cells) {
      out.push({ t: 'box', x: cx, y: cy, w: cellW, h: cellH, th: clamp(Math.round(cellH * 0.03), 3, 8), r: 2, rev: true });
      const lh = clamp(even(cellH * 0.17), 22, 40);
      push(out, line(cx, cy + Math.round(cellH * 0.09), lh, upper(c.label).slice(0, 10), cellW, { align: 'C', rev: true }));
      const cf = fitted(cx + 10, 0, c.code, cellW - 20, even(cellH * 0.62), 28, { align: 'C', rev: true, minCondense: 0.7 });
      if (cf) { cf.y = cy + Math.round(cellH * 0.09) + lh + Math.round((cellH - lh - Math.round(cellH * 0.09) - cf.h) / 2); push(out, cf); }
      cx += cellW + gap;
    }
    bandRight = M + W2 - pad - total - pad;
  }
  const textW = bandRight - (M + pad);
  const smallH = clamp(even(bandH * 0.15), 24, 48);
  push(out, line(M + pad, M + Math.round(bandH * 0.12), smallH, joinParts(f.header_text, upper(f.container_kind)), textW, { rev: true }));
  const lineH = clamp(even(bandH * 0.12), 22, 40);
  const line3Y = M + bandH - Math.round(bandH * 0.12) - lineH;
  push(out, line(M + pad, line3Y, lineH, joinParts(f.short_code, f.zone_code ? `ZONE ${f.zone_code}` : ''), textW, { rev: true }));
  const nameTop = M + Math.round(bandH * 0.12) + smallH + 8;
  const nf = fitted(M + pad, nameTop, f.name, textW, even(line3Y - 10 - nameTop), 36, { rev: true, minCondense: 0.7 });
  if (nf) { nf.y = nameTop + Math.round((line3Y - 10 - nameTop - nf.h) / 2); push(out, nf); }

  // footer geometry (from the bottom)
  const footH = clamp(Math.round(H * 0.21), 200, 380);
  const fy = H - M - footH;
  out.push({ t: 'line', x: M, y: fy - Math.round(H * 0.017), len: W2, th: 6, dir: 'h' });
  const q = qrFit(M, fy, footH - 10, f.qr_url, 'H', 10);
  if (q) out.push(q.prim);
  const bx = M + (q ? q.side + Math.round(W * 0.04) : 0), bw = W - M - bx;
  const capH = clamp(even(footH * 0.095), 22, 36);
  push(out, line(bx, fy + 10, capH, `${upper(f.container_kind)} ID`, bw));
  const bcH = clamp(even(footH * 0.45), 60, 170);
  const bcModule = clamp(Math.floor(bw / code128Width(f.short_code)), 3, 5);
  out.push({ t: 'code128', x: bx, y: fy + 10 + capH + 14, height: bcH, module: bcModule, data: f.short_code });
  const codeH = clamp(even(footH * 0.12), 24, 44);
  const codeY = fy + 10 + capH + 14 + bcH + 20;
  push(out, line(bx, codeY, codeH, f.short_code, bw, { w: codeH - 4 }));
  const metaH = clamp(even(footH * 0.085), 22, 32);
  push(out, line(bx, Math.min(codeY + codeH + 20, H - M - metaH), metaH, joinParts(`PRINTED ${f.printed_date}`, f.owner_initials, f.header_text), bw));

  // path + contents
  let y = M + bandH + Math.round(H * 0.025);
  const pathH = clamp(even(H * 0.024), 24, 44);
  push(out, line(M, y, pathH, f.parent_path, W2));
  y += pathH + Math.round(H * 0.025);
  const hdrH = clamp(even(H * 0.022), 24, 40);
  const rows = f.contents ?? [];
  const bottom = fy - Math.round(H * 0.017) - 20;
  const rowH1 = clamp(even(H * 0.024), 24, 44), pitch1 = rowH1 + Math.round(rowH1 * 1.1);
  const perColSingle = Math.max(1, Math.floor((bottom - (y + hdrH + 50)) / pitch1));
  const twoCol = rows.length > perColSingle;
  const colGap = Math.round(W2 * 0.04);
  const colW = twoCol ? Math.round((W2 - colGap) / 2) : W2;
  const cols = twoCol ? [M, M + colW + colGap] : [M];
  for (const cx of cols) {
    push(out, line(cx, y, hdrH, 'CONTENTS', colW * 0.6));
    push(out, line(cx, y, hdrH, 'QTY', colW, { align: 'R' }));
    out.push({ t: 'line', x: cx, y: y + hdrH + 16, len: colW, th: 6, dir: 'h' });
  }
  y += hdrH + 16 + 6 + 28;
  const rowH = twoCol ? clamp(even(H * 0.02), 22, 36) : rowH1;
  const pitch = twoCol ? rowH + Math.round(rowH * 0.8) : pitch1;
  const perColFit = Math.max(1, Math.floor((bottom - y) / pitch));
  // balance the two columns so the right one is never left empty
  const perCol = twoCol ? Math.max(1, Math.min(perColFit, Math.ceil(rows.length / 2))) : perColFit;
  const qtyW = Math.round(rowH * 2.6);
  rows.slice(0, perCol * cols.length).forEach((c, i) => {
    const col = cols[Math.floor(i / perCol)], ry = y + (i % perCol) * pitch;
    if (col === undefined) return;
    push(out, line(col, ry, rowH, (c.isChild ? '> ' : '') + c.text, colW - qtyW - 8, { w: rowH - 2 }));
    push(out, line(col, ry, rowH, c.qty, colW, { align: 'R' }));
    out.push({ t: 'line', x: col, y: ry + rowH + Math.round((pitch - rowH) / 2) - 1, len: colW, th: 3, dir: 'h' });
  });
  return out;
}
