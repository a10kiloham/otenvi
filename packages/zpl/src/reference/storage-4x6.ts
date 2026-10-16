/** Byte-for-byte port of docs/reference/labels.py storage_label() — proves the emitter. */
import { box, code128, qr, rect, text, type Primitive } from '../primitives.js';

export const STORAGE_4X6_SIZE = { w: 1200, h: 1800 };

export function storage4x6Reference(): Primitive[] {
  const L: Primitive[] = [];
  const M = 48;
  const W = 1200 - 2 * M;
  L.push(rect(M, M, W, 300, 3));
  L.push(text(M + 40, M + 36, 44, 'WORKSHOP  ·  COMPONENT STORE', { rev: true }));
  L.push(text(M + 40, M + 100, 150, 'B3·12', { w: 130, rev: true }));
  L.push(text(M + 40, M + 270 - 10, 36, 'BAY B   SHELF 3   BIN 12', { rev: true }));
  ([['BAY', 'B'], ['SHELF', '3'], ['BIN', '12']] as const).forEach(([lab, val], i) => {
    const cx = M + W - 40 - (3 - i) * 200 + 30;
    L.push(box(cx, M + 92, 170, 180, 5, 2, true));
    L.push(text(cx, M + 108, 30, lab, { align: 'C', width: 170, rev: true }));
    L.push(text(cx, M + 142, 112, val, { w: 100, align: 'C', width: 170, rev: true }));
  });
  let y = M + 300 + 60;
  L.push(text(M, y, 40, 'CONTENTS'));
  L.push(text(M, y, 40, 'QTY', { align: 'R', width: W }));
  L.push(rect(M, y + 56, W, 6));
  y += 90;
  const rows: Array<[string, string]> = [
    ['Resistors 0603 1% E24, reel strips', '24'],
    ['Capacitors 0603 X7R 100 nF 50 V', '500'],
    ['Capacitors 1206 X5R 10 µF 25 V', '200'],
    ['Ferrite beads 0805 600R @ 100 MHz', '100'],
    ['Schottky diodes SOD-123 1N5819HW', '80'],
    ['LDO regulators SOT-223 AMS1117-3.3', '40'],
    ['MOSFETs SOT-23 AO3400 / AO3401', '60'],
    ['Tactile switches 6 × 6 × 4.3 mm', '120'],
    ['JST-PH 2.0 mm headers, 2-6 pin', '90'],
  ];
  for (const [name, qty] of rows) {
    L.push(text(M, y, 44, name, { w: 42 }));
    L.push(text(M, y, 44, qty, { align: 'R', width: W }));
    L.push(rect(M, y + 66, W, 2));
    y += 92;
  }
  const fy = 1800 - M - 380;
  L.push(rect(M, fy - 30, W, 6));
  L.push(qr(M, fy + 10, 10, 'https://inv.example/bin/B3-12'));
  const bx = M + 420;
  L.push(text(bx, fy + 10, 36, 'BIN ID'));
  L.push(code128(bx, fy + 60, 170, 4, 'B3-12-0427'));
  L.push(text(bx, fy + 250, 44, 'B3-12-0427', { w: 40 }));
  L.push(text(bx, fy + 320, 32, 'PACKED 2026-10-16   ·   RK   ·   REV A'));
  L.push(text(M, 1800 - M - 40, 28, 'SCAN · INVENTORY'));
  return L;
}
