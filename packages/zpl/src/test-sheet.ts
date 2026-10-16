/**
 * Calibration label per size: alignment frame on the 12-dot margin with corner ticks and centre
 * marks, the Ω µ × glyph line, a reversed band, font height ladder, rule-weight ladder, QR at
 * module sizes 3-6, a row of pictograms, Code 128 at modules 3/4 and a mm ruler. Wide sheets
 * (4x1, 4x2) put the text ladder on the left and the symbols on the right. The first thing to print
 * on a new printer; compare against the Labelary PNG. (The mag-3 QR is deliberately below the
 * production minimum; lint the sheet with minQrMag 3.) No ^FB is used: every string is truncated by
 * measurement so nothing can wrap and overprint.
 */
import type { Primitive, Size } from './primitives.js';
import { QR_Y_SLACK } from './primitives.js';
import { measureText, truncate } from './fit-text.js';
import { compose } from './pictograms/index.js';
import { code128Width } from './code128.js';
import { qrModules } from './qr.js';

export interface TestSheetOptions { name?: string; date?: string; url?: string }

export function testSheet(size: Size, opts: TestSheetOptions = {}): Primitive[] {
  const out: Primitive[] = [];
  const M = 12, W = size.w, H = size.h, W2 = W - 2 * M, H2 = H - 2 * M;
  const small = W2 < 400 || H2 < 200;
  const wide = !small && W2 >= 1.8 * H2;
  const tall = H2 >= 1400 && W2 >= 800;
  const bottomLimit = H - M - 10;
  const txt = (x: number, y: number, h: number, s: string, maxW: number, role?: 'code' | 'body'): Primitive => ({ t: 'text', x, y, h, s: truncate(s, maxW, h), role });

  // frame, corner ticks, centre marks
  out.push({ t: 'box', x: M, y: M, w: W2, h: H2, th: 3, r: 0 });
  const tick = small ? 18 : 36;
  for (const [cx, cy] of [[M, M], [W - M - tick, M], [M, H - M - tick], [W - M - tick, H - M - tick]] as const) {
    out.push({ t: 'line', x: cx, y: cy === M ? M : H - M - 3, len: tick, th: 3, dir: 'h' });
    out.push({ t: 'line', x: cx === M ? M : W - M - 3, y: cy, len: tick, th: 3, dir: 'v' });
  }
  const cm = small ? 12 : 24;
  out.push({ t: 'line', x: Math.round(W / 2) - 1, y: M, len: cm, th: 3, dir: 'v' });
  out.push({ t: 'line', x: Math.round(W / 2) - 1, y: H - M - cm, len: cm, th: 3, dir: 'v' });
  if (!small) {
    out.push({ t: 'line', x: M, y: Math.round(H / 2) - 1, len: cm, th: 3, dir: 'h' });
    out.push({ t: 'line', x: W - M - cm, y: Math.round(H / 2) - 1, len: cm, th: 3, dir: 'h' });
  }

  // header: title + glyph line across the full width
  const x0 = M + 10, iw = W2 - 20;
  let y = M + 10;
  const titleH = small ? 22 : 36;
  out.push(txt(x0, y, titleH, `TEST ${opts.name ?? `${W}x${H}`}  ${W}x${H} dots  12 dots/mm${opts.date ? '  ' + opts.date : ''}`, iw));
  y += titleH + (small ? 6 : 12);
  const glyphH = small ? 24 : 36;
  out.push(txt(x0, y, glyphH, small ? 'Ω µ × · ° 10 kΩ 100 nF M3×10' : 'Ω µ × · ° % @ 10 kΩ 100 nF M3×10 | ascii: kR uF x', iw));
  y += glyphH + (small ? 6 : 12);
  const top = y;

  /* ---- text column: reversed band, font ladder, rule ladder ---- */
  const colW = wide ? Math.round(iw * 0.5) - 12 : iw;
  const textCol = (x: number, y0: number, w: number): number => {
    let yy = y0;
    const bandH = small ? 34 : 56;
    if (yy + bandH < bottomLimit - 40) {
      out.push({ t: 'box', x, y: yy, w, h: bandH, th: bandH, r: 0 });
      const th = small ? 22 : 36;
      out.push({ t: 'text', x: x + 12, y: yy + Math.round((bandH - th * 0.75) / 2), h: th, s: truncate('REVERSED Ω µ × 0123456789 fine detail', w - 24, th), rev: true });
      yy += bandH + (small ? 6 : 12);
    }
    const ladder = small ? [18, 22, 28, 36] : tall ? [18, 22, 28, 36, 48, 72, 96, 130] : wide ? [18, 22, 28, 36, 48, 72] : [18, 22, 28, 36, 48, 72];
    for (const h of ladder) {
      if (yy + h > bottomLimit - (small ? 0 : 40)) break;
      out.push(txt(x, yy, h, `${h} Hamburgefonstiv 0123456789 Ω µ ×`, w, h < 22 ? 'code' : 'body'));
      yy += h + (small ? 4 : 8);
    }
    if (!small && yy + 60 < bottomLimit - 40) {
      let rx = x;
      for (const th of [3, 4, 6, 8, 12]) {
        if (rx + 120 > x + w) break;
        out.push({ t: 'line', x: rx, y: yy, len: 100, th, dir: 'h' });
        out.push({ t: 'text', x: rx, y: yy + 16, h: 18, s: `${th} dot`, role: 'code' });
        rx += 130;
      }
      if (rx + 200 <= x + w) {
        out.push({ t: 'box', x: rx, y: yy, w: 60, h: 40, th: 3, r: 0 });
        out.push({ t: 'box', x: rx + 80, y: yy, w: 60, h: 40, th: 40, r: 2 });
        out.push({ t: 'circle', x: rx + 160, y: yy, d: 40, th: 4 });
      }
      yy += 56;
    }
    return yy;
  };

  /* ---- symbol column: QR row, pictogram rows, Code 128 ---- */
  const symbolCol = (x: number, y0: number, w: number): number => {
    let yy = y0;
    const url = opts.url ?? 'https://otenvi.example.com/q/TEST1';
    const n = qrModules(url, 'M');
    let qx = x, rowH = 0;
    for (const mag of small ? [3, 4] : [3, 4, 5, 6]) {
      const side = n * mag;
      if (qx + side > x + w || yy + side + QR_Y_SLACK + 22 > bottomLimit) break;
      out.push({ t: 'qr', x: qx, y: yy, mag, data: url, ecc: 'M' });
      out.push({ t: 'text', x: qx, y: yy + side + QR_Y_SLACK + 2, h: 18, s: `QR ${mag}`, role: 'code' });
      qx += side + (small ? 10 : 20);
      rowH = Math.max(rowH, side + QR_Y_SLACK + 22);
    }
    // pictograms fill the space right of the QRs, wrapping within the QR row height
    const picto = ['screw-cap', 'screw-pan', 'nut', 'washer', 'resistor', 'capacitor', 'ic', 'connector', 'bearing', 'led', 'transistor', 'switch'];
    const ps = small ? 44 : tall ? 96 : 72;
    const samples: Record<string, Record<string, unknown>> = { 'screw-cap': { thread: 'M3', length: 0.01, drive: 'hex socket' }, 'screw-pan': { thread: 'M4', length: 0.016, drive: 'Torx' }, capacitor: { dielectric: 'electrolytic' }, ic: { package: 'DIP-8' }, connector: { pins: 4 } };
    const px0 = qx + (small ? 2 : 8);
    let px = px0, py = yy, used = 0;
    const rowLimit = yy + Math.max(rowH, ps);
    for (const name of picto) {
      if (px + ps > x + w) { px = px0; py += ps + (small ? 6 : 12); }
      if (px + ps > x + w || py + ps > rowLimit + (tall ? ps + 12 : 0) || py + ps > bottomLimit) break;
      out.push(...compose(name, samples[name] ?? {}, { x: px, y: py, w: ps, h: ps }));
      used = Math.max(used, py + ps - yy);
      px += ps + (small ? 6 : 12);
    }
    yy += Math.max(rowH, used) + (small ? 6 : 14);
    const data = 'C-TEST1';
    for (const module of small ? [3] : [3, 4]) {
      const h = small ? 40 : 70;
      if (yy + h > bottomLimit) break;
      const bw = code128Width(data) * module;
      if (x + bw > x + w) break;
      out.push({ t: 'code128', x, y: yy, height: h, module, data });
      const lbl = `Code 128 module ${module}`;
      if (x + bw + 16 + measureText(lbl, 22) <= x + w) out.push({ t: 'text', x: x + bw + 16, y: yy + h - 22, h: 22, s: lbl });
      yy += h + (small ? 6 : 10);
    }
    return yy;
  };

  let yEnd: number;
  if (wide) {
    const yl = textCol(x0, top, colW);
    const yr = symbolCol(x0 + colW + 24, top, iw - colW - 24);
    yEnd = Math.max(yl, yr);
  } else {
    const yl = textCol(x0, top, colW);
    yEnd = symbolCol(x0, yl + (small ? 4 : 10), iw);
  }

  // mm ruler along the bottom when there is room
  if (!small && yEnd + 60 < bottomLimit) {
    const ry = H - M - 30;
    for (let mm = 0, rx = M + 12; rx < W - M - 12; mm++, rx += 12) {
      const len = mm % 10 === 0 ? 24 : mm % 5 === 0 ? 16 : 8;
      out.push({ t: 'line', x: rx, y: ry + 24 - len, len, th: 3, dir: 'v' });
    }
    out.push({ t: 'text', x: M + 12, y: ry - 24, h: 18, s: 'mm ruler (12 dots/mm)', role: 'code' });
  }
  return out;
}
