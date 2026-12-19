/**
 * Typed fetch wrappers for the Workshop Inventory API (docs/API.md).
 * Every helper throws `ApiError` on non-2xx so callers get one consistent error shape:
 * `{ status, code, message, details }`. A 404 on a route that another milestone is still
 * building is surfaced as `ApiError` with `status === 404`; use `notAvailable(err)` to render
 * a friendly "not available yet" state.
 */
import type {
  AiModelsResponse, Category, ClassifyResult, EventRow, FieldRegistryEntry, IdentifyResponse, Item, ItemSupplier, LabelFields, LabelSize, LookupResponse,
  NormalizedPart, ParsedBarcode, ParsedQuery, PrintJob, Printer, SearchResponse, SupplierStatus,
} from '@inventory/shared';
import type {
  CategoryInput, ContainerDetail, ContainerInput, ContainerKind, ContainerNode, ContentsResponse, Container, FormResponse, Health, ImportResult,
  ItemDetail, ItemInput, LabelDesign, MediaMismatch, PrintRequest, PrintResponse, QueueResponse, SettingsResponse, SpendSummary, Stats, TaxonomyResponse,
 ScrapeInfo, BackupStatus } from './types';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  body?: unknown;
  constructor(status: number, message: string, code = 'error', details?: unknown, body?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.body = body;
  }
}

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;
/** True when a route from a milestone that is not merged yet answers 404/501. */
export const notAvailable = (e: unknown): boolean => isApiError(e) && (e.status === 404 || e.status === 501);
export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  /** send FormData / raw bodies as-is */
  raw?: boolean;
  signal?: AbortSignal;
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { body, raw, headers, ...rest } = opts;
  const init: RequestInit = { ...rest, headers: { accept: 'application/json', ...(headers as Record<string, string>) } };
  if (body !== undefined) {
    if (raw || body instanceof FormData) init.body = body as BodyInit;
    else {
      init.body = JSON.stringify(body);
      (init.headers as Record<string, string>)['content-type'] = 'application/json';
    }
  }
  const res = await fetch(path, init);
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  if (!res.ok) {
    const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    const msg = typeof d.error === 'string' ? d.error : typeof d.message === 'string' ? d.message : res.statusText || `HTTP ${res.status}`;
    throw new ApiError(res.status, msg, typeof d.code === 'string' ? d.code : `http_${res.status}`, d.details, data);
  }
  return data as T;
}

const qs = (params: Record<string, string | number | boolean | null | undefined>): string => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : '';
};

export const get = <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal });
export const post = <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body });
export const patch = <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body });
export const del = <T>(path: string) => request<T>(path, { method: 'DELETE' });

