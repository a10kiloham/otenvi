/** Top-down drive recess icons (and the hex head outline) in a unit square. */
import { Pen } from './pen.js';
import type { Drive } from './params.js';

/** Draw the drive icon with an outer head circle (or hex) of diameter 100 units. */
export function drawDrive(pen: Pen, drive: Drive, opts: { headOutline?: boolean; hexHead?: boolean } = {}): void {
  const c = 50;
  if (opts.hexHead || drive === 'hexext') {
    pen.poly(Pen.ngon(c, c, 48, 6, 0), 5);
    if (drive === 'hexext' || drive === 'none' || drive === null) { pen.ring(c, c, 30, 4); return; } // washer face
  } else if (opts.headOutline !== false) pen.ring(c, c, 100, 5);
  switch (drive) {
    case 'hexsocket': pen.fillPoly(Pen.ngon(c, c, 27, 6, 30)); break;
    case 'torx': { pen.disc(c, c, 30); for (let i = 0; i < 6; i++) { const a = (Math.PI / 3) * i; pen.disc(c + 18 * Math.cos(a), c + 18 * Math.sin(a), 15); } break; }
    case 'phillips': pen.rect(c - 27, c - 6, 54, 12); pen.rect(c - 6, c - 27, 12, 54); pen.fillPoly([[c - 11, c], [c, c - 11], [c + 11, c], [c, c + 11]]); break;
    case 'pozi': pen.rect(c - 27, c - 6, 54, 12); pen.rect(c - 6, c - 27, 12, 54); pen.fillPoly([[c - 11, c], [c, c - 11], [c + 11, c], [c, c + 11]]);
      for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) pen.seg(c + sx * 12, c + sy * 12, c + sx * 24, c + sy * 24, 4); break;
    case 'slotted': pen.rect(c - 32, c - 6, 64, 12); break;
    case 'square': pen.rect(c - 15, c - 15, 30, 30); break;
    case 'none': case null: default: break;
  }
}
