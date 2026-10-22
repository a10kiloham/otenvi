/**
 * Primitive list -> SVG (1 user unit = 1 dot; viewBox = label). Honest geometry: boxes, rules,
 * circles, ellipses, diagonals, QR (real matrix), Code 128 (real encoder). Data Matrix is drawn
 * as a placeholder with the finder pattern (not scannable; the printer encodes the real symbol).
 *
 * Text: font 0 has no web equivalent; we use a bold condensed sans and force each run to the
 * calibrated advance width with textLength so line lengths match the printer even if the
 * viewer lacks Arial Narrow.
 */
import { BASELINE } from './font-metrics.js';
import { measureText, wrapText } from './fit-text.js';
import { prepareText } from './emit-zpl.js';
import { code128Modules } from './code128.js';
import { qrMatrix, dataMatrixModules } from './qr.js';
import type { Primitive, Size, TextPrim } from './primitives.js';

export interface SvgOptions {
  asciiSafe?: boolean;
  /** draw a light grey label outline (default true) */
  outline?: boolean;
  /** background colour (default white) */
  background?: string;
  /** css width/height attributes in px per dot (default 0.5 → 150 px per inch) */
  scale?: number;
  /** add a 12-dot baseline grid overlay for design review */
  grid?: boolean;
}

const FONT = `font-family:'Arial Narrow','Helvetica Neue Condensed Bold','Roboto Condensed','Liberation Sans Narrow',Arial,Helvetica,sans-serif;font-weight:700`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function textSvg(p: TextPrim, ascii: boolean): string {
  const s = prepareText(p.s, ascii);
  if (!s) return '';
  const h = p.h, w = p.w ?? h;
  const fill = p.rev ? '#fff' : '#000';
  const fontSize = (h * 1.04).toFixed(1); // cap height of Arial ≈ 0.716 em; font 0 cap = 0.75 h
  const lines = p.width && (p.maxLines ?? 1) > 1 ? wrapText(s, p.width, h, w, p.maxLines ?? 1) : [s];
  const out: string[] = [];
  // Rotated (^A0R) text: the field origin is the top-left of the rotated field; glyphs run downwards
  // with their tops facing right. Draw in a local frame and rotate 90° clockwise about the origin,
  // then shift by the field's rotated width (the font cell spans x ∈ [-h, 0] after rotation).
  const nLines = lines.length;
  const cellH = h * nLines + (p.lineSpacing ?? 0) * (nLines - 1);
  const open = p.rot ? `<g transform="translate(${p.x + cellH},${p.y}) rotate(90)">` : '';
  const ox = p.rot ? 0 : p.x, oy = p.rot ? 0 : p.y;
  lines.forEach((line, i) => {
    const tw = measureText(line, h, w);
    let x = ox, anchor = 'start';
    if (p.width && p.align === 'C') { x = ox + p.width / 2; anchor = 'middle'; }
    else if (p.width && p.align === 'R') { x = ox + p.width; anchor = 'end'; }
    const y = oy + i * (h + (p.lineSpacing ?? 0)) + h * BASELINE;
    out.push(`<text x="${x}" y="${y.toFixed(1)}" font-size="${fontSize}" fill="${fill}" text-anchor="${anchor}" textLength="${tw}" lengthAdjust="spacingAndGlyphs" style="${FONT}">${esc(line)}</text>`);
  });
  return open + out.join('') + (p.rot ? '</g>' : '');
}

function qrSvg(p: Extract<Primitive, { t: 'qr' }>): string {
  const m = qrMatrix(p.data, p.ecc ?? 'Q');
  const n = m.length, s = p.mag;
  const parts: string[] = [];
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!m[r][c]) { c++; continue; }
      let e = c; while (e < n && m[r][e]) e++;
      parts.push(`M${p.x + c * s} ${p.y + r * s}h${(e - c) * s}v${s}h${-(e - c) * s}z`);
      c = e;
    }
  }
  return `<path d="${parts.join('')}" fill="#000"/>`;
}

function code128Svg(p: Extract<Primitive, { t: 'code128' }>): string {
  const mods = code128Modules(p.data);
  const parts: string[] = [];
  let i = 0;
  while (i < mods.length) {
    if (mods[i] === '0') { i++; continue; }
    let e = i; while (e < mods.length && mods[e] === '1') e++;
    // ^BCR: bars run down from the field origin, the bar height extends to the right
    parts.push(p.rot ? `M${p.x} ${p.y + i * p.module}h${p.height}v${(e - i) * p.module}h${-p.height}z` : `M${p.x + i * p.module} ${p.y}h${(e - i) * p.module}v${p.height}h${-(e - i) * p.module}z`);
    i = e;
  }
  let out = `<path d="${parts.join('')}" fill="#000"/>`;
  if (p.text && !p.rot) {
    const th = Math.max(18, Math.round(p.height * 0.25));
    const tw = measureText(p.data, th);
    out += `<text x="${p.x + (mods.length * p.module) / 2}" y="${p.y + p.height + th * BASELINE + 4}" font-size="${(th * 1.04).toFixed(1)}" text-anchor="middle" textLength="${tw}" lengthAdjust="spacingAndGlyphs" style="${FONT}">${esc(p.data)}</text>`;
  }
  return out;
}

