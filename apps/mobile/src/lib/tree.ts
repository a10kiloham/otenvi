import type { ContainerNode } from '@/api/endpoints';

export interface TreeRow {
  node: ContainerNode;
  depth: number;
  hasKids: boolean;
  open: boolean;
}

/** Flatten the container tree for a list; with a filter, show matches and their ancestors expanded. */
export function flattenTree(nodes: ContainerNode[], open: Set<string>, filter: string, depth = 0): TreeRow[] {
  const out: TreeRow[] = [];
  const f = filter.trim().toLowerCase();
  for (const n of nodes) {
    const kids = n.children ?? [];
    const matches = !f || n.name.toLowerCase().includes(f) || n.short_code.toLowerCase().includes(f) || (n.content_hint ?? '').toLowerCase().includes(f) || (n.zone_code ?? '').toLowerCase() === f;
    const childRows = flattenTree(kids, open, filter, depth + 1);
    if (f) {
      if (matches || childRows.length) out.push({ node: n, depth, hasKids: kids.length > 0, open: true }, ...childRows);
    } else {
      const isOpen = open.has(n.id) || depth === 0;
      out.push({ node: n, depth, hasKids: kids.length > 0, open: isOpen });
      if (isOpen) out.push(...childRows);
    }
  }
  return out;
}

/**
 * For every container in the tree: how many items are in it and in everything inside it. A list of
 * containers that came without that number (what a search found) looks it up here.
 */
export function subtreeCounts(nodes: ContainerNode[] | null | undefined, into: Map<string, number> = new Map()): Map<string, number> {
  for (const n of nodes ?? []) {
    if (typeof n.subtree_item_count === 'number') into.set(n.id, n.subtree_item_count);
    subtreeCounts(n.children, into);
  }
  return into;
}

/**
 * The containers a container is in, the nearest first and the outermost last. Empty for one at the top
 * of the tree; null when the container is not in the tree (yet).
 */
export function ancestorsOf(nodes: ContainerNode[] | null | undefined, id: string, above: ContainerNode[] = []): ContainerNode[] | null {
  for (const n of nodes ?? []) {
    if (n.id === id) return above;
    const found = ancestorsOf(n.children, id, [n, ...above]);
    if (found) return found;
  }
  return null;
}
