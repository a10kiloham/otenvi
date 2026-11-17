/**
 * TanStack Query hooks. Query keys are namespaced so invalidation after mutations is simple.
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { Container, Item } from '@inventory/shared';
import { endpoints } from './endpoints';
import { ApiError } from './client';

export const keys = {
  health: ['health'] as const,
  search: (q: string, category?: string, container?: string) => ['search', q, category ?? '', container ?? ''] as const,
  item: (id: string) => ['item', id] as const,
  containers: ['containers'] as const,
  containerTree: ['containers', 'tree'] as const,
  container: (id: string) => ['container', id] as const,
  containerContents: (id: string) => ['container', id, 'contents'] as const,
  containerKinds: ['containers', 'kinds'] as const,
  categories: ['categories'] as const,
  categoryForm: (id: string | null) => ['categoryForm', id ?? 'none'] as const,
  fields: ['fields'] as const,
  settings: ['settings'] as const,
  printers: ['printers'] as const,
  labelSizes: ['labelSizes'] as const,
  recentItems: ['items', 'recent'] as const,
};

const retry = (count: number, err: unknown) => {
  if (err instanceof ApiError && (err.status === 404 || err.status === 400 || err.status === 409)) return false;
  return count < 1;
};

export function useHealth(enabled = true) {
  return useQuery({ queryKey: keys.health, queryFn: endpoints.health, enabled, staleTime: 30_000, retry });
}

export function useItem(id: string | undefined) {
  return useQuery({ queryKey: keys.item(id ?? ''), queryFn: () => endpoints.item(id!), enabled: !!id, staleTime: 10_000, retry });
}

export function useContainerTree() {
  return useQuery({ queryKey: keys.containerTree, queryFn: endpoints.containerTree, staleTime: 30_000, retry });
}

export function useContainers() {
  return useQuery({ queryKey: keys.containers, queryFn: endpoints.containers, staleTime: 30_000, retry });
}

export function useContainer(id: string | undefined) {
  return useQuery({ queryKey: keys.container(id ?? ''), queryFn: () => endpoints.container(id!), enabled: !!id, staleTime: 10_000, retry });
}

export function useContainerContents(id: string | undefined) {
  return useQuery({ queryKey: keys.containerContents(id ?? ''), queryFn: () => endpoints.containerContents(id!), enabled: !!id, staleTime: 10_000, retry });
}

export function useContainerKinds() {
  return useQuery({ queryKey: keys.containerKinds, queryFn: endpoints.containerKinds, staleTime: 5 * 60_000, retry });
}

export function useCategories() {
  return useQuery({ queryKey: keys.categories, queryFn: endpoints.categories, staleTime: 60_000, retry });
}

export function useCategoryForm(id: string | null | undefined, enabled = true) {
  return useQuery({ queryKey: keys.categoryForm(id ?? null), queryFn: () => endpoints.categoryForm(id ?? null), enabled, staleTime: 30_000, retry });
}

export function useFields() {
  return useQuery({ queryKey: keys.fields, queryFn: endpoints.fields, staleTime: 60_000, retry });
}

export function useServerSettings() {
  return useQuery({ queryKey: keys.settings, queryFn: endpoints.settings, staleTime: 60_000, retry });
}

export function usePrinters() {
  return useQuery({ queryKey: keys.printers, queryFn: endpoints.printers, staleTime: 60_000, retry });
}

export function useLabelSizes() {
  return useQuery({ queryKey: keys.labelSizes, queryFn: endpoints.labelSizes, staleTime: 60_000, retry });
}

export function useRecentItems(limit = 30) {
  return useQuery({ queryKey: keys.recentItems, queryFn: () => endpoints.items({ limit: String(limit), sort: 'created_desc' }), staleTime: 10_000, retry });
}

/** Server setting value by key (e.g. `default_item_label_size_id`). */
export function serverSetting(data: Awaited<ReturnType<typeof endpoints.settings>> | undefined, key: string): string | null {
  return data?.settings.find((s) => s.key === key)?.value ?? null;
}

/** Items only get labels when the server setting `item_labels_enabled` is on (default off: labels go on containers). */
export function useItemLabelsEnabled(): boolean {
  const server = useServerSettings();
  return serverSetting(server.data, 'item_labels_enabled') === '1';
}

export function invalidateItem(qc: QueryClient, id: string, containerIds: Array<string | null | undefined> = []) {
  qc.invalidateQueries({ queryKey: keys.item(id) });
  qc.invalidateQueries({ queryKey: ['search'] });
  qc.invalidateQueries({ queryKey: keys.recentItems });
  qc.invalidateQueries({ queryKey: keys.categories }); // last_used feeds the recent-category row
  for (const c of containerIds) if (c) qc.invalidateQueries({ queryKey: keys.container(c) });
  qc.invalidateQueries({ queryKey: keys.containerTree });
}

export function invalidateContainers(qc: QueryClient, ids: Array<string | null | undefined> = []) {
  qc.invalidateQueries({ queryKey: keys.containers });
  qc.invalidateQueries({ queryKey: keys.containerTree });
  for (const c of ids) if (c) qc.invalidateQueries({ queryKey: keys.container(c) });
}

/** After things moved between containers: every list, page and search result that showed them. */
export function invalidateAfterMove(qc: QueryClient, containerIds: Array<string | null | undefined>) {
  qc.invalidateQueries({ queryKey: ['item'] }); // also items inside a moved container: their location line changed
  qc.invalidateQueries({ queryKey: ['search'] });
  qc.invalidateQueries({ queryKey: keys.recentItems });
  invalidateContainers(qc, containerIds);
}

/** Optimistic quantity change. */
export function useQuantityMutation(item: Item | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { delta?: number; set?: number }) => endpoints.quantity(item!.id, body),
    onMutate: async (body) => {
      if (!item) return;
      await qc.cancelQueries({ queryKey: keys.item(item.id) });
      const prev = qc.getQueryData<Item>(keys.item(item.id));
      if (prev) {
        const quantity = body.set !== undefined ? body.set : Math.max(0, prev.quantity + (body.delta ?? 0));
        qc.setQueryData(keys.item(item.id), { ...prev, quantity, status: quantity === 0 ? 'depleted' : prev.status === 'depleted' ? 'active' : prev.status });
      }
      return { prev };
    },
    onError: (_e, _b, ctx) => {
      if (item && ctx?.prev) qc.setQueryData(keys.item(item.id), ctx.prev);
    },
    onSettled: () => {
      if (item) invalidateItem(qc, item.id, [item.container_id]);
    },
  });
}

export function useMoveItemMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, containerId }: { id: string; containerId: string | null; fromId?: string | null }) => endpoints.moveItem(id, containerId),
    onMutate: async ({ id, containerId }) => {
      const prev = qc.getQueryData<Item>(keys.item(id));
      if (prev) qc.setQueryData(keys.item(id), { ...prev, container_id: containerId });
      return { prev };
    },
    onError: (_e, { id }, ctx) => {
      if (ctx?.prev) qc.setQueryData(keys.item(id), ctx.prev);
    },
    onSettled: (_d, _e, { id, containerId, fromId }) => invalidateItem(qc, id, [containerId, fromId]),
  });
}

export function useMoveContainerMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, parentId }: { id: string; parentId: string | null; fromId?: string | null }) => endpoints.moveContainer(id, parentId),
    onSettled: (_d, _e, { id, parentId, fromId }) => invalidateContainers(qc, [id, parentId, fromId]),
  });
}

export type { Container, Item };