/* ---------- core ---------- */
export const api = {
  health: () => get<Health>('/api/health'),
  stats: () => get<Stats>('/api/stats'),
  search: (q: string, extra: { category?: string; container?: string; limit?: number; status?: string } = {}, signal?: AbortSignal) =>
    get<SearchResponse>(`/api/search${qs({ q, ...extra })}`, signal),
  parse: (q: string) => get<ParsedQuery>(`/api/parse${qs({ q })}`),
  resolve: (code: string) => get<{ kind: 'item' | 'container'; id: string; short_code: string; name: string }>(`/api/resolve/${encodeURIComponent(code)}`),
  events: (limit = 50, before?: string) => get<EventRow[]>(`/api/events${qs({ limit, before })}`),
  undo: (id: string) => post<{ ok: true }>(`/api/events/${id}/undo`),

  /* ---------- items ---------- */
  items: (p: Record<string, string | number | boolean | undefined> = {}) => get<{ items: Item[]; total: number }>(`/api/items${qs(p)}`),
  item: (id: string) => get<ItemDetail>(`/api/items/${id}`),
  createItem: (body: ItemInput) => post<Item>('/api/items', body),
  updateItem: (id: string, body: ItemInput) => patch<Item>(`/api/items/${id}`, body),
  deleteItem: (id: string) => del<{ ok: true }>(`/api/items/${id}`),
  moveItem: (id: string, container_id: string | null) => post<Item & { event_id?: string }>(`/api/items/${id}/move`, { container_id }),
  quantity: (id: string, body: { delta?: number; set?: number }) => post<Item>(`/api/items/${id}/quantity`, body),
  duplicateItem: (id: string, body: { clear_primary?: boolean; quantity?: number } = {}) => post<Item>(`/api/items/${id}/duplicate`, body),
  uploadItemImage: (id: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<Item>(`/api/items/${id}/image`, { method: 'POST', body: fd });
  },
  setItemImageToken: (id: string, image_token: string) => post<Item>(`/api/items/${id}/image`, { image_token }),
  itemSuppliers: (id: string) => get<ItemSupplier[]>(`/api/items/${id}/suppliers`),
  deleteItemSupplier: (id: string, sid: string) => del<{ ok: true }>(`/api/items/${id}/suppliers/${sid}`),
  refreshSuppliers: (id: string) => post<{ suppliers?: ItemSupplier[]; [k: string]: unknown }>(`/api/items/${id}/refresh-suppliers`),

  /* ---------- containers ---------- */
  containers: (parent_id?: string) => get<Container[]>(`/api/containers${qs({ parent_id })}`),
  containerTree: () => get<ContainerNode[]>('/api/containers/tree'),
  containerKinds: () => get<ContainerKind[]>('/api/containers/kinds'),
  upsertKind: (body: { id?: string; name: string; default_label_size_id?: string | null; icon?: string | null; sort_order?: number }) => post<ContainerKind>('/api/containers/kinds', body),
  deleteKind: (id: string) => del<{ ok: true }>(`/api/containers/kinds/${id}`),
  container: (id: string) => get<ContainerDetail>(`/api/containers/${id}`),
  createContainer: (body: ContainerInput & { name: string }) => post<Container>('/api/containers', body),
  updateContainer: (id: string, body: ContainerInput) => patch<Container>(`/api/containers/${id}`, body),
  deleteContainer: (id: string, opts: { move_to?: string | null; force?: boolean } = {}) =>
    del<{ ok: true }>(`/api/containers/${id}${qs({ move_to: opts.move_to ?? undefined, force: opts.force ? 1 : undefined })}`),
  moveContainer: (id: string, parent_id: string | null) => post<Container & { event_id?: string }>(`/api/containers/${id}/move`, { parent_id }),
  contents: (id: string, opts: { subtree?: boolean; sort?: string } = {}) => get<ContentsResponse>(`/api/containers/${id}/contents${qs({ subtree: opts.subtree ? 1 : undefined, sort: opts.sort })}`),

  /* ---------- taxonomy & fields ---------- */
  taxonomy: () => get<TaxonomyResponse>('/api/taxonomy'),
  categories: (counts = true) => get<Category[]>(`/api/categories${qs({ counts: counts ? 1 : undefined })}`),
  category: (id: string) => get<Category>(`/api/categories/${id}`),
  categoryForm: (id: string | null) => get<FormResponse>(`/api/categories/${id ?? 'none'}/form`),
  createCategory: (body: CategoryInput & { name: string }) => post<Category>('/api/categories', body),
  updateCategory: (id: string, body: CategoryInput) => patch<Category>(`/api/categories/${id}`, body),
  deleteCategory: (id: string, merge_into?: string | null) => del<{ ok: true }>(`/api/categories/${id}${qs({ merge_into: merge_into === undefined ? undefined : merge_into ?? 'null' })}`),
  adoptField: (id: string, def: import('@inventory/shared').ParamDef) => post<Category>(`/api/categories/${id}/adopt-field`, def),
  restoreDefaults: () => post<{ created: number }>('/api/categories/restore-defaults'),
  fields: () => get<FieldRegistryEntry[]>('/api/fields'),
  field: (key: string) => get<FieldRegistryEntry>(`/api/fields/${encodeURIComponent(key)}`),
  updateField: (key: string, body: { label?: string; type?: string; unit?: string | null }) => patch<FieldRegistryEntry>(`/api/fields/${encodeURIComponent(key)}`, body),
  suggestValues: (key: string, category_id?: string | null) => get<Array<{ value: string; count: number }>>(`/api/fields/${encodeURIComponent(key)}/suggest${qs({ category_id })}`),

  /* ---------- settings ---------- */
  settings: () => get<SettingsResponse>('/api/settings'),
  patchSettings: (body: Record<string, string | boolean | number | null>) => patch<SettingsResponse | { ok: true }>('/api/settings', body),
  testProvider: (provider: string) => post<{ ok: boolean; message?: string; error?: string; [k: string]: unknown }>(`/api/settings/test/${provider}`),
  backups: () => get<BackupStatus>('/api/backups'),
  backupNow: () => post<BackupStatus>('/api/backups'),
  aiModels: (provider: string) => get<AiModelsResponse>(`/api/ai/models/${provider}`),
  spend: () => get<SpendSummary>('/api/ai/spend'),
  printers: () => get<Printer[]>('/api/printers'),
  createPrinter: (body: Partial<Printer> & { name: string; host: string }) => post<Printer>('/api/printers', toPrinterBody(body)),
  updatePrinter: (id: string, body: Partial<Printer>) => patch<Printer>(`/api/printers/${id}`, toPrinterBody(body)),
  deletePrinter: (id: string) => del<{ ok: true }>(`/api/printers/${id}`),
  testPrinter: (id: string) => post<{ ok?: boolean; sent?: number; error?: string; [k: string]: unknown }>(`/api/printers/${id}/test`),
  printerStatus: (id: string) => get<{ ok?: boolean; reachable?: boolean; status?: unknown; error?: string; [k: string]: unknown }>(`/api/printers/${id}/status`),
  /** offered (non-hidden) sizes for pickers; `labelSizesAll` for Settings → Label sizes */
  labelSizes: () => get<LabelSize[]>('/api/label-sizes?offered=1'),
  labelSizesAll: () => get<LabelSize[]>('/api/label-sizes'),
  createLabelSize: (body: Partial<LabelSize> & { name: string; width_in: number; height_in: number }) => post<LabelSize>('/api/label-sizes', body),
  updateLabelSize: (id: string, body: Partial<LabelSize>) => patch<LabelSize>(`/api/label-sizes/${id}`, body),
  deleteLabelSize: (id: string) => del<{ ok: true }>(`/api/label-sizes/${id}`),

  /* ---------- labels & printing ---------- */
  labelSvgUrl: (kind: 'item' | 'container', id: string, size?: string | null) => `/api/labels/${kind}/${id}.svg${qs({ size })}`,
  labelPngUrl: (kind: 'item' | 'container', id: string, size?: string | null) => `/api/labels/${kind}/${id}/preview.png${qs({ size })}`,
  labelZpl: (kind: 'item' | 'container', id: string, size?: string | null, printer_id?: string | null) =>
    fetch(`/api/labels/${kind}/${id}.zpl${qs({ size, printer_id })}`).then(async (r) => { if (!r.ok) throw new ApiError(r.status, 'ZPL not available', `http_${r.status}`); return r.text(); }),
  labelFields: (kind: 'item' | 'container', id: string, size?: string | null) => get<LabelFields>(`/api/labels/${kind}/${id}/fields${qs({ size })}`),
  print: (body: PrintRequest) => post<PrintResponse>('/api/print', body),
  printRaw: (zpl: string, printer_id: string) => post<PrintResponse>('/api/print/raw', { zpl, printer_id }),
  printQueue: async (p: { category?: string; container?: string; created_after?: string; items?: string; all?: string } = {}): Promise<QueueResponse> => {
    // server shape: { groups: [{ size, items[], containers[] }], total_items, total_containers }
    const raw = await get<any>(`/api/print/queue${qs(p)}`);
    const groups = (raw.groups ?? []).map((g: any) => ({
      size_id: g.size?.id ?? g.size_id ?? '',
      size: g.size,
      entries: [
        ...(g.items ?? g.entries ?? []).map((e: any) => ({ kind: e.kind ?? 'item', ...e, size_id: g.size?.id ?? g.size_id ?? e.size_id })),
        // a container row carries its own `kind` (box, shelf, …): it must not replace 'container'
        ...(g.containers ?? []).map((e: any) => ({ ...e, kind: 'container', container_kind: e.container_kind ?? e.kind, size_id: g.size?.id ?? g.size_id ?? e.label_size_id })),
      ],
    }));
    return { items: raw.items ?? [], containers: raw.containers ?? [], groups, note: raw.note, item_labels_enabled: raw.item_labels_enabled };
  },
  printJobs: (limit = 50) => get<PrintJob[]>(`/api/print/jobs${qs({ limit })}`),
  printStreamUrl: (targets: Array<{ kind: string; id: string }>, printer_id?: string, size_id?: string, copies?: number) =>
    `/api/print/stream${qs({ targets: targets.map((t) => `${t.kind}:${t.id}`).join(','), printer_id, size_id, copies })}`,
  exportZplUrl: (targets: Array<{ kind: string; id: string }>, size?: string) => `/api/labels/export.zpl${qs({ ids: targets.map((t) => `${t.kind}:${t.id}`).join(','), size })}`,
  exportCsvUrl: (targets: Array<{ kind: string; id: string }>) => `/api/labels/export.csv${qs({ ids: targets.map((t) => `${t.kind}:${t.id}`).join(',') })}`,
  labelDesigns: () => get<{ designs: LabelDesign[]; sizes?: LabelSize[]; samples?: Array<{ size_id: string; kind: 'item' | 'container'; design: string }> }>('/api/labels/designs'),
  designPreviewUrl: (design: string, size: string) => `/api/labels/designs/${encodeURIComponent(design)}.svg${qs({ size })}`,
  galleryUrl: (pictogram?: string) => `/api/labels/gallery.svg${qs({ pictogram })}`,
  testSheetUrl: (size?: string) => `/api/labels/test-sheet.zpl${qs({ size })}`,

  /* ---------- lookup / identify ---------- */
  lookup: (query: string, hint?: string) => post<LookupResponse>('/api/lookup', { query, hint }),
  lookupStreamUrl: (q: string, hint?: string) => `/api/lookup/stream${qs({ q, hint })}`,
  supplierStatus: () => get<SupplierStatus[]>('/api/suppliers/status'),
  scrapeStatus: () => get<ScrapeInfo>('/api/scrape/status'),
  resetSupplier: (id: string) => post<SupplierStatus>(`/api/suppliers/${id}/reset`),
  parseBarcode: (raw: string) => post<ParsedBarcode>('/api/barcode/parse', { raw }),
  classify: (part: NormalizedPart) => post<ClassifyResult>('/api/classify', { part }),
  identify: (file: File, provider?: string, hint?: string) => {
    const fd = new FormData();
    fd.append('image', file);
    if (provider) fd.append('provider', provider);
    if (hint) fd.append('hint', hint);
    return request<IdentifyResponse>('/api/identify', { method: 'POST', body: fd });
  },

  /* ---------- import / export ---------- */
  importColumns: () => get<{ columns: string[]; note?: string }>('/api/import/columns'),
  importCsv: (body: { csv: string; mapping?: Record<string, string>; dry_run?: boolean; default_container_id?: string | null }) => post<ImportResult>('/api/import/csv', body),
  exportCsvAllUrl: '/api/export.csv',
  exportJsonAllUrl: '/api/export.json',
};

