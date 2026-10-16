/** Electronic component pictograms in a Pen's 100x100 unit space. */
import { Pen } from './pen.js';
import { num, str, type Params } from './params.js';

const isSmd = (params: Params) => /^\d{4}$|smd|sot|sod|soic|qfn|qfp|dfn|tssop|chip/.test(str(params.package));

export function drawResistor(pen: Pen, params: Params): void {
  if (isSmd(params)) { pen.frame(8, 30, 84, 40, 4); pen.rect(8, 30, 16, 40); pen.rect(76, 30, 16, 40); return; }
  pen.hline(0, 50, 20, 4); pen.hline(80, 50, 20, 4);
  pen.frame(20, 34, 60, 32, 4, 3);
  for (let i = 0; i < 3; i++) pen.rect(32 + i * 13, 34, 6, 32);
}

export function drawCapacitor(pen: Pen, params: Params): void {
  const d = str(params.dielectric) + ' ' + str(params.package);
  if (/electrolytic|tantalum|polymer|radial|can|supercap/.test(d)) {
    pen.frame(22, 4, 56, 76, 4, 2); pen.rect(22, 4, 12, 76);
    pen.vline(40, 80, 20, 4); pen.vline(60, 80, 20, 4);
    return;
  }
  if (isSmd(params)) { pen.frame(8, 30, 84, 40, 4); pen.rect(8, 30, 18, 40); pen.rect(74, 30, 18, 40); return; }
  if (/film|box/.test(d)) { pen.frame(12, 20, 76, 50, 4, 2); pen.vline(34, 70, 30, 4); pen.vline(66, 70, 30, 4); return; }
  // ceramic disc
  pen.ellipse(16, 6, 68, 60, 5);
  pen.vline(36, 64, 36, 4); pen.vline(64, 64, 36, 4);
}

export function drawInductor(pen: Pen, params: Params): void {
  if (isSmd(params) || /shielded|power/.test(str(params.inductor_type))) { pen.frame(8, 8, 84, 84, 4, 2); pen.ring(50, 50, 56, 6); return; }
  if (/bead|ferrite/.test(str(params.inductor_type) + str(params.type))) { pen.frame(18, 26, 64, 48, 5, 3); pen.hline(0, 50, 18, 4); pen.hline(82, 50, 18, 4); return; }
  pen.hline(0, 56, 10, 4); pen.hline(90, 56, 10, 4);
  for (let i = 0; i < 4; i++) pen.ring(20 + i * 20, 50, 22, 4);
}

export function drawDiode(pen: Pen, params: Params): void {
  if (isSmd(params) && !/sod-?123|sma|smb/.test(str(params.package))) { pen.frame(8, 30, 84, 40, 4); pen.rect(8, 30, 14, 40); pen.rect(78, 30, 14, 40); pen.rect(62, 30, 8, 40); return; }
  pen.hline(0, 50, 22, 5); pen.hline(78, 50, 22, 5);
  pen.fillPoly([[24, 22], [24, 78], [72, 50]]);
  pen.vline(74, 20, 60, 6);
}

export function drawLed(pen: Pen, params: Params): void {
  if (isSmd(params)) { pen.frame(10, 26, 80, 48, 4, 1); pen.ring(50, 50, 30, 4); return; }
  pen.ring(50, 32, 60, 5);
  pen.rect(20, 32, 60, 24);
  pen.rect(12, 56, 76, 7);
  pen.vline(38, 63, 37, 4); pen.vline(62, 63, 26, 4);
}

export function drawTransistor(pen: Pen, params: Params): void {
  const p = str(params.package);
  if (/to-?220|to-?247|to-?263|d2?pak/.test(p)) { pen.frame(22, 0, 56, 30, 4); pen.ring(50, 15, 12, 3); pen.rect(22, 30, 56, 36); pen.vline(32, 66, 34, 5); pen.vline(50, 66, 34, 5); pen.vline(68, 66, 34, 5); return; }
  if (isSmd(params) || /sot/.test(p)) { pen.rect(20, 30, 60, 40, 1); pen.rect(26, 70, 10, 14); pen.rect(64, 70, 10, 14); pen.rect(45, 16, 10, 14); return; }
  // TO-92: D-shaped silhouette
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 12; i++) { const a = Math.PI + (Math.PI * i) / 12; pts.push([50 + 36 * Math.cos(a), 44 + 36 * Math.sin(a)]); }
  pts.push([86, 60], [14, 60]);
  pen.fillPoly(pts);
  pen.vline(32, 60, 40, 5); pen.vline(50, 60, 40, 5); pen.vline(68, 60, 40, 5);
}

