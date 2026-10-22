/** Built-in label sizes at 300 dpi. User-editable copies live in the DB. */
export const DPI = 300;
export const DOTS_PER_MM = 12;

export interface BuiltinLabelSize {
  id: string;
  name: string;
  width_in: number;
  height_in: number;
  variant: 'item' | 'container-small' | 'container-large' | 'shelf' | 'compartment' | 'auto';
  /** content rotation on the media: 'landscape' lays out h×w and rotates 90° into the w×h label (default portrait) */
  orientation?: 'portrait' | 'landscape';
  /** hidden sizes stay in the DB (data is preserved) but are not offered in pickers */
  hidden?: boolean;
}

/**
 * Offered (visible) sizes are the three container labels: 4x6 portrait, 4x6 landscape (same media,
 * content rotated) and 3x3. The item/strip sizes stay as hidden built-ins so old data keeps working
 * and the user can unhide them in Settings → Label sizes.
 */
export const BUILTIN_LABEL_SIZES: BuiltinLabelSize[] = [
  { id: 'ls_4x6', name: '4x6', width_in: 4, height_in: 6, variant: 'container-large' },
  { id: 'ls_4x6l', name: '4x6 landscape', width_in: 4, height_in: 6, variant: 'container-large', orientation: 'landscape' },
  { id: 'ls_3x3', name: '3x3', width_in: 3, height_in: 3, variant: 'container-small' },
  { id: 'ls_1x1', name: '1x1', width_in: 1, height_in: 1, variant: 'item', hidden: true },
  { id: 'ls_2x1', name: '2x1', width_in: 2, height_in: 1, variant: 'item', hidden: true },
  { id: 'ls_1x05', name: '1x0.5', width_in: 1, height_in: 0.5, variant: 'compartment', hidden: true },
  { id: 'ls_4x2', name: '4x2', width_in: 4, height_in: 2, variant: 'container-small', hidden: true },
  { id: 'ls_4x1', name: '4x1', width_in: 4, height_in: 1, variant: 'shelf', hidden: true },
];

/** The three sizes offered in pickers by default. */
export const OFFERED_LABEL_SIZE_IDS = ['ls_4x6', 'ls_4x6l', 'ls_3x3'] as const;

/** Two sizes share physical media when their dots match (4x6 and 4x6 landscape are the same roll). */
export function sameMedia(a: { width_dots: number; height_dots: number } | null | undefined, b: { width_dots: number; height_dots: number } | null | undefined): boolean {
  return !!a && !!b && a.width_dots === b.width_dots && a.height_dots === b.height_dots;
}

export function dotsFor(inches: number, dpi = DPI): number {
  return Math.round(inches * dpi);
}
