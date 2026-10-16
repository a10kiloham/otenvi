/** Fastener and mechanical pictograms. All functions draw into a Pen's 100x100 unit space. */
import { Pen } from './pen.js';
import { drawDrive } from './drives.js';
import { driveOf, headOf, mm, num, str, threadDiameter, type Params } from './params.js';

/**
 * Side profile of a screw, head at top, drawn with real proportions: head height/width and the
 * shank are expressed in nominal diameters (d) and the drawn length tracks `length` (clamped to
 * 2-10 d so the drawing stays a cue, never a ruler). Thread hatching with ^GD.
 */
export function drawScrewProfile(pen: Pen, params: Params, pictogram: string): void {
  const head = headOf(params, pictogram);
  const len = mm(params.length);
  const dia = threadDiameter(params.thread) ?? mm(params.diameter);
  const pointed = head === 'wood' || /self|wood|drywall|chipboard|deck|concrete|masonry/.test(str(params.screw_type));
  // head geometry in diameters: [height, width]
  const HEAD: Record<string, [number, number]> = { pan: [0.6, 2.0], flange: [0.6, 2.0], wood: [0.6, 2.0], button: [0.55, 1.9], cap: [1.0, 1.5], cheese: [0.7, 1.6], csk: [0.6, 2.0], hex: [0.7, 1.8], thumb: [0.8, 2.2], grub: [0, 1.0] };
  const [hhD, hwD] = HEAD[head] ?? HEAD.pan;
  const ratio = dia && len ? len / dia : null;
  const lenD = ratio === null ? 4 : Math.max(2, Math.min(10, ratio));
  const totalD = hhD + lenD;
  const s = Math.min(100 / totalD, 100 / Math.max(hwD, 1)); // units per diameter
  const cx = 50;
  const headH = hhD * s, headW = hwD * s, shankW = Math.max(1 * s, 12);
  const left = cx - headW / 2;
  const top = (100 - totalD * s) / 2; // vertically centred
  switch (head) {
    case 'pan': case 'flange': case 'wood':
      pen.rect(left, top, headW, headH, 3); pen.rect(left, top + headH / 2, headW, headH / 2);
      if (head === 'flange') pen.rect(left, top + headH, headW, Math.max(4, headH * 0.2));
      break;
    case 'button':
      pen.ellipse(left, top, headW, 2 * headH, 0, true); pen.rect(left, top + headH * 0.8, headW, headH * 0.2); break;
    case 'cap': case 'cheese':
      pen.rect(left, top, headW, headH, 1); break;
    case 'csk':
      pen.fillPoly([[left, top], [left + headW, top], [cx + shankW / 2, top + headH], [cx - shankW / 2, top + headH]]); break;
    case 'hex':
      pen.rect(left, top, headW, headH); pen.rect(left + headW * 0.1, top + headH, headW * 0.8, Math.max(3, headH * 0.15)); break;
    case 'thumb':
      pen.rect(left, top + headH * 0.25, headW, headH * 0.75, 2);
      for (let i = 0; i < 5; i++) pen.rect(left + headW * (0.04 + i * 0.2), top, headW * 0.12, headH * 0.3, 2);
      break;
    case 'grub':
      break;
  }
  const shankTop = top + headH + (head === 'hex' ? Math.max(3, headH * 0.15) : 0);
  const shankLen = lenD * s - (head === 'hex' ? Math.max(3, headH * 0.15) : 0);
  const x0 = cx - shankW / 2, x1 = cx + shankW / 2;
  const tipH = pointed ? Math.min(shankW * 1.2, shankLen * 0.3) : 0;
  const bodyLen = shankLen - tipH;
  pen.frame(x0, shankTop, shankW, bodyLen, 4);
  if (head === 'grub') pen.rect(cx - shankW * 0.22, shankTop + 2, shankW * 0.44, Math.max(3, shankW * 0.3));
  if (pointed) { const yb = shankTop + bodyLen; pen.seg(x0, yb, cx, yb + tipH, 4); pen.seg(x1, yb, cx, yb + tipH, 4); }
  // thread hatching inside the shank; long machine screws are only threaded on the lower part
  const fullThread = params.full_thread === true || !(len && len > 30) || head === 'grub' || pointed;
  const threadStart = fullThread ? shankTop + 4 : shankTop + bodyLen * 0.45;
  const pitchU = Math.max(6, shankW * (pointed ? 0.55 : 0.4));
  for (let y = threadStart; y + pitchU * 0.8 < shankTop + bodyLen - 3; y += pitchU) pen.diag(x0 + 3, y, shankW - 6, pitchU * 0.8, 'L', 3);
}

