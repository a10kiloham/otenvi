import { File } from 'expo-file-system';
import type {
  Category,
  Container,
  ContainerCrumb,
  EventRow,
  FieldRegistryEntry,
  IdentifyResponse,
  Item,
  ContentsPhoto,
  ItemsFromPhotoResponse,
  LabelSize,
  NameSuggestion,
  Photo,
  LookupResponse,
  ParamDef,
  ParsedQuery,
  Printer,
  SearchResponse,
  SettingPublic,
} from '@inventory/shared';
import { api, authHeaders, baseUrl } from './client';
import type { DeleteResult } from '@/lib/delete';
import type { MoveResult } from '@/lib/move';

export interface Health {
  ok: boolean;
  version: string;
  time: string;
  publicUrl: string;
  counts: { items: number; containers: number; categories: number };
}

export interface Resolved {
  kind: 'item' | 'container';
  id: string;
  short_code: string;
  name: string;
}

export interface FormField extends ParamDef {
  suggestions: Array<{ value: string; count: number; source?: string }>;
  usage?: number;
}

export interface CategoryForm {
  schema: ParamDef[];
  meta: { label_style?: string | null; pictogram?: string | null; noun?: string | null; code?: string; path?: string; top?: Category; leaf?: Category };
  fields: FormField[];
  extraKeys: Array<{ key: string; label?: string; type?: string; unit?: string | null; count?: number }>;
}

export type ItemDetail = Item & { schema: ParamDef[]; form: { fields: FormField[]; extraKeys: Array<{ key: string; label?: string }> } };

export type ContainerNode = Container & { children: ContainerNode[]; subtree_item_count: number; /** a few of the things inside, for a one-line preview */ contents?: string[] };

export interface ContainerSummary {
  children: Array<{ id: string; short_code: string; name: string; kind: string; content_hint: string | null; item_count: number; /** items in it and in everything inside it; missing from a server that does not send it yet */ subtree_item_count?: number; contents?: string[] }>;
  groups: Array<{ label: string; count: number; qty: number; category_id?: string | null }>;
  item_count: number;
  subtree_item_count: number;
}

export type ContainerDetail = Container & { crumbs: ContainerCrumb[]; summary: ContainerSummary; photo?: Photo | null; /** false for places (building, room…): no label */ has_label?: boolean };

export interface ContainerContents {
  container: Container;
  crumbs: ContainerCrumb[];
  children: Container[];
  items: Item[];
  total: number;
}

export interface SettingsResponse {
  settings: Array<SettingPublic & { group?: string; label?: string }>;
  defs: Record<string, unknown>;
  spend?: unknown;
}

export interface PrintRequest {
  targets: Array<{ kind: 'item' | 'container'; id: string }>;
  printer_id?: string;
  size_id?: string;
  copies?: number;
  confirm_mismatch?: boolean;
}

export interface PrintResponse {
  job_ids: string[];
  printer: Printer | null;
  media_mismatch: boolean;
  sent: boolean;
  error?: string;
}

export interface MediaMismatch {
  error: string;
  code: 'media_mismatch';
  printer: Printer;
  loaded: LabelSize | string | null;
  requested: LabelSize | string | null;
}

export interface ItemInput {
  name?: string | null;
  name_auto?: boolean;
  category_id?: string | null;
  category_code?: string | null;
  description?: string | null;
  manufacturer?: string | null;
  mpn?: string | null;
  package?: string | null;
  quantity?: number;
  quantity_unit?: string;
  pack_quantity?: number | null;
  min_quantity?: number | null;
  container_id?: string | null;
  datasheet_url?: string | null;
  notes?: string | null;
  tags?: string[];
  params?: Record<string, unknown>;
  status?: 'active' | 'depleted' | 'archived';
  source?: string;
  extra?: Record<string, unknown>;
  suppliers?: Array<Record<string, unknown>>;
}

