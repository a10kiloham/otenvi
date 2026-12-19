/**
 * "Up" navigation for container and item pages. The header's back arrow leads to the parent entry
 * (an item's box, a box's room, a top-level place's list), not to whichever screen was open before,
 * and is labelled with that parent's name.
 * Pure helpers here; the header itself is `components/UpHeader.tsx`.
 */
import type { ContainerNode } from '@/api/endpoints';

export const CONTAINER_ROUTE = 'container/[id]/index';
export const TABS_ROUTE = '(tabs)';

/** A kind of thing as a heading: "box" → "Box", "parts drawer" → "Parts Drawer". */
export function kindLabel(kind: string | null | undefined, kinds?: Array<{ id: string; name: string }> | null): string {
  const name = (kinds?.find((k) => k.id === kind)?.name ?? kind ?? '').replace(/_/g, ' ').trim();
  return name.replace(/(^|[\s-])(\S)/g, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

export type UpTarget =
  | { to: 'container'; id: string; label: string } // the parent container
  | { to: 'places'; label: string } // a top-level place: the Places list
  | { to: 'back'; label: string }; // parent not known (still loading, or an item in no container)

export const UP_BACK: UpTarget = { to: 'back', label: 'Back' };
export const UP_PLACES: UpTarget = { to: 'places', label: 'Places' };

/**
 * `parent`: the containing container, `null` when there is none above, `undefined` when not known yet.
 * The arrow is labelled with the parent's name ("Home", "Top Shelf"): that says where it leads. Without
 * a name it falls back to what the parent is ("Box"), then to "Back".
 */
export function upTo(parent: { id: string; kind: string; name?: string | null } | null | undefined, kinds?: Array<{ id: string; name: string }> | null): UpTarget {
  if (parent === undefined) return UP_BACK;
  if (parent === null) return UP_PLACES;
  return { to: 'container', id: parent.id, label: parent.name?.trim() || kindLabel(parent.kind, kinds) || 'Back' };
}

/** Find a container and its parent in the tree (used before a page's own data has arrived). */
export function findInTree(tree: ContainerNode[] | null | undefined, id: string | undefined, parent: ContainerNode | null = null): { node: ContainerNode; parent: ContainerNode | null } | null {
  if (!id) return null;
  for (const n of tree ?? []) {
    if (n.id === id) return { node: n, parent };
    const hit = findInTree(n.children, id, n);
    if (hit) return hit;
  }
  return null;
}

export interface StackRoute {
  name: string;
  params?: object;
  state?: { index?: number; routes: Array<{ name: string }> };
}

export type UpAction =
  | { type: 'pop'; count: number } // the parent is already underneath: go back to it
  | { type: 'replace'; id: string } // it is not: put the parent in this screen's place
  | { type: 'places' } // leave the stack for the Places list
  | { type: 'back' };

/** How to get from the screen at `index` of the stack to the target. */
export function upAction(routes: StackRoute[], index: number, target: UpTarget): UpAction {
  if (target.to === 'back') return { type: 'back' };
  if (target.to === 'container') {
    for (let i = index - 1; i >= 0; i--) {
      const r = routes[i]!;
      if (r.name === CONTAINER_ROUTE && (r.params as { id?: string } | undefined)?.id === target.id) return { type: 'pop', count: index - i };
    }
    return { type: 'replace', id: target.id };
  }
  const prev = routes[index - 1];
  const tab = prev?.state ? prev.state.routes[prev.state.index ?? 0]?.name : undefined;
  if (prev?.name === TABS_ROUTE && tab === 'places') return { type: 'pop', count: 1 };
  return { type: 'places' };
}
