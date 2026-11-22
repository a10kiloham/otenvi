/** Built-in label sizes at 300 dpi. User-editable copies live in the DB. */
export const DPI = 300;
export const DOTS_PER_MM = 12;

export interface BuiltinLabelSize {
  id: string;
  name: string;
  width_in: number;
  height_in: number;
  variant: 'item' | 'container-small' | 'container-large' | 'container-quarter' | 'shelf' | 'compartment' | 'auto';
  /** content rotation on the media: 'landscape' lays out h×w and rotates 90° into the w×h label (default portrait) */
  orientation?: 'portrait' | 'landscape';
  /** hidden sizes stay in the DB (data is preserved) but are not offered in pickers */
  hidden?: boolean;
  /** place in pickers, for a size added after the others: the rows already in a database keep theirs (default: place in this list × 10) */
  sort_order?: number;
}

/**
 * Offered (visible) sizes are the container labels: 4x6 portrait, 4x6 landscape (same media,
 * content rotated), 3x3 and Quarter 3x3 (the 3x3 roll with only its top-left quarter printed, cut
 * out by hand, for a container too small for a whole label). The item/strip sizes stay as hidden
 * built-ins so old data keeps working and the user can unhide them in Settings → Label sizes.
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
  // added later, so it is last here and placed after 3x3 by its sort order
  { id: 'ls_3x3q', name: 'Quarter 3x3', width_in: 3, height_in: 3, variant: 'container-quarter', sort_order: 25 },
];

/** The sizes offered in pickers by default, in picker order. */
export const OFFERED_LABEL_SIZE_IDS = ['ls_4x6', 'ls_4x6l', 'ls_3x3', 'ls_3x3q'] as const;

/** Where a built-in size sits in pickers. */
export function builtinSortOrder(id: string): number {
  const i = BUILTIN_LABEL_SIZES.findIndex((s) => s.id === id);
  return i < 0 ? 100 : (BUILTIN_LABEL_SIZES[i]!.sort_order ?? i * 10);
}

/**
 * The built-in size whose roll a built-in size is printed on: the first one of the same inches
 * (4x6 for 4x6 landscape, 3x3 for Quarter 3x3, itself for a size with a roll of its own).
 */
export function rollSizeId(id: string): string | null {
  const s = BUILTIN_LABEL_SIZES.find((x) => x.id === id);
  if (!s) return null;
  return BUILTIN_LABEL_SIZES.find((x) => x.width_in === s.width_in && x.height_in === s.height_in)?.id ?? null;
}

/** Two sizes share physical media when their dots match (4x6 and 4x6 landscape are the same roll). */
export function sameMedia(a: { width_dots: number; height_dots: number } | null | undefined, b: { width_dots: number; height_dots: number } | null | undefined): boolean {
  return !!a && !!b && a.width_dots === b.width_dots && a.height_dots === b.height_dots;
}

export function dotsFor(inches: number, dpi = DPI): number {
  return Math.round(inches * dpi);
}
