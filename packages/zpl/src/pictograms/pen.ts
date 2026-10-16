/**
 * Unit-space drawing helper. Drawings are authored in a 100x100 unit square; the Pen maps that
 * uniformly into the target box (centred), rounds to integer dots, clamps every primitive inside
 * the box and enforces minimum strokes so a pictogram survives at 2-3 mm.
 */
import type { Box, Primitive } from '../primitives.js';

export const U = 100;

export class Pen {
  readonly prims: Primitive[] = [];
  readonly k: number;
  readonly ox: number;
  readonly oy: number;
  readonly rev: boolean;
  readonly minTh: number;
  constructor(readonly box: Box, opts: { rev?: boolean; minTh?: number; aspect?: number } = {}) {
    // aspect = unit-space width/height when not square (e.g. 2 = 200x100 units)
    const aspect = opts.aspect ?? 1;
    const uw = U * aspect, uh = U;
    this.k = Math.min(box.w / uw, box.h / uh);
    this.ox = box.x + (box.w - uw * this.k) / 2;
    this.oy = box.y + (box.h - uh * this.k) / 2;
    this.rev = !!opts.rev;
    this.minTh = opts.minTh ?? 3;
  }
  /** a nested pen for a sub-rectangle given in this pen's unit space */
  sub(ux: number, uy: number, uw: number, uh: number, aspect?: number): Pen {
    return new Pen(this.r2b(ux, uy, uw, uh), { rev: this.rev, minTh: this.minTh, aspect });
  }
  X(u: number): number { return Math.round(this.ox + u * this.k); }
  Y(u: number): number { return Math.round(this.oy + u * this.k); }
  /** thickness in dots for a unit thickness (never below minTh) */
  th(u: number): number { return Math.max(this.minTh, Math.round(u * this.k)); }
  /** unit rect -> integer dot box clamped to this.box */
  r2b(ux: number, uy: number, uw: number, uh: number): Box {
    let x0 = this.X(ux), y0 = this.Y(uy), x1 = this.X(ux + uw), y1 = this.Y(uy + uh);
    const bx0 = this.box.x, by0 = this.box.y, bx1 = this.box.x + this.box.w, by1 = this.box.y + this.box.h;
    x0 = Math.max(bx0, Math.min(x0, bx1)); x1 = Math.max(bx0, Math.min(x1, bx1));
    y0 = Math.max(by0, Math.min(y0, by1)); y1 = Math.max(by0, Math.min(y1, by1));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  private push(p: Primitive) { this.prims.push(p); }
  /** solid rectangle */
  rect(ux: number, uy: number, uw: number, uh: number, r = 0): void {
    const b = this.r2b(ux, uy, uw, uh);
    if (b.w < 1 || b.h < 1) return;
    this.push({ t: 'box', x: b.x, y: b.y, w: b.w, h: b.h, th: Math.min(b.w, b.h), r, rev: this.rev });
  }
  /** outlined rectangle; falls back to solid when too small for an outline */
  frame(ux: number, uy: number, uw: number, uh: number, uth = 4, r = 0): void {
    const b = this.r2b(ux, uy, uw, uh);
    if (b.w < 3 || b.h < 3) return;
    let th = this.th(uth);
    if (th * 2 >= Math.min(b.w, b.h)) th = Math.min(b.w, b.h); // solid
    this.push({ t: 'box', x: b.x, y: b.y, w: b.w, h: b.h, th, r, rev: this.rev });
  }
  hline(ux: number, uy: number, ulen: number, uth = 4): void {
    const th = this.th(uth);
    const b = this.r2b(ux, uy - uth / 2, ulen, uth);
    if (b.w < 1) return;
    const y = Math.max(this.box.y, Math.min(b.y, this.box.y + this.box.h - th));
    this.push({ t: 'line', x: b.x, y, len: b.w, th, dir: 'h', rev: this.rev });
  }
  vline(ux: number, uy: number, ulen: number, uth = 4): void {
    const th = this.th(uth);
    const b = this.r2b(ux - uth / 2, uy, uth, ulen);
    if (b.h < 1) return;
    const x = Math.max(this.box.x, Math.min(b.x, this.box.x + this.box.w - th));
    this.push({ t: 'line', x, y: b.y, len: b.h, th, dir: 'v', rev: this.rev });
  }
  /** circle outline given centre and diameter in units */
  ring(ucx: number, ucy: number, ud: number, uth = 4): void {
    const b = this.r2b(ucx - ud / 2, ucy - ud / 2, ud, ud);
    const d = Math.min(b.w, b.h);
    if (d < 3) return;
    let th = this.th(uth);
    if (th * 2 >= d) th = Math.ceil(d / 2);
    this.push({ t: 'circle', x: b.x, y: b.y, d, th, rev: this.rev });
  }
  disc(ucx: number, ucy: number, ud: number): void {
    const b = this.r2b(ucx - ud / 2, ucy - ud / 2, ud, ud);
    const d = Math.min(b.w, b.h);
    if (d < 3) return;
    this.push({ t: 'circle', x: b.x, y: b.y, d, th: Math.ceil(d / 2), rev: this.rev });
  }
  ellipse(ux: number, uy: number, uw: number, uh: number, uth = 4, solid = false): void {
    const b = this.r2b(ux, uy, uw, uh);
    if (b.w < 3 || b.h < 3) return;
    let th = solid ? Math.ceil(Math.min(b.w, b.h) / 2) : this.th(uth);
    if (th * 2 >= Math.min(b.w, b.h)) th = Math.ceil(Math.min(b.w, b.h) / 2);
    this.push({ t: 'ellipse', x: b.x, y: b.y, w: b.w, h: b.h, th, rev: this.rev });
  }
  /** diagonal across the unit rect; dir 'R' = / , 'L' = \ */
  diag(ux: number, uy: number, uw: number, uh: number, dir: 'R' | 'L', uth = 4): void {
    const b = this.r2b(ux, uy, uw, uh);
    if (b.w < 3 || b.h < 3) return;
    this.push({ t: 'diagonal', x: b.x, y: b.y, w: b.w, h: b.h, th: Math.min(this.th(uth), Math.max(b.w, b.h)), dir, rev: this.rev });
  }
  /** line between two unit points (axis-aligned or diagonal; ^GD cannot do arbitrary angles exactly, so the bbox diagonal is used) */
  seg(x1: number, y1: number, x2: number, y2: number, uth = 4): void {
    if (Math.abs(y1 - y2) < 0.01) return this.hline(Math.min(x1, x2), y1, Math.abs(x2 - x1), uth);
    if (Math.abs(x1 - x2) < 0.01) return this.vline(x1, Math.min(y1, y2), Math.abs(y2 - y1), uth);
    const dir: 'R' | 'L' = (x2 - x1) * (y2 - y1) < 0 ? 'R' : 'L';
    this.diag(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1), dir, uth);
  }
  /** closed polygon outline from unit points */
  poly(points: Array<[number, number]>, uth = 4): void {
    for (let i = 0; i < points.length; i++) { const a = points[i], b = points[(i + 1) % points.length]; this.seg(a[0], a[1], b[0], b[1], uth); }
  }
  /**
   * Filled convex/star-free polygon as stacked horizontal bars (scanline, step = one bar height
   * of about 3 dots). Stepped but solid; the brief allows stair-stepped fallbacks.
   */
  fillPoly(points: Array<[number, number]>): void {
    const ys = points.map((p) => p[1]);
    const y0 = Math.min(...ys), y1 = Math.max(...ys);
    const stepDots = 3;
    const stepU = Math.max(stepDots / this.k, 0.5);
    const n = Math.max(1, Math.round((y1 - y0) / stepU));
    const h = (y1 - y0) / n;
    for (let i = 0; i < n; i++) {
      const ya = y0 + i * h, yb = ya + h, ym = (ya + yb) / 2;
      // intersections of the horizontal line y=ym with polygon edges
      const xs: number[] = [];
      for (let e = 0; e < points.length; e++) {
        const [ax, ay] = points[e], [bx, by] = points[(e + 1) % points.length];
        if ((ay <= ym && by > ym) || (by <= ym && ay > ym)) xs.push(ax + ((ym - ay) * (bx - ax)) / (by - ay));
      }
      if (xs.length < 2) continue;
      xs.sort((a, b) => a - b);
      for (let j = 0; j + 1 < xs.length; j += 2) {
        const b = this.r2b(xs[j], ya, xs[j + 1] - xs[j], h);
        if (b.w >= 1 && b.h >= 1) this.push({ t: 'box', x: b.x, y: b.y, w: b.w, h: Math.max(b.h, 1), th: Math.min(b.w, Math.max(b.h, 1)), r: 0, rev: this.rev });
      }
    }
  }
  /** regular polygon points (n sides) centred at (cx,cy) with circumradius r; rot in degrees (0 = first vertex on +x) */
  static ngon(cx: number, cy: number, r: number, n: number, rotDeg = 0): Array<[number, number]> {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < n; i++) { const a = ((rotDeg + (360 / n) * i) * Math.PI) / 180; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    return pts;
  }
}

/** merge consecutive identical-height bars from fillPoly into fewer boxes (cosmetic; keeps ZPL short) */
export function compactBars(prims: Primitive[]): Primitive[] {
  const out: Primitive[] = [];
  for (const p of prims) {
    const last = out[out.length - 1];
    if (p.t === 'box' && last && last.t === 'box' && last.th === Math.min(last.w, last.h) && p.th === Math.min(p.w, p.h) && last.x === p.x && last.w === p.w && last.y + last.h === p.y && !!last.rev === !!p.rev && (last.r ?? 0) === 0 && (p.r ?? 0) === 0) {
      last.h += p.h; last.th = Math.min(last.w, last.h);
      continue;
    }
    out.push({ ...p });
  }
  return out;
}