export const endpoints = {
  health: () => api<Health>('/api/health', { timeoutMs: 6000 }),
  search: (q: string, opts: { category?: string; container?: string; limit?: number; signal?: AbortSignal } = {}) => {
    const qs = new URLSearchParams({ q, limit: String(opts.limit ?? 50) });
    if (opts.category) qs.set('category', opts.category);
    if (opts.container) qs.set('container', opts.container);
    return api<SearchResponse>(`/api/search?${qs}`, { signal: opts.signal });
  },
  parse: (q: string) => api<ParsedQuery>(`/api/parse?q=${encodeURIComponent(q)}`),
  resolve: (code: string) => api<Resolved>(`/api/resolve/${encodeURIComponent(code)}`),
  events: (limit = 20) => api<EventRow[]>(`/api/events?limit=${limit}`),
  undoEvent: (id: string) => api<unknown>(`/api/events/${id}/undo`, { method: 'POST' }),

  item: (id: string) => api<ItemDetail>(`/api/items/${id}`),
  items: (qs: Record<string, string>) => api<{ items: Item[]; total: number }>(`/api/items?${new URLSearchParams(qs)}`),
  createItem: (body: ItemInput) => api<Item>('/api/items', { method: 'POST', body }),
  updateItem: (id: string, body: Partial<ItemInput>) => api<Item>(`/api/items/${id}`, { method: 'PATCH', body }),
  deleteItem: (id: string) => api<{ ok: boolean }>(`/api/items/${id}`, { method: 'DELETE' }),
  /** any mix of items and containers into one place (`to: null`: not inside anything), all or nothing */
  moveMany: (body: { to: string | null; items?: string[]; containers?: string[] }) => api<MoveResult>('/api/move', { method: 'POST', body }),
  /** any mix of items and containers deleted in one step, all or nothing; what is inside a deleted container moves up to where it was */
  deleteMany: (body: { items?: string[]; containers?: string[] }) => api<DeleteResult>('/api/delete', { method: 'POST', body }),
  moveItem: (id: string, container_id: string | null) => api<Item>(`/api/items/${id}/move`, { method: 'POST', body: { container_id } }),
  quantity: (id: string, body: { delta?: number; set?: number }) => api<Item>(`/api/items/${id}/quantity`, { method: 'POST', body }),
  duplicateItem: (id: string, body: { clear_primary?: boolean; quantity?: number }) => api<Item>(`/api/items/${id}/duplicate`, { method: 'POST', body }),
  setItemImage: (id: string, body: { image_token?: string; image_base64?: string } | FormData) => api<Item>(`/api/items/${id}/image`, { method: 'POST', body }),
  deleteSupplier: (id: string, sid: string) => api<unknown>(`/api/items/${id}/suppliers/${sid}`, { method: 'DELETE' }),

  containers: () => api<Container[]>('/api/containers'),
  containerTree: () => api<ContainerNode[]>('/api/containers/tree'),
  containerKinds: () => api<Array<{ id: string; name: string; default_label_size_id: string | null; icon: string | null; has_label?: number | boolean }>>('/api/containers/kinds'),
  container: (id: string) => api<ContainerDetail>(`/api/containers/${id}`),
  containerContents: (id: string) => api<ContainerContents>(`/api/containers/${id}/contents`),
  createContainer: (body: Record<string, unknown>) => api<Container>('/api/containers', { method: 'POST', body }),
  updateContainer: (id: string, body: Record<string, unknown>) => api<Container>(`/api/containers/${id}`, { method: 'PATCH', body }),
  deleteContainer: (id: string) => api<unknown>(`/api/containers/${id}`, { method: 'DELETE' }),
  moveContainer: (id: string, parent_id: string | null) => api<Container>(`/api/containers/${id}/move`, { method: 'POST', body: { parent_id } }),

  categories: () => api<Category[]>('/api/categories?counts=1'),
  categoryForm: (id: string | null) => api<CategoryForm>(`/api/categories/${id ?? 'none'}/form`),
  fields: () => api<FieldRegistryEntry[]>('/api/fields'),
  fieldSuggest: (key: string, categoryId?: string | null) =>
    api<Array<{ value: string; count: number }>>(`/api/fields/${encodeURIComponent(key)}/suggest${categoryId ? `?category_id=${categoryId}` : ''}`),

  settings: () => api<SettingsResponse>('/api/settings'),
  printers: () => api<Printer[]>('/api/printers'),
  /** offered (non-hidden) sizes: 4x6, 4x6 landscape, 3x3, Quarter 3x3 unless changed in the web Settings → Label sizes */
  labelSizes: () => api<LabelSize[]>('/api/label-sizes?offered=1'),
  labelSizesAll: () => api<LabelSize[]>('/api/label-sizes'),
  print: (body: PrintRequest) => api<PrintResponse>('/api/print', { method: 'POST', body }),

  lookup: (query: string, hint?: string) => api<LookupResponse>('/api/lookup', { method: 'POST', body: { query, hint }, timeoutMs: 45000 }),
  identify: (form: FormData) => api<IdentifyResponse>('/api/identify', { method: 'POST', body: form, timeoutMs: 60000 }),
  identifyProviders: () => api<{ configured: string[] }>('/api/identify/providers'),

  /* photos: several per item, one per container; AI helpers that work from them */
  itemPhotos: (id: string) => api<Photo[]>(`/api/items/${id}/photos`),
  addItemPhoto: (id: string, form: FormData) => api<Photo[]>(`/api/items/${id}/photos`, { method: 'POST', body: form, timeoutMs: 60000 }),
  setMainPhoto: (itemId: string, photoId: string) => api<Photo[]>(`/api/items/${itemId}/photos/${photoId}/main`, { method: 'POST' }),
  deletePhoto: (photoId: string) => api<{ ok: boolean }>(`/api/photos/${photoId}`, { method: 'DELETE' }),
  suggestName: (id: string, provider?: string | null) => api<NameSuggestion>(`/api/items/${id}/suggest-name`, { method: 'POST', body: provider ? { provider } : {}, timeoutMs: 90000 }),
  setContainerPhoto: (id: string, form: FormData) => api<{ photo: Photo }>(`/api/containers/${id}/photo`, { method: 'POST', body: form, timeoutMs: 60000 }),
  deleteContainerPhoto: (id: string) => api<{ ok: boolean; kept?: boolean }>(`/api/containers/${id}/photo`, { method: 'DELETE' }),
  itemsFromPhoto: (id: string, form: FormData) => api<ItemsFromPhotoResponse>(`/api/containers/${id}/items-from-photo`, { method: 'POST', body: form, timeoutMs: 150000 }),
  /** the photos the container's items were read from, newest first, each with what it produced */
  contentsPhotos: (id: string) => api<{ photos: ContentsPhoto[] }>(`/api/containers/${id}/contents-photos`),
  /** a photo of the container added only to be kept: stored with it, not read */
  keepContainerPhoto: (id: string, form: FormData) => api<{ photo: ContentsPhoto }>(`/api/containers/${id}/contents-photos`, { method: 'POST', body: form, timeoutMs: 60000 }),
  /** every photo kept with a container, newest first */
  keptPhotos: () => api<{ photos: ContentsPhoto[] }>('/api/contents-photos'),
  /** the AI reads a kept photo again; `replace`: afresh, so that the list matches what it sees now */
  readPhotoAgain: (photoId: string, body: { provider?: string | null; replace?: boolean }) => api<ItemsFromPhotoResponse>(`/api/photos/${photoId}/read`, { method: 'POST', body, timeoutMs: 150000 }),
  /** several kept photos deleted in one step; the items they produced stay */
  deleteKeptPhotos: (ids: string[]) => api<{ deleted: string[]; missing: number }>('/api/contents-photos/delete', { method: 'POST', body: { ids } }),
};

