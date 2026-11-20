/**
 * Moving things (pure helpers). One call moves any mix of items and containers; afterwards the
 * person is back where the things were, so they can carry on sorting that place. The flow itself is
 * `hooks/useMove.ts`; the destination list is `app/picker/container.tsx`.
 */
import type { ContainerNode } from '@/api/endpoints';
import { flattenTree } from './tree';

export interface MoveResult {
  to: string | null;
  /** what moved, with the container each thing was in before */
  items: Array<{ id: string; from: string | null }>;
  containers: Array<{ id: string; from: string | null }>;
  unchanged: number;
  /** containers whose identifier changed with the move: it starts with the code of the place they are in */
  recoded?: Array<{ id: string; from: string; to: string }>;
}

/** "3 items", "1 container", "3 items and 1 container". */
export function countLabel(items: number, containers: number): string {
  const part = (n: number, word: string) => (n ? `${n} ${word}${n === 1 ? '' : 's'}` : '');
  return [part(items, 'item'), part(containers, 'container')].filter(Boolean).join(' and ');
}

/** The same, kept short for a button or a page title: a mix is "4 things". */
export function shortCount(items: number, containers: number): string {
  return items && containers ? `${items + containers} things` : countLabel(items, containers);
}

/**
 * What the toast says once a move has happened. A container's identifier starts with the code of the
 * place it is in, so it changes with the move: the toast says what it is now (its label needs reprinting).
 */
export function movedText(r: MoveResult, destName: string): string {
  const n = r.items.length + r.containers.length;
  const where = destName || (r.items.length ? 'no container' : 'the top level');
  const text = n === 1 ? `Moved to ${where}` : `${countLabel(r.items.length, r.containers.length)} moved to ${where}`;
  const recoded = r.recoded ?? [];
  if (!recoded.length) return text;
  const only = n === 1 && r.containers.length === 1 ? recoded.find((x) => x.id === r.containers[0]!.id) : undefined;
  return only ? `${text}. It is now ${only.to}` : `${text}. ${recoded.length === 1 ? '1 identifier' : `${recoded.length} identifiers`} changed`;
}

/** The calls that put everything back: one for each place things came from. */
export function undoMoves(r: MoveResult): Array<{ to: string | null; items: string[]; containers: string[] }> {
  const groups = new Map<string | null, { to: string | null; items: string[]; containers: string[] }>();
  const group = (from: string | null) => {
    let g = groups.get(from);
    if (!g) groups.set(from, (g = { to: from, items: [], containers: [] }));
    return g;
  };
  for (const c of r.containers) group(c.from).containers.push(c.id);
  for (const i of r.items) group(i.from).items.push(i.id);
  return [...groups.values()];
}

/** Every container whose page or list shows something different after the move. */
export function touchedContainers(r: MoveResult): string[] {
  const ids = new Set<string>();
  for (const x of [...r.items, ...r.containers]) if (x.from) ids.add(x.from);
  for (const c of r.containers) ids.add(c.id);
  if (r.to) ids.add(r.to);
  return [...ids];
}

/** The tree without the given containers and everything inside them (nothing can be moved into itself). */
export function pruneTree(tree: ContainerNode[], exclude: ReadonlySet<string>): ContainerNode[] {
  if (!exclude.size) return tree;
  return tree.filter((n) => !exclude.has(n.id)).map((n) => ({ ...n, children: pruneTree(n.children ?? [], exclude) }));
}

/** Ids from the top of the tree down to `id` (inclusive); empty when it is not in the tree. */
export function pathTo(tree: ContainerNode[], id: string | null | undefined): string[] {
  if (!id) return [];
  for (const n of tree) {
    if (n.id === id) return [n.id];
    const below = pathTo(n.children ?? [], id);
    if (below.length) return [n.id, ...below];
  }
  return [];
}

export type PickerRow =
  | { type: 'header'; key: string; title: string }
  | {
      type: 'place';
      key: string;
      node: ContainerNode;
      depth: number;
      hasKids: boolean;
      open: boolean;
      /** the things being moved are in here now: shown, but not a destination */
      here: boolean;
      /** a recently used destination, listed above the tree with where it is */
      recent: boolean;
      /** names of the containers it is inside (recent rows only) */
      trail: string;
    };

export const MAX_RECENT_SHOWN = 4;

/**
 * Rows for the destination list: recently used destinations first (when not searching), then the
 * tree. Containers being moved are left out; the one the things are in is marked `here`.
 */
export function pickerRows(tree: ContainerNode[], opts: { open: ReadonlySet<string>; filter: string; from?: string | null; exclude?: string[]; recent?: string[] }): PickerRow[] {
  const pruned = pruneTree(tree, new Set(opts.exclude ?? []));
  const rows: PickerRow[] = flattenTree(pruned, opts.open as Set<string>, opts.filter).map((r) => ({ type: 'place', key: `t:${r.node.id}`, node: r.node, depth: r.depth, hasKids: r.hasKids, open: r.open, here: r.node.id === opts.from, recent: false, trail: '' }));
  if (opts.filter.trim() || !opts.recent?.length) return rows;
  const index = new Map<string, { node: ContainerNode; trail: string }>();
  const walk = (list: ContainerNode[], trail: string[]) => {
    for (const n of list) {
      index.set(n.id, { node: n, trail: trail.join(' › ') });
      walk(n.children ?? [], [...trail, n.name]);
    }
  };
  walk(pruned, []);
  const recent: PickerRow[] = [];
  for (const id of opts.recent) {
    const hit = index.get(id);
    if (!hit || id === opts.from || recent.length >= MAX_RECENT_SHOWN) continue;
    recent.push({ type: 'place', key: `r:${id}`, node: hit.node, depth: 0, hasKids: false, open: false, here: false, recent: true, trail: hit.trail });
  }
  if (!recent.length) return rows;
  return [{ type: 'header', key: 'h:recent', title: 'Recent' }, ...recent, { type: 'header', key: 'h:all', title: 'All places' }, ...rows];
}

/** Most recent first, no repeats, a short list. */
export function withRecent(list: string[] | undefined, id: string, max = 8): string[] {
  return [id, ...(list ?? []).filter((x) => x !== id)].slice(0, max);
}
