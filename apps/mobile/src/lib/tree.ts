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