/** Screw pictogram: profile above the drive icon in tall boxes, side by side in wide boxes, profile only when square. */
export function drawScrew(pen: Pen, params: Params, pictogram: string): void {
  const head = headOf(params, pictogram);
  const drive = driveOf(params, head);
  const b = pen.box;
  const ar = b.h / b.w;
  if (drive && drive !== 'none' && ar >= 1.45) {
    const profH = Math.min(b.w, b.h * 0.64);
    const prof = new Pen({ x: b.x, y: b.y, w: b.w, h: Math.round(profH) }, { rev: pen.rev, minTh: pen.minTh });
    const dr = new Pen({ x: b.x, y: b.y + Math.round(profH) + Math.round(b.h * 0.05), w: b.w, h: b.h - Math.round(profH) - Math.round(b.h * 0.05) }, { rev: pen.rev, minTh: pen.minTh });
    drawScrewProfile(prof, params, pictogram);
    drawDrive(dr, drive, { hexHead: head === 'hex' });
    pen.prims.push(...prof.prims, ...dr.prims);
    return;
  }
  if (drive && drive !== 'none' && ar <= 0.7) {
    const profW = Math.min(b.h, b.w * 0.6);
    const prof = new Pen({ x: b.x, y: b.y, w: Math.round(profW), h: b.h }, { rev: pen.rev, minTh: pen.minTh });
    const dr = new Pen({ x: b.x + Math.round(profW) + Math.round(b.w * 0.06), y: b.y, w: b.w - Math.round(profW) - Math.round(b.w * 0.06), h: b.h }, { rev: pen.rev, minTh: pen.minTh });
    drawScrewProfile(prof, params, pictogram);
    drawDrive(dr, drive, { hexHead: head === 'hex' });
    pen.prims.push(...prof.prims, ...dr.prims);
    return;
  }
  drawScrewProfile(pen, params, pictogram);
}

export function drawNut(pen: Pen, params: Params): void {
  const t = str(params.nut_type);
  const c = 50;
  if (/flange/.test(t)) { pen.ring(c, c, 100, 4); pen.poly(Pen.ngon(c, c, 38, 6, 30), 4); pen.ring(c, c, 32, 4); return; }
  if (/wing/.test(t)) { pen.poly(Pen.ngon(c, c, 30, 6, 30), 4); pen.ring(c, c, 24, 4); pen.ellipse(0, 30, 26, 40, 4); pen.ellipse(74, 30, 26, 40, 4); return; }
  if (/square|t-nut|tnut/.test(t)) { pen.frame(8, 8, 84, 84, 5); pen.ring(c, c, 40, 4); if (/t-nut|tnut/.test(t)) { pen.rect(38, 92, 24, 8); } return; }
  pen.poly(Pen.ngon(c, c, 48, 6, 30), 5);
  if (/nyloc|lock/.test(t)) { pen.ring(c, c, 60, 4); pen.ring(c, c, 36, 4); return; }
  if (/cap|dome|acorn/.test(t)) { pen.disc(c, c, 44); return; }
  if (/coupling|long/.test(t)) { pen.ring(c, c, 40, 6); return; }
  pen.ring(c, c, 44, 5);
}

