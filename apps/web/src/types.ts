/** Web-only response shapes composed from `@inventory/shared` types (see docs/API.md). */
import type {
  Category, Container, ContainerCrumb, ContainerKind, EventRow, Item, LabelSize, ParamDef, PrintJob, Printer, SettingPublic,
} from '@inventory/shared';

export interface ExtraKey { key: string; label?: string; type?: string; unit?: string | null; count?: number; suggestions?: Array<{ value: string; count: number }> }

export interface FormField extends ParamDef {
  suggestions: Array<{ value: string; count: number; source?: 'category' | 'global' | 'schema' }>;
  usage?: number;
}

export interface FormResponse {
  schema: ParamDef[];
  meta: {
    label_style?: string | null;
    pictogram?: string | null;
    noun?: string | null;
    code?: string | null;
    path?: string | null;
    top?: Category | null;
    leaf?: Category | null;
  };
  fields: FormField[];
  /** keys seen on items of this category that are not in the schema (server sends objects; older builds sent plain keys) */
  extraKeys: ExtraKey[];
}

export type ItemDetail = Item & { schema: ParamDef[]; form: FormResponse };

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
  primary_value?: string | null;
  status?: 'active' | 'depleted' | 'archived';
  source?: string;
  extra?: Record<string, unknown>;
  suppliers?: Array<{ supplier: string; supplier_part_number?: string | null; url?: string | null; unit_price?: number | null; currency?: string | null; price_qty?: number | null; stock_hint?: string | null; raw?: unknown }>;
}

export type ContainerNode = Container & { children: ContainerNode[]; subtree_item_count: number };

export interface ContainerSummary {
  children: Array<{ id: string; name: string; kind: string; item_count: number; subtree_item_count?: number; contents?: string[] }>;
  groups: Array<{ category_id: string | null; label: string; count: number; qty: number; packages: string[] }>;
  item_count: number;
  subtree_item_count: number;
}

export type ContainerDetail = Container & { crumbs: ContainerCrumb[]; summary: ContainerSummary; has_label?: boolean };
export interface BackupStatus { enabled: boolean; dir: string; every_hours: number; retention: string; last: string | null; next: string | null; total_size: number; backups: Array<{ name: string; at: string; size: number }>; files?: { at: string; files: number; size: number; added: number; removed: number } | null; files_dir?: string }

export interface ContentsResponse {
  container: Container;
  crumbs: ContainerCrumb[];
  children: Container[];
  items: Item[];
  total: number;
}

export interface ContainerInput {
  name?: string;
  kind?: string;
  parent_id?: string | null;
  description?: string | null;
  content_hint?: string | null;
  zone_code?: string | null;
  label_size_id?: string | null;
  sort_order?: number;
  tags?: string[];
  extra?: Record<string, unknown>;
}

export type CategoryNode = Category & { children: CategoryNode[] };

export interface TaxonomyResponse {
  tree: CategoryNode[];
  flat: Category[];
  fields?: unknown;
}

export interface CategoryInput {
  name?: string;
  code?: string;
  parent_id?: string | null;
  param_schema?: ParamDef[];
  synonyms?: string[];
  icon?: string | null;
  label_style?: string | null;
  pictogram?: string | null;
  noun?: string | null;
  name_template?: string | null;
  sort_order?: number;
  extra?: Record<string, unknown>;
}

export interface Stats {
  items: number;
  containers: number;
  unplaced: number;
  unprinted_items: number;
  unprinted_containers: number;
  low_stock: number;
  depleted: number;
}

export interface Health {
  ok: boolean;
  version: string;
  time: string;
  publicUrl: string;
  counts: { items: number; containers: number; categories: number };
}

export interface SpendBucket { cost_usd: number; calls: number; input_tokens: number; output_tokens: number; providers: Record<string, unknown> }
export interface SpendSummary { today: SpendBucket; week: SpendBucket; month: SpendBucket; all_time: SpendBucket; by_provider: unknown[] }

export interface SettingDef { key: string; secret: boolean; group: string; label: string }
export type SettingRow = SettingPublic & { group?: string; label?: string };
export interface SettingsResponse { settings: SettingRow[]; defs: SettingDef[]; spend: SpendSummary }
export interface ScrapeInfo { curl: { available: boolean; binary: string | null; impersonate: boolean; profile: string | null; profiles: string[] }; userAgent: string; defaultUserAgent: string }

export interface PrintTarget { kind: 'item' | 'container'; id: string }
export interface PrintRequest { targets: PrintTarget[]; printer_id?: string; size_id?: string; copies?: number; confirm_mismatch?: boolean }
export interface PrintResponse { job_ids: string[]; printer: Printer | null; media_mismatch: boolean; sent: number; error?: string }
export interface MediaMismatch { error: string; code: 'media_mismatch'; printer: Printer; loaded: LabelSize | string | null; requested: LabelSize | string | null }

export interface QueueEntry {
  kind: 'item' | 'container';
  id: string;
  short_code: string;
  name: string;
  primary_value?: string | null;
  category_code?: string | null;
  category_path?: string | null;
  category_id?: string | null;
  container_path?: string | null;
  label_size_id?: string | null;
  size_id?: string | null;
  created_at?: string;
  /** containers: box, shelf, … */
  container_kind?: string;
  /** when its label was last printed; null = never */
  label_printed_at?: string | null;
}
export interface QueueResponse {
  items: QueueEntry[];
  containers: QueueEntry[];
  groups?: Array<{ size_id: string; size?: LabelSize; entries: QueueEntry[] }>;
  note?: string;
  /** false = items are not queued (labels go on containers; Settings → Labels → "Offer item labels") */
  item_labels_enabled?: boolean;
}

export interface LabelDesign { id: string; name?: string; label?: string; kind?: 'item' | 'container'; sizes?: string[]; description?: string; fixtures?: string[]; [k: string]: unknown }

export interface ImportResult {
  dry_run: boolean;
  rows: number;
  created: number;
  errors: Array<{ row: number; error: string } | string>;
  preview: Array<Record<string, unknown> & { row: number; category_resolved?: boolean; container_resolved?: string | null }>;
  header: string[];
}

export type { Category, Container, ContainerCrumb, ContainerKind, EventRow, Item, LabelSize, ParamDef, PrintJob, Printer };