function dataMatrixSvg(p: Extract<Primitive, { t: 'datamatrix' }>): string {
  const n = dataMatrixModules(p.data), s = p.module;
  const parts: string[] = [];
  // finder: solid L (left + bottom), alternating top + right; interior pseudo-random from a hash (placeholder only)
  let hsh = 2166136261;
  for (const ch of p.data) { hsh ^= ch.charCodeAt(0); hsh = Math.imul(hsh, 16777619) >>> 0; }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    let dark: boolean;
    if (c === 0 || r === n - 1) dark = true;
    else if (r === 0) dark = c % 2 === 0;
    else if (c === n - 1) dark = r % 2 === 1;
    else { hsh = (Math.imul(hsh, 1103515245) + 12345) >>> 0; dark = ((hsh >>> 16) & 1) === 1; }
    if (dark) parts.push(`M${p.x + c * s} ${p.y + r * s}h${s}v${s}h${-s}z`);
  }
  return `<path d="${parts.join('')}" fill="#000"/><title>Data Matrix placeholder (preview only): ${esc(p.data)}</title>`;
}

export function renderPrimitiveSvg(p: Primitive, opts: SvgOptions = {}): string {
  const col = (rev?: boolean) => (rev ? '#fff' : '#000');
  switch (p.t) {
    case 'text': return textSvg(p, !!opts.asciiSafe);
    case 'box': {
      const filled = p.th >= Math.min(p.w, p.h);
      const rad = ((p.r ?? 0) / 8) * (Math.min(p.w, p.h) / 2);
      if (filled) return `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="${rad.toFixed(1)}" fill="${col(p.rev)}"/>`;
      const inner = Math.max(rad - p.th / 2, 0);
      return `<rect x="${p.x + p.th / 2}" y="${p.y + p.th / 2}" width="${p.w - p.th}" height="${p.h - p.th}" rx="${inner.toFixed(1)}" fill="none" stroke="${col(p.rev)}" stroke-width="${p.th}"/>`;
    }
    case 'line': return p.dir === 'h'
      ? `<rect x="${p.x}" y="${p.y}" width="${p.len}" height="${p.th}" fill="${col(p.rev)}"/>`
      : `<rect x="${p.x}" y="${p.y}" width="${p.th}" height="${p.len}" fill="${col(p.rev)}"/>`;
    case 'circle': {
      const r = p.d / 2;
      if (p.th >= r) return `<circle cx="${p.x + r}" cy="${p.y + r}" r="${r}" fill="${col(p.rev)}"/>`;
      return `<circle cx="${p.x + r}" cy="${p.y + r}" r="${r - p.th / 2}" fill="none" stroke="${col(p.rev)}" stroke-width="${p.th}"/>`;
    }
    case 'ellipse': {
      const rx = p.w / 2, ry = p.h / 2;
      if (p.th >= Math.min(rx, ry)) return `<ellipse cx="${p.x + rx}" cy="${p.y + ry}" rx="${rx}" ry="${ry}" fill="${col(p.rev)}"/>`;
      return `<ellipse cx="${p.x + rx}" cy="${p.y + ry}" rx="${rx - p.th / 2}" ry="${ry - p.th / 2}" fill="none" stroke="${col(p.rev)}" stroke-width="${p.th}"/>`;
    }
    case 'diagonal': {
      // ^GD draws a line of thickness t between opposite corners of the w×h box, clipped to the box.
      const x1 = p.x, x2 = p.x + p.w;
      const [y1, y2] = p.dir === 'R' ? [p.y + p.h, p.y] : [p.y, p.y + p.h];
      return `<svg x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" overflow="hidden"><line x1="${x1 - p.x}" y1="${y1 - p.y}" x2="${x2 - p.x}" y2="${y2 - p.y}" stroke="${col(p.rev)}" stroke-width="${p.th}" stroke-linecap="square"/></svg>`;
    }
    case 'qr': return qrSvg(p);
    case 'code128': return code128Svg(p);
    case 'datamatrix': return dataMatrixSvg(p);
  }
}

export function renderSvg(prims: Primitive[], size: Size, opts: SvgOptions = {}): string {
  const scale = opts.scale ?? 0.5;
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size.w} ${size.h}" width="${size.w * scale}" height="${size.h * scale}" shape-rendering="crispEdges" data-dots="${size.w}x${size.h}">`);
  parts.push(`<rect x="0" y="0" width="${size.w}" height="${size.h}" fill="${opts.background ?? '#fff'}"/>`);
  if (opts.grid) {
    const g: string[] = [];
    for (let y = 12; y < size.h; y += 12) g.push(`M0 ${y}H${size.w}`);
    for (let x = 12; x < size.w; x += 12) g.push(`M${x} 0V${size.h}`);
    parts.push(`<path d="${g.join('')}" stroke="#e3f2fd" stroke-width="1" fill="none"/>`);
  }
  for (const p of prims) parts.push(renderPrimitiveSvg(p, opts));
  if (opts.outline !== false) parts.push(`<rect x="0.5" y="0.5" width="${size.w - 1}" height="${size.h - 1}" fill="none" stroke="#bbb" stroke-width="1" stroke-dasharray="6 6"/>`);
  parts.push('</svg>');
  return parts.join('\n');
}
