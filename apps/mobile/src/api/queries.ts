/**
 * TanStack Query hooks. Query keys are namespaced so invalidation after mutations is simple.
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { offlineContainer, offlineContainers, offlineContents, offlineItem, offlineItems, offlineResolve, offlineSearch, offlineTree } from '@inventory/shared';
import type { Container, Item, SearchResponse } from '@inventory/shared';
import { readThrough } from '@/store/offline';
import { endpoints, type ContainerContents, type ContainerDetail, type ItemDetail } from './endpoints';
import { toast } from '@/lib/toast';
import { ApiError, errorMessage } from './client';

export const keys = {
  health: ['health'] as const,
  search: (q: string, category?: string, container?: string) => ['search', q, category ?? '', container ?? ''] as const,
  item: (id: string) => ['item', id] as const,
  containers: ['containers'] as const,
  containerTree: ['containers', 'tree'] as const,
  container: (id: string) => ['container', id] as const,
  containerContents: (id: string) => ['container', id, 'contents'] as const,
  /** under `container(id)`, so whatever refreshes the container refreshes its photos too */
  contentsPhotos: (id: string) => ['container', id, 'photos'] as const,
  /** every photo kept from "Items from photo" (the gallery) */
  keptPhotos: ['contents-photos'] as const,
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

/*
 * Reads the phone can answer from its own copy of the catalogue when the server cannot be reached
 * (`store/offline.ts`). The copy holds every item and container, but not everything about them:
 * suppliers, a category's fields and a container's photo stay as they were last loaded, if they were.
 */
export const read = {
  item: (qc: QueryClient, id: string) =>
    readThrough<ItemDetail>(() => endpoints.item(id), (ix) => {
      const it = offlineItem(ix, id);
      if (!it) return null;
      const prev = qc.getQueryData<ItemDetail>(keys.item(id));
      return { suppliers: prev?.suppliers, ...it, schema: prev?.schema ?? [], form: prev?.form ?? { fields: [], extraKeys: [] } };
    }),
  recentItems: (limit: number) => readThrough(() => endpoints.items({ limit: String(limit), sort: 'created_desc' }), (ix) => offlineItems(ix, { limit, sort: 'created_desc' })),
  containerTree: () => readThrough(endpoints.containerTree, offlineTree),
  containers: () => readThrough(endpoints.containers, offlineContainers),
  container: (qc: QueryClient, id: string) =>
    readThrough<ContainerDetail>(() => endpoints.container(id), (ix) => {
      const c = offlineContainer(ix, id);
      if (!c) return null;
      const prev = qc.getQueryData<ContainerDetail>(keys.container(id));
      return { ...c, summary: { ...c.summary, groups: prev?.summary.groups ?? [] }, photo: prev?.photo ?? null };
    }),
  containerContents: (id: string) => readThrough<ContainerContents>(() => endpoints.containerContents(id), (ix) => offlineContents(ix, id)),
  containerKinds: () => readThrough(endpoints.containerKinds, (ix) => (ix.snapshot.kinds.length ? ix.snapshot.kinds : null)),
  /** `container`: only what is in that container and in everything inside it */
  search: (q: string, opts: { limit?: number; container?: string; signal?: AbortSignal } = {}) => readThrough<SearchResponse>(() => endpoints.search(q, opts), (ix) => offlineSearch(ix, q, { limit: opts.limit, container: opts.container })),
  /** what a scanned or typed code is; a code the copy does not know is still asked of the server */
  resolve: (code: string) => readThrough(() => endpoints.resolve(code), (ix) => offlineResolve(ix, code)),
};

/**
 * Search as the person types: everything, or (`container`) what is in one container and in everything
 * inside it. While the next answer is on its way the last one stays shown.
 */
export function useSearch(query: string, container?: string, limit = 60) {
  return useQuery({ ...searchQuery(query, container, limit), placeholderData: (prev) => prev });
}

/**
 * How a search is asked and kept, for `useSearch` and for asking several at once (the same words in
 * each container above the one that had nothing: `components/Found.tsx`). They share one answer.
 */
export function searchQuery(query: string, container?: string, limit = 60) {
  return {
    queryKey: keys.search(query, undefined, container),
    queryFn: ({ signal }: { signal?: AbortSignal }) => read.search(query, { limit, container, signal }),
    enabled: query.length > 0,
    staleTime: 15_000,
    retry: (n: number, e: unknown) => !(e instanceof ApiError && e.status < 500) && n < 1,
  };
}

export function useHealth(enabled = true) {
  return useQuery({ queryKey: keys.health, queryFn: endpoints.health, enabled, staleTime: 30_000, retry });
}

