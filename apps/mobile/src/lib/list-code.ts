/**
 * The code shown in front of a container's name in a list (pure): "US-B001 - Teal 64L Box".
 *
 * It is the code printed on the container's label, so a row in the app can be matched to the box on
 * the shelf at a glance. A place (building, room…) stands somewhere and carries no label; its code is
 * printed nowhere, so it is not shown.
 */
import { displayCode } from '@inventory/shared';

/** Kinds that are places when the server's list of kinds has not arrived yet. */
const PLACE_KINDS = ['building', 'room', 'workspace', 'vehicle'];

export interface KindInfo { id: string; has_label?: number | boolean }

/** Whether containers of this kind get a label. */
export function kindHasLabel(kind: string, kinds?: KindInfo[] | null): boolean {
  const k = kinds?.find((x) => x.id === kind);
  if (k && k.has_label !== undefined) return !(k.has_label === 0 || k.has_label === false);
  return !PLACE_KINDS.includes(kind);
}

/** The code to show before the name, or null when there is none to show. */
export function listCode(c: { short_code?: string | null; kind: string }, kinds?: KindInfo[] | null): string | null {
  if (!c.short_code || !kindHasLabel(c.kind, kinds)) return null;
  return displayCode('container', c.short_code);
}