export function drawWasher(pen: Pen, params: Params): void {
  const t = str(params.washer_type) + ' ' + str(params.seal_type) + ' ' + str(params.type);
  const c = 50;
  if (/spring|split|lock/.test(t)) { pen.ring(c, c, 100, 22); pen.seg(50, 2, 70, 22, 5); pen.seg(32, 10, 52, 30, 5); return; }
  if (/fender|penny|repair/.test(t)) { pen.ring(c, c, 100, 36); return; }
  if (/o-ring|oring|x-ring|seal/.test(t)) { pen.ring(c, c, 100, 14); return; }
  if (/wave|crinkle/.test(t)) { pen.ellipse(0, 25, 100, 50, 10); return; }
  if (/star|tooth|serrated/.test(t)) { pen.ring(c, c, 76, 18); for (let i = 0; i < 12; i++) { const a = (Math.PI / 6) * i; pen.disc(c + 42 * Math.cos(a), c + 42 * Math.sin(a), 12); } return; }
  pen.ring(c, c, 100, 24);
}

export function drawInsert(pen: Pen, _params: Params): void {
  pen.frame(26, 4, 48, 92, 5);
  for (let i = 0; i < 4; i++) { const y = 18 + i * 20; pen.rect(14, y, 12, 8); pen.rect(74, y, 12, 8); }
  pen.vline(42, 12, 76, 3); pen.vline(58, 12, 76, 3);
}

export function drawStandoff(pen: Pen, params: Params): void {
  const t = str(params.standoff_type) + str(params.type);
  const mf = /m-f|male|stud/.test(t);
  pen.frame(30, 16, 40, 68, 5);
  pen.vline(43, 20, 60, 3); pen.vline(57, 20, 60, 3);
  if (mf) pen.frame(42, 0, 16, 16, 3); else pen.rect(44, 4, 12, 12);
  pen.rect(44, 84, 12, 12);
}

export function drawRivet(pen: Pen, _params: Params): void {
  pen.ellipse(2, 12, 96, 28, 0, true);
  pen.frame(30, 36, 40, 62, 5);
  pen.vline(50, 0, 14, 5);
}

export function drawPin(pen: Pen, params: Params): void {
  const t = str(params.pin_type) + str(params.type);
  if (/circlip|e-clip|ring/.test(t)) { pen.ring(50, 50, 90, 14); pen.rect(40, 0, 20, 20); return; }
  if (/cotter|split|r-clip/.test(t)) { pen.ring(50, 16, 32, 5); pen.frame(40, 30, 20, 70, 4); pen.vline(50, 34, 62, 3); return; }
  pen.frame(38, 2, 24, 96, 5, 8);
}

export function drawBearing(pen: Pen, _params: Params): void {
  const c = 50;
  pen.ring(c, c, 100, 9); pen.ring(c, c, 52, 9);
  for (let i = 0; i < 6; i++) { const a = (Math.PI / 3) * i + Math.PI / 6; pen.disc(c + 36 * Math.cos(a), c + 36 * Math.sin(a), 13); }
}

export function drawMagnet(pen: Pen, params: Params): void {
  const s = str(params.shape);
  if (/block|bar|cube/.test(s)) { pen.frame(6, 22, 88, 56, 5); pen.rect(6, 22, 44, 56); return; }
  if (/ring/.test(s)) { pen.ring(50, 50, 96, 22); return; }
  if (/sphere/.test(s)) { pen.disc(50, 50, 90); return; }
  if (/hook|pot/.test(s)) { pen.frame(8, 40, 84, 48, 5); pen.ring(50, 22, 30, 5); return; }
  // disc (cylinder on its side)
  pen.ellipse(6, 22, 30, 56, 5);
  pen.hline(21, 22, 70, 5); pen.hline(21, 78, 70, 5);
  pen.ellipse(76, 22, 18, 56, 0, true);
}

export function drawGear(pen: Pen, params: Params): void {
  const c = 50;
  const teeth = Math.max(8, Math.min(20, Math.round(num(params.teeth) ?? 12)));
  const t = str(params.drive_type);
  if (/belt/.test(t)) { pen.frame(0, 30, 100, 40, 5, 4); for (let i = 0; i < 8; i++) pen.rect(6 + i * 12, 58, 6, 12); return; }
  pen.ring(c, c, 64, 14);
  for (let i = 0; i < teeth; i++) { const a = ((2 * Math.PI) / teeth) * i; const r = 40; const s = Math.max(8, Math.min(13, 150 / teeth)); pen.rect(c + r * Math.cos(a) - s / 2, c + r * Math.sin(a) - s / 2, s, s); }
  pen.ring(c, c, 22, 5);
}