export function useItem(id: string | undefined) {
  return useQuery({ queryKey: keys.item(id ?? ''), queryFn: ({ client }) => read.item(client, id!), enabled: !!id, staleTime: 10_000, retry });
}

export function useContainerTree() {
  return useQuery({ queryKey: keys.containerTree, queryFn: read.containerTree, staleTime: 30_000, retry });
}

export function useContainers() {
  return useQuery({ queryKey: keys.containers, queryFn: read.containers, staleTime: 30_000, retry });
}

export function useContainer(id: string | undefined) {
  return useQuery({ queryKey: keys.container(id ?? ''), queryFn: ({ client }) => read.container(client, id!), enabled: !!id, staleTime: 10_000, retry });
}

export function useContainerContents(id: string | undefined) {
  return useQuery({ queryKey: keys.containerContents(id ?? ''), queryFn: () => read.containerContents(id!), enabled: !!id, staleTime: 10_000, retry });
}

/** The photos the container's items were read from ("Items from photo"), newest first. */
export function useContentsPhotos(id: string | undefined) {
  return useQuery({ queryKey: keys.contentsPhotos(id ?? ''), queryFn: () => endpoints.contentsPhotos(id!).then((r) => r.photos), enabled: !!id, staleTime: 10_000, retry });
}

/** Every photo kept from "Items from photo", newest first (the gallery; a container's page asks for its own). */
export function useKeptPhotos(enabled = true) {
  return useQuery({ queryKey: keys.keptPhotos, queryFn: () => endpoints.keptPhotos().then((r) => r.photos), enabled, staleTime: 0, retry });
}

/** After photos were deleted or read again: the gallery, and every page that shows what the reading changed. */
export function invalidateKeptPhotos(qc: QueryClient, containerIds: Array<string | null | undefined>, opts: { itemsChanged?: boolean } = {}) {
  qc.invalidateQueries({ queryKey: keys.keptPhotos });
  if (opts.itemsChanged) invalidateAfterDelete(qc, containerIds);
  else for (const c of containerIds) if (c) qc.invalidateQueries({ queryKey: keys.contentsPhotos(c) });
}

export function useContainerKinds() {
  return useQuery({ queryKey: keys.containerKinds, queryFn: read.containerKinds, staleTime: 5 * 60_000, retry });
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
  return useQuery({ queryKey: keys.recentItems, queryFn: () => read.recentItems(limit), staleTime: 10_000, retry });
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

/**
 * Take rows out of the lists that showed them straight away, after they were moved or deleted; the
 * refetch that follows confirms it. `everywhere`: the things no longer exist, so they also leave the
 * search results and the list of recently added items (a moved thing stays there, in its new place).
 */
export function dropFromLists(qc: QueryClient, rows: Array<{ id: string; from: string | null }>, opts: { everywhere?: boolean } = {}) {
  const gone = new Set(rows.map((x) => x.id));
  if (!gone.size) return;
  for (const from of new Set(rows.map((x) => x.from))) {
    if (!from) continue;
    qc.setQueryData<ContainerContents>(keys.containerContents(from), (old) => old && { ...old, items: old.items.filter((i) => !gone.has(i.id)), children: old.children.filter((c) => !gone.has(c.id)), total: Math.max(0, old.total - old.items.filter((i) => gone.has(i.id)).length) });
    qc.setQueryData<ContainerDetail>(keys.container(from), (old) => old && { ...old, summary: { ...old.summary, children: old.summary.children.filter((c) => !gone.has(c.id)) } });
  }
  if (!opts.everywhere) return;
  qc.setQueriesData<SearchResponse>({ queryKey: ['search'] }, (old) => {
    if (!old?.results) return old;
    const results = old.results.filter((r) => !gone.has(r.id));
    return results.length === old.results.length ? old : { ...old, results, total: Math.max(0, old.total - (old.results.length - results.length)) };
  });
  qc.setQueryData<{ items: Item[]; total: number }>(keys.recentItems, (old) => old && { ...old, items: old.items.filter((i) => !gone.has(i.id)) });
}

/** After things were deleted: every list, page and search result that showed them. */
export function invalidateAfterDelete(qc: QueryClient, containerIds: Array<string | null | undefined>) {
  invalidateAfterMove(qc, containerIds); // what was inside a deleted container moved up: the same lists changed
  qc.invalidateQueries({ queryKey: keys.categories }); // item counts beside the categories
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
    onError: (e, _b, ctx) => {
      if (item && ctx?.prev) qc.setQueryData(keys.item(item.id), ctx.prev);
      toast(errorMessage(e), { kind: 'error' }); // the number jumps back: say why (not connected, most often)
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
