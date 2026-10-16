import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { emitZpl } from '../emit-zpl.js';
import { storage4x6Reference, STORAGE_4X6_SIZE } from '../reference/storage-4x6.js';
import { box3x3Reference, BOX_3X3_SIZE } from '../reference/box-3x3.js';
import { lintZpl } from '../lint.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const ref = (f: string) => fs.readFileSync(path.resolve(here, '../../../../docs/reference', f), 'utf8');

describe('golden reference labels', () => {
  it('reproduces storage_4x6.zpl byte for byte', () => {
    const zpl = emitZpl(storage4x6Reference(), STORAGE_4X6_SIZE, { prologue: 'reference' });
    expect(zpl).toBe(ref('storage_4x6.zpl'));
  });
  it('reproduces box_3x3.zpl byte for byte', () => {
    const zpl = emitZpl(box3x3Reference(), BOX_3X3_SIZE, { prologue: 'reference' });
    expect(zpl).toBe(ref('box_3x3.zpl'));
  });
  it('reference labels pass the lint (with the reference 2-dot rules allowed)', () => {
    const r = lintZpl(emitZpl(storage4x6Reference(), STORAGE_4X6_SIZE, { prologue: 'reference' }), { size: STORAGE_4X6_SIZE });
    expect(r.errors).toEqual([]);
  });
});
