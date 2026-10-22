/**
 * @inventory/zpl — primitive-list label engine for Zebra 300 dpi printers.
 * One primitive list → ZPL (emitZpl) and SVG (renderSvg). No bitmaps, integer dots only.
 */
import type { LabelFields } from '@inventory/shared';
import { emitZpl, type EmitOptions } from './emit-zpl.js';
import { rotatePrimitives, validatePrimitives, type Primitive, type Size, type TextPrim } from './primitives.js';
import { chooseDesign, designs, type Design, type SizeLike } from './designs/index.js';
import { measureText } from './fit-text.js';

export * from './primitives.js';
export { emitZpl, emitPrimitive, fieldData, prepareText, type EmitOptions } from './emit-zpl.js';
export { renderSvg, renderPrimitiveSvg, type SvgOptions } from './render-svg.js';
export { fitText, measureText, truncate, wrapText, type FitResult } from './fit-text.js';
export { ADVANCE, BASELINE, CAP_TOP, DESCENDER } from './font-metrics.js';
export { lintZpl, type LintResult, type LintOptions } from './lint.js';
export { code128Modules, code128Values, code128Width, CODE128_PATTERNS } from './code128.js';
export { qrMatrix, qrModules, qrMagFor, dataMatrixModules } from './qr.js';
export { testSheet, type TestSheetOptions } from './test-sheet.js';
export { designs, chooseDesign, type Design, type DesignFn, type SizeLike, type Variant } from './designs/index.js';
export { compose, pictogramCatalog, PICTOGRAM_NAMES, hasPictogram, type ComposeOptions, type CatalogEntry } from './pictograms/index.js';
export { storage4x6Reference, STORAGE_4X6_SIZE } from './reference/storage-4x6.js';
export { box3x3Reference, BOX_3X3_SIZE } from './reference/box-3x3.js';

export interface BuildOptions extends EmitOptions {
  /** force a design id instead of chooseDesign() */
  design?: string;
  /** validate geometry (default true); problems are returned, never thrown */
  validate?: boolean;
}

export interface BuiltLabel {
  design: Design;
  /** physical label size (^PW × ^LL) */
  size: Size;
  /** the size the design laid out on: equals `size` in portrait, swapped (h × w) in landscape */
  layout: Size;
  orientation: 'portrait' | 'landscape';
  /** primitives in physical label coordinates (already rotated for landscape) */
  primitives: Primitive[];
  zpl: string;
  /** validation problems (empty when clean) */
  problems: string[];
}

export const measureTextPrim = (p: TextPrim) => measureText(p.s, p.h, p.w ?? p.h);

/**
 * Build a label: pick the design, lay out primitives, emit ZPL, validate.
 * A landscape size (`orientation: 'landscape'`, e.g. the 4x6 landscape built-in) is laid out on the
 * swapped size (1800×1200) and rotated 90° clockwise into the physical 1200×1800 label, so ^PW/^LL
 * always equal the media and the preview shows what comes out of the printer.
 */
export function buildLabel(fields: LabelFields, size: SizeLike, opts: BuildOptions = {}): BuiltLabel {
  const sz: Size = { w: Math.round(size.w), h: Math.round(size.h) };
  const orientation = size.orientation === 'landscape' ? 'landscape' : 'portrait';
  const layout: Size = orientation === 'landscape' ? { w: sz.h, h: sz.w } : sz;
  const design = (opts.design && designs[opts.design]) || chooseDesign({ ...layout, variant: size.variant, orientation }, fields.kind);
  const laid = design.build(fields, layout);
  const primitives = orientation === 'landscape' ? rotatePrimitives(laid, layout, measureTextPrim) : laid;
  const { design: _d, validate, ...emit } = opts;
  const zpl = emitZpl(primitives, sz, emit);
  const problems = validate === false ? [] : validatePrimitives(primitives, sz, { measure: measureTextPrim, margin: Math.min(12, Math.floor(Math.min(sz.w, sz.h) * 0.04)) });
  return { design, size: sz, layout, orientation, primitives, zpl, problems };
}

/** Empty LabelFields with sane defaults (handy for tests and the gallery). */
export function emptyFields(kind: 'item' | 'container' = 'item'): LabelFields {
  return {
    kind, short_code: kind === 'item' ? 'I-00000' : 'C-00000', qr_url: 'https://otenvi.example.com/q/00000', name: '', primary_value: '', line2: '', line3: '',
    category_code: '', category_name: '', package: '', qty: '', mpn: '', manufacturer: '', parent_path: '', zone_code: '', contents: [],
    printed_date: '', label_style: 'solid', pictogram: null, params: {}, container_kind: '',
  };
}