export function drawIc(pen: Pen, params: Params): void {
  const p = str(params.package);
  const pins = Math.max(4, Math.min(48, Math.round(num(params.pins) ?? (num((p.match(/\d+/) ?? [])[0]) ?? 8))));
  if (/qfn|qfp|bga|lga|csp/.test(p)) {
    pen.frame(20, 20, 60, 60, 4);
    const n = Math.max(3, Math.min(8, Math.round(pins / 4)));
    for (let i = 0; i < n; i++) { const t = 26 + (i * 48) / (n - 1); pen.rect(t - 3, 8, 6, 12); pen.rect(t - 3, 80, 6, 12); pen.rect(8, t - 3, 12, 6); pen.rect(80, t - 3, 12, 6); }
    pen.disc(30, 30, 8);
    return;
  }
  pen.frame(4, 24, 92, 52, 4);
  const n = Math.max(2, Math.min(8, Math.round(pins / 2)));
  for (let i = 0; i < n; i++) { const x = 10 + (i * 76) / (n - 1); pen.rect(x - 4, 10, 8, 14); pen.rect(x - 4, 76, 8, 14); }
  pen.disc(14, 50, 9);
}

export function drawConnector(pen: Pen, params: Params): void {
  const pins = Math.max(2, Math.min(10, Math.round(num(params.pins) ?? num(params.positions) ?? 4)));
  const t = str(params.connector_type) + str(params.type);
  if (/usb|barrel|jack|dc/.test(t)) { pen.frame(10, 30, 80, 40, 5, 2); pen.frame(24, 42, 52, 16, 4, 1); return; }
  if (/terminal|screw/.test(t)) { pen.frame(0, 20, 100, 60, 5); for (let i = 0; i < pins; i++) { const x = 50 / pins + (i * 100) / pins; pen.ring(x, 44, Math.min(22, 60 / pins), 3); pen.rect(x - 5, 62, 10, 10); } return; }
  pen.frame(0, 28, 100, 44, 5, 1);
  pen.rect(36, 20, 28, 8);
  const cell = 100 / pins;
  for (let i = 0; i < pins; i++) { const s = Math.min(16, cell * 0.5); pen.rect(i * cell + cell / 2 - s / 2, 50 - s / 2, s, s); }
}

export function drawWire(pen: Pen, _params: Params): void {
  pen.frame(0, 32, 64, 36, 5, 3);
  pen.hline(64, 42, 36, 4); pen.hline(64, 50, 36, 4); pen.hline(64, 58, 36, 4);
}

export function drawSpool(pen: Pen, _params: Params): void {
  pen.frame(0, 0, 14, 100, 5); pen.frame(86, 0, 14, 100, 5);
  pen.frame(14, 22, 72, 56, 4);
  for (let y = 32; y < 72; y += 10) pen.hline(18, y, 64, 3);
}

export function drawSwitch(pen: Pen, params: Params): void {
  const t = str(params.switch_type) + str(params.type);
  if (/tact|push|button|momentary/.test(t)) { pen.frame(8, 8, 84, 84, 5, 1); pen.ring(50, 50, 44, 6); return; }
  if (/slide|dip/.test(t)) { pen.frame(0, 30, 100, 40, 5, 1); pen.rect(14, 38, 30, 24); return; }
  if (/rocker/.test(t)) { pen.frame(10, 20, 80, 60, 5, 2); pen.rect(14, 24, 36, 52); pen.ring(72, 50, 18, 4); return; }
  if (/micro|limit|lever/.test(t)) { pen.frame(10, 50, 80, 40, 5); pen.diag(20, 24, 60, 26, 'R', 5); pen.ring(16, 48, 10, 3); return; }
  // toggle
  pen.frame(10, 58, 80, 34, 5, 2);
  pen.disc(50, 56, 22);
  pen.diag(50, 6, 28, 46, 'R', 8);
}

export function drawModule(pen: Pen, _params: Params): void {
  pen.frame(0, 10, 100, 80, 4, 1);
  for (const [x, y] of [[9, 19], [91, 19], [9, 81], [91, 81]] as const) pen.ring(x, y, 9, 3);
  pen.rect(34, 30, 32, 32);
  for (let i = 0; i < 7; i++) pen.rect(22 + i * 8, 72, 5, 8);
}

