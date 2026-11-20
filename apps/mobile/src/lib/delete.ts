/**
 * Deleting everything ticked in a list (pure helpers): what the pop-up asks before anything is
 * deleted, and what the message says afterwards. The flow itself is `hooks/useDelete.ts`.
 *
 * An item is deleted for good. A container is removed and whatever is inside it moves up to the
 * place it was in; the pop-up says so, because that is not what "delete" suggests.
 */
import { countLabel } from './move';

export interface DeleteResult {
  /** what was deleted, with the container each thing was in */
  items: Array<{ id: string; from: string | null }>;
  containers: Array<{ id: string; from: string | null }>;
  /** already gone when the request arrived */
  missing: number;
}

export interface DeleteWhat {
  /** names of the ticked items */
  items: string[];
  /** the ticked containers; `hasContents`: something is inside it */
  containers: Array<{ name: string; hasContents?: boolean }>;
  /** where the contents of a deleted container end up (empty: the top level) */
  parentName?: string | null;
}

/** How many names the pop-up lists before it says "and N more". */
export const MAX_NAMES_ASKED = 4;

/** One name per line, the first few only: enough to see that the right rows were ticked. */
function nameLines(names: string[]): string {
  const shown = names.slice(0, MAX_NAMES_ASKED);
  const more = names.length - shown.length;
  return [...shown, ...(more > 0 ? [`and ${more} more`] : [])].join('\n');
}

/** What becomes of the things inside the containers being deleted. */
function contentsLine(containers: DeleteWhat['containers'], parentName?: string | null): string {
  const one = containers.length === 1;
  if (!containers.some((c) => c.hasContents)) return one ? 'It is empty, so nothing else changes.' : 'They are empty, so nothing else changes.';
  return `Everything inside ${one ? '' : 'them '}moves up to ${parentName || 'the top level'}. Nothing inside is deleted.`;
}

/** The pop-up shown before anything ticked is deleted. */
export function deleteQuestion(what: DeleteWhat): { title: string; message: string } {
  const items = what.items.length;
  const boxes = what.containers.length;
  if (!boxes) {
    if (items === 1) return { title: 'Delete this item?', message: `${what.items[0]}\n\nThis cannot be undone.` };
    return { title: `Delete ${countLabel(items, 0)}?`, message: `${nameLines(what.items)}\n\nThis cannot be undone.` };
  }
  if (!items) {
    if (boxes === 1) return { title: `Delete ${what.containers[0]!.name}?`, message: contentsLine(what.containers, what.parentName) };
    return { title: `Delete ${countLabel(0, boxes)}?`, message: `${nameLines(what.containers.map((c) => c.name))}\n\n${contentsLine(what.containers, what.parentName)}` };
  }
  // a mix: say what happens to each kind, since it is not the same
  const itemPart = items === 1 ? `${what.items[0]} is deleted for good.` : `The ${items} items are deleted for good.`;
  const full = what.containers.some((c) => c.hasContents);
  const subject = boxes === 1 ? what.containers[0]!.name : `the ${boxes} containers`;
  const boxPart = full
    ? `Everything inside ${subject} moves up to ${what.parentName || 'the top level'}. Nothing inside is deleted.`
    : `${subject.charAt(0).toUpperCase()}${subject.slice(1)} ${boxes === 1 ? 'is' : 'are'} empty, so nothing else changes.`;
  return { title: `Delete ${countLabel(items, boxes)}?`, message: `${itemPart}\n\n${boxPart}\n\nThis cannot be undone.` };
}

/** What the message says once the deletion has happened. */
export function deletedText(r: DeleteResult): string {
  const items = r.items.length;
  const boxes = r.containers.length;
  if (!items && !boxes) return r.missing ? 'Already deleted' : 'Nothing to delete';
  if (items === 1 && !boxes) return 'Item deleted';
  if (boxes === 1 && !items) return 'Container deleted';
  return `${countLabel(items, boxes)} deleted`;
}

/** Every container whose page or list shows something different after the deletion. */
export function touchedByDelete(r: DeleteResult): string[] {
  const ids = new Set<string>();
  for (const x of [...r.items, ...r.containers]) if (x.from) ids.add(x.from);
  for (const c of r.containers) ids.add(c.id);
  return [...ids];
}
