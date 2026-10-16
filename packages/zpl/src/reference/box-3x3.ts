/** Byte-for-byte port of docs/reference/labels.py box_label() — proves the emitter. */
import { box, code128, qr, rect, text, type Primitive } from '../primitives.js';

export const BOX_3X3_SIZE = { w: 900, h: 900 };

export function box3x3Reference(): Primitive[] {
  const L: Primitive[] = [];
  const M = 36;
  const W = 900 - 2 * M;
  L.push(box(M, M, W, W, 6, 2));
  L.push(rect(M, M, W, 176));
  L.push(text(M + 36, M + 26, 32, 'ELECTRONICS  ·  BOX', { rev: true }));
  L.push(text(M + 36, M + 26, 32, 'LOC B3·12', { align: 'R', width: W - 72, rev: true }));
  L.push(text(M + 36, M + 66, 96, 'E-0427', { w: 88, rev: true }));
  let y = M + 176 + 30;
  L.push(text(M + 36, y, 30, 'CONTENTS'));
  L.push(text(M + 36, y, 30, 'QTY', { align: 'R', width: W - 72 }));
  L.push(rect(M + 36, y + 42, W - 72, 4));
  y += 64;
  const rows: Array<[string, string]> = [
    ['Raspberry Pi Pico W', '6'],
    ['ESP32-S3 DevKitC-1', '4'],
    ['USB-C breakout boards', '10'],
    ['18650 holders, 2-cell', '8'],
    ['Dupont jumper sets', '3'],
  ];
  for (const [name, qty] of rows) {
    L.push(text(M + 36, y, 34, name, { w: 32 }));
    L.push(text(M + 36, y, 34, qty, { align: 'R', width: W - 72 }));
    L.push(rect(M + 36, y + 50, W - 72, 2));
    y += 64;
  }
  const fy = y + 24;
  L.push(rect(M + 36, fy, W - 72, 4));
  L.push(code128(M + 36, fy + 26, 90, 4, 'E-0427'));
  L.push(text(M + 36, fy + 128, 28, 'E-0427  ·  2026-10-16  ·  RK'));
  L.push(qr(M + W - 36 - 145, fy + 24, 5, 'https://inv.example/box/E-0427'));
  return L;
}
