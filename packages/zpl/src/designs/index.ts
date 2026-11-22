import type { LabelFields } from '@inventory/shared';
import type { Primitive, Size } from '../primitives.js';
import { item1x1 } from './item-1x1.js';
import { item2x1 } from './item-2x1.js';
import { item1x05 } from './item-1x05.js';
import { containerMini } from './container-mini.js';
import { container4x2 } from './container-4x2.js';
import { container3x3 } from './container-3x3.js';
import { containerQuarter } from './container-quarter.js';
import { container4x6 } from './container-4x6.js';
import { container4x6l } from './container-4x6l.js';
import { shelf4x1 } from './shelf-4x1.js';

export type DesignFn = (fields: LabelFields, size: Size) => Primitive[];
export type Variant = 'item' | 'container-small' | 'container-large' | 'container-quarter' | 'shelf' | 'compartment' | 'auto';

export interface Design {
  id: string;
  kind: 'item' | 'container';
  label: string;
  /** nominal size in dots */
  nominal: Size;
  build: DesignFn;
}

export const designs: Record<string, Design> = {
  'item-1x1': { id: 'item-1x1', kind: 'item', label: 'Item 1x1', nominal: { w: 300, h: 300 }, build: item1x1 },
  'item-2x1': { id: 'item-2x1', kind: 'item', label: 'Item 2x1 pictorial', nominal: { w: 600, h: 300 }, build: item2x1 },
  'item-1x0.5': { id: 'item-1x0.5', kind: 'item', label: 'Compartment 1x0.5', nominal: { w: 300, h: 150 }, build: item1x05 },
  'container-mini': { id: 'container-mini', kind: 'container', label: 'Container mini (bag/reel/envelope)', nominal: { w: 300, h: 300 }, build: containerMini },
  'container-4x2': { id: 'container-4x2', kind: 'container', label: 'Container 4x2', nominal: { w: 1200, h: 600 }, build: container4x2 },
  'container-3x3': { id: 'container-3x3', kind: 'container', label: 'Container 3x3 box', nominal: { w: 900, h: 900 }, build: container3x3 },
  'container-quarter': { id: 'container-quarter', kind: 'container', label: 'Container quarter of a 3x3', nominal: { w: 900, h: 900 }, build: containerQuarter },
  'container-4x6': { id: 'container-4x6', kind: 'container', label: 'Container 4x6 portrait', nominal: { w: 1200, h: 1800 }, build: container4x6 },
  'container-4x6l': { id: 'container-4x6l', kind: 'container', label: 'Container 4x6 landscape', nominal: { w: 1800, h: 1200 }, build: container4x6l },
  'shelf-4x1': { id: 'shelf-4x1', kind: 'container', label: 'Shelf strip 4x1', nominal: { w: 1200, h: 300 }, build: shelf4x1 },
};

export interface SizeLike extends Size { variant?: Variant | string | null; orientation?: 'portrait' | 'landscape' | string | null }

/**
 * Pick a design by size variant, else by area / aspect ratio (layouts adapt to the real W×H).
 * `size` is the layout size: for a landscape label buildLabel() passes the swapped (h × w) size,
 * so a 4x6 landscape arrives as 1800×1200 and gets the landscape design.
 */
export function chooseDesign(size: SizeLike, kind: 'item' | 'container'): Design {
  const aspect = size.w / size.h;
  const areaIn = (size.w / 300) * (size.h / 300);
  const v = size.variant ?? 'auto';
  if (kind === 'item') {
    if (v === 'compartment' || size.h <= 180) return designs['item-1x0.5'];
    if (v === 'shelf' || aspect >= 1.6) return designs['item-2x1'];
    return designs['item-1x1'];
  }
  if (v === 'shelf') return designs['shelf-4x1'];
  if (v === 'container-quarter') return designs['container-quarter'];
  if (v === 'container-large') return aspect > 1 ? designs['container-4x6l'] : designs['container-4x6'];
  if (v === 'container-small') return aspect >= 1.6 ? designs['container-4x2'] : designs['container-3x3'];
  if (v === 'item' || v === 'compartment' || areaIn <= 2.5) return designs['container-mini'];
  if (aspect >= 3) return designs['shelf-4x1'];
  if (aspect >= 1.6) return designs['container-4x2'];
  if (areaIn >= 15) return aspect > 1 ? designs['container-4x6l'] : designs['container-4x6'];
  return designs['container-3x3'];
}