export function drawBattery(pen: Pen, params: Params): void {
  const t = str(params.cell) + ' ' + str(params.battery_type) + ' ' + str(params.package) + ' ' + str(params.pwr_type);
  if (/coin|cr20|cr16|button/.test(t)) { pen.ring(50, 50, 90, 6); pen.hline(36, 50, 28, 6); pen.vline(50, 36, 28, 6); return; }
  if (/lipo|pouch/.test(t)) { pen.frame(4, 20, 92, 60, 5, 2); pen.hline(10, 10, 20, 4); pen.hline(10, 90, 20, 4); return; }
  if (/charger|psu|supply|converter|buck|boost/.test(t)) { pen.frame(0, 20, 100, 60, 5, 2); pen.hline(14, 50, 30, 5); pen.diag(44, 36, 12, 28, 'R', 5); pen.hline(56, 50, 30, 5); return; }
  pen.frame(0, 28, 88, 44, 5, 2);
  pen.rect(88, 40, 12, 20);
  pen.rect(0, 28, 20, 44);
}

export function drawTube(pen: Pen, _params: Params): void {
  pen.frame(0, 30, 90, 40, 5);
  pen.ellipse(80, 30, 20, 40, 5);
  pen.vline(14, 30, 40, 3);
}

export function drawPotentiometer(pen: Pen, params: Params): void {
  const t = str(params.pot_type) + str(params.type);
  if (/slide|fader/.test(t)) { pen.frame(0, 34, 100, 32, 5); pen.rect(40, 24, 14, 52); return; }
  if (/encoder/.test(t)) { pen.ring(50, 44, 70, 5); pen.rect(44, 0, 12, 20); pen.vline(36, 80, 20, 4); pen.vline(50, 80, 20, 4); pen.vline(64, 80, 20, 4); return; }
  pen.ring(50, 44, 72, 5);
  pen.diag(50, 20, 22, 24, 'R', 5);
  pen.vline(34, 80, 20, 4); pen.vline(50, 80, 20, 4); pen.vline(66, 80, 20, 4);
}

export function drawFuse(pen: Pen, params: Params): void {
  const t = str(params.prot_type) + str(params.type);
  if (/ptc|poly|varistor|mov|tvs/.test(t)) { pen.ring(50, 42, 64, 6); pen.vline(38, 72, 28, 4); pen.vline(62, 72, 28, 4); return; }
  if (/breaker/.test(t)) { pen.frame(20, 0, 60, 100, 5, 2); pen.rect(36, 40, 28, 20); return; }
  pen.frame(0, 32, 100, 36, 4, 4);
  pen.rect(0, 30, 18, 40); pen.rect(82, 30, 18, 40);
  pen.hline(18, 50, 64, 3);
}

export function drawCrystal(pen: Pen, params: Params): void {
  if (isSmd(params)) { pen.frame(10, 26, 80, 48, 4, 2); pen.rect(14, 30, 14, 12); pen.rect(72, 30, 14, 12); pen.rect(14, 58, 14, 12); pen.rect(72, 58, 14, 12); return; }
  pen.frame(10, 10, 80, 50, 5, 8);
  pen.vline(36, 60, 40, 4); pen.vline(64, 60, 40, 4);
}

export function drawFan(pen: Pen, _params: Params): void {
  pen.frame(0, 0, 100, 100, 5, 2);
  pen.ring(50, 50, 84, 5);
  pen.disc(50, 50, 24);
  for (let i = 0; i < 3; i++) { const a = (2 * Math.PI * i) / 3; pen.seg(50 + 14 * Math.cos(a), 50 + 14 * Math.sin(a), 50 + 38 * Math.cos(a + 0.5), 50 + 38 * Math.sin(a + 0.5), 7); }
}

export function drawAntenna(pen: Pen, _params: Params): void {
  pen.vline(50, 30, 60, 5);
  pen.seg(50, 30, 20, 4, 5); pen.seg(50, 30, 80, 4, 5);
  pen.rect(30, 86, 40, 12);
}

export function drawSpeaker(pen: Pen, params: Params): void {
  const t = str(params.audio_type);
  if (/buzzer|piezo/.test(t)) { pen.ring(50, 50, 90, 6); pen.disc(50, 50, 16); return; }
  if (/jack/.test(t)) { pen.frame(0, 30, 60, 40, 5, 2); pen.rect(60, 40, 40, 20); pen.rect(88, 36, 12, 28, 4); return; }
  pen.rect(0, 30, 34, 40);
  pen.poly([[34, 30], [96, 4], [96, 96], [34, 70]], 5);
}