export function drawSpring(pen: Pen, _params: Params): void {
  pen.hline(20, 4, 60, 5);
  const n = 6, y0 = 8, h = 84 / n;
  for (let i = 0; i < n; i++) pen.diag(26, y0 + i * h, 48, h, i % 2 ? 'R' : 'L', 5);
  pen.hline(20, 96, 60, 5);
}

export function drawShaft(pen: Pen, _params: Params): void {
  pen.frame(0, 36, 100, 28, 5);
  pen.hline(12, 46, 76, 3);
}

export function drawRail(pen: Pen, params: Params): void {
  const t = str(params.lin_type);
  if (/motor|stepper|servo|nema/.test(t)) { pen.frame(10, 18, 80, 80, 5, 2); pen.ring(50, 58, 36, 5); pen.rect(44, 0, 12, 20); return; }
  if (/lead|ball ?screw|rod/.test(t)) { pen.frame(0, 38, 100, 24, 5); for (let x = 8; x < 92; x += 10) pen.diag(x, 42, 8, 16, 'L', 3); return; }
  if (/bearing|lm\d/.test(t)) { pen.frame(10, 24, 80, 52, 5, 3); pen.ring(50, 50, 40, 6); return; }
  pen.frame(0, 56, 100, 26, 5);
  for (let i = 0; i < 4; i++) pen.ring(14 + i * 24, 69, 10, 3);
  pen.rect(30, 30, 40, 44, 1);
}

export function drawDrill(pen: Pen, _params: Params): void {
  pen.frame(38, 0, 24, 30, 4);
  pen.frame(36, 30, 28, 52, 4);
  for (let y = 34; y < 76; y += 12) pen.diag(39, y, 22, 10, 'L', 3);
  pen.seg(36, 82, 50, 100, 4); pen.seg(64, 82, 50, 100, 4);
}

export function drawBit(pen: Pen, params: Params): void {
  const t = str(params.bit_type);
  pen.frame(32, 0, 36, 46, 5);
  pen.vline(44, 4, 38, 3); pen.vline(56, 4, 38, 3);
  pen.rect(28, 46, 44, 8);
  if (/socket|nut/.test(t)) { pen.frame(26, 54, 48, 44, 5); pen.poly(Pen.ngon(50, 78, 14, 6, 0), 3); return; }
  pen.fillPoly([[36, 54], [64, 54], [56, 88], [44, 88]]);
  pen.rect(42, 88, 16, 10);
}

export function drawPipe(pen: Pen, params: Params): void {
  const t = str(params.fitting_type);
  if (/elbow/.test(t)) { pen.frame(0, 56, 70, 30, 5); pen.frame(40, 0, 30, 86, 5); pen.rect(0, 52, 12, 38); pen.rect(36, 0, 38, 12); return; }
  if (/tee/.test(t)) { pen.frame(0, 40, 100, 30, 5); pen.frame(35, 0, 30, 40, 5); pen.rect(0, 36, 12, 38); pen.rect(88, 36, 12, 38); pen.rect(31, 0, 38, 12); return; }
  if (/valve|tap/.test(t)) { pen.frame(0, 40, 100, 30, 5); pen.ring(50, 55, 40, 5); pen.rect(44, 10, 12, 30); pen.rect(30, 6, 40, 8); return; }
  if (/clip|clamp/.test(t)) { pen.ring(50, 56, 80, 10); pen.rect(36, 2, 28, 24, 2); return; }
  if (/hose|pipe/.test(t) && !/fitting/.test(t)) { pen.frame(0, 34, 100, 32, 5); pen.ellipse(84, 34, 16, 32, 4); return; }
  pen.frame(0, 34, 100, 32, 5); pen.rect(0, 28, 14, 44); pen.rect(86, 28, 14, 44);
}
