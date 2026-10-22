/** Shared TanStack Query hooks for reference data used across pages. */
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import type { CategoryNode, ContainerNode } from '../types';

export const keys = {
  taxonomy: ['taxonomy'] as const,
  containerTree: ['containers', 'tree'] as const,
  kinds: ['containers', 'kinds'] as const,
  printers: ['printers'] as const,
  labelSizes: ['label-sizes', 'offered'] as const,
  labelSizesAll: ['label-sizes', 'all'] as const,
  settings: ['settings'] as const,
  fields: ['fields'] as const,
  item: (id: string) => ['item', id] as const,
  container: (id: string) => ['container', id] as const,
  contents: (id: string, subtree: boolean) => ['container', id, 'contents', subtree] as const,
  form: (id: string | null) => ['form', id ?? 'none'] as const,
};

export const useTaxonomy = () => useQuery({ queryKey: keys.taxonomy, queryFn: api.taxonomy, staleTime: 60_000 });
export const useContainerTree = () => useQuery({ queryKey: keys.containerTree, queryFn: api.containerTree, staleTime: 30_000 });
export const useKinds = () => useQuery({ queryKey: keys.kinds, queryFn: api.containerKinds, staleTime: 300_000 });
export const usePrinters = () => useQuery({ queryKey: keys.printers, queryFn: api.printers, staleTime: 60_000 });
/** Offered sizes (what pickers show: 4x6, 4x6 landscape, 3x3 unless changed in Settings → Label sizes). */
export const useLabelSizes = () => useQuery({ queryKey: keys.labelSizes, queryFn: api.labelSizes, staleTime: 300_000 });
/** Every size incl. hidden ones (Settings → Label sizes, naming sizes in jobs/queues). */
export const useAllLabelSizes = () => useQuery({ queryKey: keys.labelSizesAll, queryFn: api.labelSizesAll, staleTime: 300_000 });
export const useSettings = () => useQuery({ queryKey: keys.settings, queryFn: api.settings, staleTime: 30_000 });
/** Server setting value by key. */
export const useSettingValue = (key: string): string | null => { const q = useSettings(); return q.data?.settings.find((x) => x.key === key)?.value ?? null; };
/** Items only get labels when Settings → Labels → "Offer item labels" is on (default off: labels go on containers). */
export const useItemLabelsEnabled = (): boolean => useSettingValue('item_labels_enabled') === '1';
export const useFields = () => useQuery({ queryKey: keys.fields, queryFn: api.fields, staleTime: 60_000 });
export const useCategoryForm = (id: string | null | undefined, enabled = true) =>
  useQuery({ queryKey: keys.form(id ?? null), queryFn: () => api.categoryForm(id ?? null), enabled, staleTime: 30_000 });

export function flattenTree<T extends { children: T[] }>(nodes: T[], depth = 0, out: Array<T & { depth: number }> = []): Array<T & { depth: number }> {
  for (const n of nodes) { out.push({ ...n, depth }); flattenTree(n.children, depth + 1, out); }
  return out;
}

export function findNode<T extends { id: string; children: T[] }>(nodes: T[], id: string): T | null {
  for (const n of nodes) { if (n.id === id) return n; const c = findNode(n.children, id); if (c) return c; }
  return null;
}

export function containerAncestors(nodes: ContainerNode[], id: string): ContainerNode[] {
  const path: ContainerNode[] = [];
  const walk = (list: ContainerNode[], acc: ContainerNode[]): boolean => {
    for (const n of list) {
      const next = [...acc, n];
      if (n.id === id) { path.push(...next); return true; }
      if (walk(n.children, next)) return true;
    }
    return false;
  };
  walk(nodes, []);
  return path;
}

export const categoryLeafFirst = (nodes: CategoryNode[]): CategoryNode[] => flattenTree(nodes).filter((n) => n.children.length === 0);