function toPrinterBody(body: Partial<Printer>) {
  const { is_default, ascii_safe, ...rest } = body;
  const out: Record<string, unknown> = { ...rest };
  if (is_default !== undefined) out.is_default = !!is_default;
  if (ascii_safe !== undefined) out.ascii_safe = !!ascii_safe;
  delete out.id; delete out.last_ok_at; delete out.last_error;
  return out;
}

export const isMediaMismatch = (e: unknown): e is ApiError & { body: MediaMismatch } => isApiError(e) && e.status === 409 && e.code === 'media_mismatch';

/** Image thumb URL for an item (server renders a JPEG thumb when `w` is given). */
export const thumbUrl = (item: { image_url?: string | null; id: string; image_path?: string | null }, w = 64): string | null => {
  const base = item.image_url ?? (item.image_path ? `/api/items/${item.id}/image` : null);
  if (!base) return null;
  return `${base}${base.includes('?') ? '&' : '?'}w=${w}`;
};

/* ---------- SSE ---------- */
export interface SseHandle { close(): void }
/**
 * Subscribe to a server-sent events route. `onEvent(name, data)` receives parsed JSON (or the raw string).
 * A 404/501 (route from a milestone that is not merged yet) makes EventSource close immediately, which we
 * report through `onError` with `fatal: true` so pages can show "not available yet".
 */
export function subscribe(url: string, onEvent: (name: string, data: unknown) => void, onError: (err: Error, fatal: boolean) => void, events: string[] = []): SseHandle {
  const parse = (raw: string) => { try { return JSON.parse(raw); } catch { return raw; } };
  let gotAny = false;
  const es = new EventSource(url);
  es.onopen = () => { gotAny = true; };
  es.onmessage = (ev) => { gotAny = true; onEvent('message', parse(ev.data)); };
  for (const name of events) es.addEventListener(name, (ev) => { gotAny = true; onEvent(name, parse((ev as MessageEvent).data)); });
  es.onerror = () => {
    if (es.readyState === EventSource.CLOSED) {
      es.close();
      onError(new ApiError(gotAny ? 500 : 404, gotAny ? 'Stream closed' : 'Stream not available yet', gotAny ? 'stream_closed' : 'http_404'), true);
    } else onError(new Error('Stream reconnecting'), false);
  };
  return { close: () => es.close() };
}
