/** Built-in label sizes at 300 dpi. User-editable copies live in the DB. */
export const DPI = 300;
export const DOTS_PER_MM = 12;

export interface BuiltinLabelSize {
  id: string;
  name: string;
  width_in: number;
  height_in: number;
  variant: 'item' | 'container-small' | 'container-large' | 'shelf' | 'compartment' | 'auto';
}

export const BUILTIN_LABEL_SIZES: BuiltinLabelSize[] = [
  { id: 'ls_1x1', name: '1x1', width_in: 1, height_in: 1, variant: 'item' },
  { id: 'ls_2x1', name: '2x1', width_in: 2, height_in: 1, variant: 'item' },
  { id: 'ls_1x05', name: '1x0.5', width_in: 1, height_in: 0.5, variant: 'compartment' },
  { id: 'ls_4x2', name: '4x2', width_in: 4, height_in: 2, variant: 'container-small' },
  { id: 'ls_3x3', name: '3x3', width_in: 3, height_in: 3, variant: 'container-small' },
  { id: 'ls_4x6', name: '4x6', width_in: 4, height_in: 6, variant: 'container-large' },
  { id: 'ls_4x1', name: '4x1', width_in: 4, height_in: 1, variant: 'shelf' },
];

export function dotsFor(inches: number, dpi = DPI): number {
  return Math.round(inches * dpi);
}