/** URLs for images that <Image> loads directly (need the key header when configured). */
export function labelPreviewUrl(kind: 'item' | 'container', id: string, sizeId?: string | null, fmt: 'png' | 'svg' | 'zpl' = 'png'): string {
  const qs = sizeId ? `?size=${encodeURIComponent(sizeId)}` : '';
  if (fmt === 'png') return `${baseUrl()}/api/labels/${kind}/${id}/preview.png${qs}`;
  return `${baseUrl()}/api/labels/${kind}/${id}.${fmt}${qs}`;
}

/** Absolute image URL with a width hint (supplier images via /api/img/:hash). */
export function thumbUrlAbs(path: string, w: number): string {
  const u = /^https?:\/\//i.test(path) ? path : baseUrl() + (path.startsWith('/') ? path : '/' + path);
  return u + (u.includes('?') ? '&' : '?') + `w=${w}`;
}

export function imageHeaders(): Record<string, string> {
  return authHeaders();
}

/**
 * Multipart body for an image file captured on the device. Expo's fetch (the global one since SDK 54)
 * rejects React Native's `{ uri, name, type }` file parts, so the part is an object it does accept:
 * a name, a type and `bytes()` read from the file when the request is built.
 */
export function imageFormData(uri: string, field = 'file', name = 'photo.jpg'): FormData {
  const fd = new FormData();
  const part = { name, type: 'image/jpeg', bytes: () => new File(uri).bytes() };
  fd.append(field, part as unknown as Blob);
  return fd;
}
