/**
 * Shared domain types. Everything deliberately permissive: `params` and `extra` are open
 * objects, schemas are advisory, enums are strings with suggested values.
 */

export type ParamType = 'number' | 'text' | 'enum' | 'boolean' | 'url' | 'date';

export interface ParamDef {
  key: string;
  label: string;
  type: ParamType;
  /** canonical unit symbol for numbers, e.g. Ω, F, m, %, '' */
  unit?: string;
  /** base-10 exponent hint for input default, e.g. lengths typed in mm → -3 */
  inputScale?: number;
  /** suggested values for enum/text chips; users may always type something else */
  enumValues?: string[];
  required?: boolean;
  /** 1 = primary value on labels, 2/3 = secondary lines, null = not on label */
  showOnLabel?: 1 | 2 | 3 | null;
  /** include in the auto-composed name (ordered by position in schema) */
  inName?: boolean;
  /** short help text for forms */
  help?: string;
  /** how nearest-match search treats this key */
  match?: 'exact' | 'nearest' | 'gte' | 'lte' | 'text';
  /** relative tolerance for `nearest` (e.g. 0.2 = ±20%) */
  tolerance?: number;
}

export type LabelStyle = 'solid' | 'double-rule' | 'outline' | 'black-corner';

/**
 * A kind of thing inside a broader category ("Diodes & LEDs" holds LEDs, "Screws & bolts" holds
 * socket head cap screws). An item is that kind when it has the marking param, optionally with a
 * given value; it then takes the variant's noun (composed names) and pictogram (labels).
 */
export interface CategoryVariant {
  param: string;
  /** required value, compared case-insensitively; omitted = any value */
  equals?: string;
  noun?: string;
  pictogram?: string;
  mpnInName?: boolean;
  /** words that mean this variant; with `equals`, typing one sets the param ("socket cap" → head: socket cap) */
  synonyms?: string[];
  /** what a group of these is called in a container's contents ("LEDs", "Socket head cap") */
  label?: string;
  /** this kind's own fields, in its own order: they name and label such an item, ahead of the category's other fields */
  schema?: ParamDef[];
}

export interface CategorySeed {
  code: string;
  name: string;
  /** synonyms used by the query parser and classifier */
  synonyms?: string[];
  paramSchema?: ParamDef[];
  labelStyle?: LabelStyle;
  /** pictogram family hint for the label engine, e.g. 'screw', 'nut', 'resistor' */
  pictogram?: string;
  /** name template; defaults to "<Category singular> <params in schema order>" */
  nameTemplate?: string;
  /** singular noun used in composed names ("Resistor") */
  noun?: string;
  /** put the MPN into the composed name (semiconductors, ICs, modules) */
  mpnInName?: boolean;
  /** kinds of thing inside this category that keep their own noun / pictogram; first match wins */
  variants?: CategoryVariant[];
  children?: CategorySeed[];
}

export interface Category {
  id: string;
  parent_id: string | null;
  name: string;
  code: string;
  path: string;
  depth: number;
  param_schema: ParamDef[];
  synonyms: string[];
  icon: string | null;
  label_style: LabelStyle | null;
  pictogram: string | null;
  noun: string | null;
  name_template: string | null;
  sort_order: number;
  item_count?: number;
  /** ISO time the newest live item in this category was created (with `?counts=1` / taxonomy); null when unused */
  last_used?: string | null;
  extra: Record<string, unknown>;
}

export interface ContainerKind {
  id: string;
  name: string;
  default_label_size_id: string | null;
  icon: string | null;
  sort_order: number;
  /** 0 for places (building, room…): no label is made or queued for them */
  has_label?: number | boolean;
}

export interface LabelSize {
  id: string;
  name: string;
  width_in: number;
  height_in: number;
  width_dots: number;
  height_dots: number;
  variant: 'item' | 'container-small' | 'container-large' | 'container-quarter' | 'shelf' | 'compartment' | 'auto';
  default_printer_id: string | null;
  is_builtin: number;
  sort_order: number;
}

export interface Container {
  id: string;
  short_code: string;
  name: string;
  kind: string;
  parent_id: string | null;
  sort_order: number;
  description: string | null;
  content_hint: string | null;
  label_size_id: string | null;
  zone_code: string | null;
  path: string;
  path_ids: string[];
  depth: number;
  tags: string[];
  extra: Record<string, unknown>;
  label_printed_at: string | null;
  created_at: string;
  updated_at: string;
  item_count?: number;
  child_count?: number;
}

export interface ContainerCrumb {
  id: string;
  short_code: string;
  name: string;
  kind: string;
}

export type ItemStatus = 'active' | 'depleted' | 'archived';
export type ItemSource = 'scan' | 'photo' | 'manual' | 'import' | 'lookup';

export interface Item {
  id: string;
  short_code: string;
  name: string;
  name_auto: number;
  category_id: string | null;
  category_path?: string | null;
  category_code?: string | null;
  description: string | null;
  manufacturer: string | null;
  mpn: string | null;
  package: string | null;
  quantity: number;
  quantity_unit: string;
  pack_quantity: number | null;
  min_quantity: number | null;
  container_id: string | null;
  container_path?: string | null;
  container_crumbs?: ContainerCrumb[];
  image_path: string | null;
  image_url?: string | null;
  datasheet_url: string | null;
  notes: string | null;
  tags: string[];
  params: Record<string, unknown>;
  primary_value: string | null;
  status: ItemStatus;
  label_printed_at: string | null;
  source: ItemSource;
  extra: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  suppliers?: ItemSupplier[];
}

export interface ItemSupplier {
  id: string;
  item_id: string;
  supplier: string;
  supplier_part_number: string | null;
  url: string | null;
  unit_price: number | null;
  currency: string | null;
  price_qty: number | null;
  stock_hint: string | null;
  last_seen_at: string | null;
  raw: Record<string, unknown> | null;
}

export interface Printer {
  id: string;
  name: string;
  host: string;
  port: number;
  dpi: number;
  loaded_label_size_id: string | null;
  darkness: number;
  print_speed_ips: number;
  is_default: number;
  ascii_safe: number;
  last_ok_at: string | null;
  last_error: string | null;
  extra: Record<string, unknown>;
}

export interface PrintJob {
  id: string;
  printer_id: string | null;
  target_kind: 'item' | 'container' | 'test' | 'batch';
  target_id: string | null;
  label_size_id: string | null;
  copies: number;
  zpl: string;
  status: 'queued' | 'sent' | 'failed';
  error: string | null;
  created_at: string;
  sent_at: string | null;
  /** in a list of jobs: what the label was for, by name and by the code printed on it (absent when it has been deleted since) */
  target_name?: string | null;
  target_code?: string | null;
}

export interface EventRow {
  id: string;
  at: string;
  kind: string;
  target_kind: string;
  target_id: string | null;
  data: Record<string, unknown>;
  undone: number;
}

export interface FieldRegistryEntry {
  key: string;
  label: string;
  type: ParamType;
  unit: string | null;
  enum_values: Array<{ value: string; count: number }>;
  use_count: number;
  categories: string[];
  first_seen: string;
  last_seen: string;
}

export interface ChoiceUsage {
  category_id: string | null;
  key: string;
  value: string;
  count: number;
  last_used: string;
}

export interface SettingPublic {
  key: string;
  value: string | null;
  is_secret: boolean;
  configured: boolean;
  last4: string | null;
  needs_reentry: boolean;
  updated_at: string | null;
}

/* ---------- search ---------- */
export type MatchKind = 'exact' | 'close' | 'text';

export interface SearchResult {
  id: string;
  short_code: string;
  name: string;
  primary_value: string | null;
  category_id: string | null;
  category_path: string | null;
  category_code: string | null;
  package: string | null;
  quantity: number;
  quantity_unit: string;
  manufacturer: string | null;
  mpn: string | null;
  params: Record<string, unknown>;
  container: { id: string; short_code: string; name: string; path: ContainerCrumb[] } | null;
  image_url: string | null;
  match: MatchKind;
  why: string;
  score: number;
}

export interface SearchFacet {
  key: string;
  values: Array<{ value: string; count: number }>;
}

export interface SearchResponse {
  query: string;
  parsed: ParsedQuery;
  results: SearchResult[];
  containers: Array<{ id: string; short_code: string; name: string; kind: string; path: string; item_count: number }>;
  facets: SearchFacet[];
  took_ms: number;
  total: number;
}

export interface ParsedQuery {
  original: string;
  params: Record<string, { value: number; unit: string; raw: string }>;
  textParams: Record<string, string>;
  packages: string[];
  categoryCodes: string[];
  /** the words that triggered category detection (kept so text search can still use them) */
  categoryWords: string[];
  quantity: number | null;
  text: string[];
  codeHints: string[];
}

/* ---------- supplier lookup ---------- */
export type SupplierId = 'rs' | 'digikey' | 'mouser' | 'octopart' | 'lcsc' | 'other';

export interface NormalizedPart {
  supplier: SupplierId;
  supplierPartNumber: string;
  mpn: string | null;
  manufacturer: string | null;
  description: string;
  categoryHints: string[];
  parameters: Record<string, string>;
  packaging: string | null;
  qtyPerPack: number | null;
  unitPrice: number | null;
  currency: string | null;
  priceBreaks?: Array<{ qty: number; price: number }>;
  stock: number | null;
  imageUrl: string | null;
  datasheetUrl: string | null;
  productUrl: string | null;
  score: number;
  raw?: unknown;
}

export interface LookupCard {
  key: string;
  mpn: string | null;
  manufacturer: string | null;
  description: string;
  imageUrl: string | null;
  datasheetUrl: string | null;
  parts: NormalizedPart[];
  bestScore: number;
  classified?: ClassifyResult;
}

export interface ClassifyResult {
  categoryCode: string | null;
  categoryId?: string | null;
  categoryPath?: string | null;
  params: Record<string, unknown>;
  package: string | null;
  confidence: number;
  via: 'rules' | 'llm' | 'none';
}

export interface LookupResponse {
  query: string;
  detected: { kind: string; supplier?: SupplierId; value: string };
  cards: LookupCard[];
  errors: Array<{ supplier: SupplierId; error: string }>;
  googleUrl: string;
  /** link to the detected supplier's own search page (RS etc.), when the query was a supplier part number */
  supplierUrl?: string | null;
  took_ms: number;
}

export interface SupplierStatus {
  id: SupplierId;
  enabled: boolean;
  mode: 'api' | 'scrape' | 'disabled';
  last_success_at: string | null;
  last_error: string | null;
  last_error_at: string | null;
  cooldown_until: string | null;
}

/* ---------- AI identify ---------- */
export interface IdentifyCandidate {
  name: string;
  category_path_guess: string;
  params_guess: Record<string, unknown>;
  manufacturer_guess: string | null;
  mpn_guess: string | null;
  confidence: number;
  search_terms: string[];
  notes: string;
}

/** A stored photo of an item (any number) or a container (one). `url` takes `?w=` for a thumbnail. */
export interface Photo {
  id: string;
  /** `contents`: a photo the container's items were read from, kept with the container (`owner_id`) */
  owner_kind: 'item' | 'container' | 'contents';
  owner_id: string;
  url: string;
  /** items: the photo shown in lists; containers: always true; contents photos: always false */
  is_main: boolean;
  created_at: string;
}
/** What one reading of a contents photo by the AI said. */
export interface PhotoRead {
  /** how many times the photo has been read, this reading included */
  n: number;
  at: string;
  provider?: AiProviderId | null;
  model?: string | null;
  /** how many things the model listed */
  found?: number;
  /** how many items that reading created, and (reading afresh) how many it took away */
  added?: number;
  removed?: number;
  /** why the reading failed; the photo is kept all the same and can be read again */
  error?: string | null;
  /** with `n: 0`: the photo was added to be kept, and no reading was asked for */
  kept_only?: boolean;
}
/**
 * A photo kept with a container, with the items that were added from it (`GET /api/contents-photos`):
 * one used for "Items from photo", one added only to be kept, or the container's main photo (`is_main`).
 */
export interface ContentsPhoto extends Photo {
  /** what was added from this photo and still exists, wherever it is now */
  items: Array<{ id: string; name: string; quantity: number; container_id: string | null; container_name: string | null }>;
  /** how many things were added from it in all, including ones deleted since */
  added: number;
  /** the container it is kept with (`owner_id`): its name, the code on its label, and its kind */
  container_name: string | null;
  container_code: string | null;
  container_kind: string | null;
  /** size of the stored file */
  bytes: number;
  /** the latest reading; null on a photo kept before readings were recorded (it was read once, when taken) */
  last_read: PhotoRead | null;
}
export interface AiUsage { input_tokens: number; output_tokens: number; cost_usd: number }
/** `POST /api/items/:id/suggest-name`: a name proposed from all of the item's stored photos. */
export interface NameSuggestion {
  suggested_name: string | null;
  current_name: string;
  reason: string;
  confidence: number;
  category_path_guess: string | null;
  photos_used: number;
  provider: AiProviderId;
  model: string;
  usage: AiUsage;
}
/** One thing the model saw in a container photo, and the item created for it (null when skipped). */
export interface DetectedItem {
  name: string;
  category_path: string | null;
  quantity: number;
  confidence: number;
  notes: string;
  item: Item | null;
  skipped?: string;
}
/** `POST /api/containers/:id/items-from-photo` and `POST /api/photos/:id/read` (the same photo read again) */
export interface ItemsFromPhotoResponse {
  detected: DetectedItem[];
  created: number;
  /** reading afresh: how many items from the earlier reading were deleted because the photo no longer shows them */
  removed?: number;
  /** the photo as kept with the container (null on a dry run) */
  photo?: Photo | null;
  provider: AiProviderId;
  model: string;
  usage: AiUsage;
}

/** AI providers the server can call. OpenRouter fronts many vendors behind one key. */
export type AiProviderId = 'anthropic' | 'google' | 'openrouter';
export const AI_PROVIDERS: AiProviderId[] = ['anthropic', 'google', 'openrouter'];
export const AI_PROVIDER_LABEL: Record<AiProviderId, string> = { anthropic: 'Anthropic', google: 'Google', openrouter: 'OpenRouter' };

/** One entry of a provider's model catalogue (Settings → AI autocomplete). Prices are USD per million tokens. */
export interface AiModelInfo {
  id: string;
  name: string;
  context_length: number | null;
  input_per_m: number | null;
  output_per_m: number | null;
  /** USD per thousand input images, when the provider prices images separately */
  image_per_k: number | null;
  vision: boolean;
  /** unix seconds the model was listed, when known */
  created: number | null;
}
export interface AiModelsResponse {
  provider: AiProviderId;
  models: AiModelInfo[];
  /** `provider`: live list from the provider's API; `pricing-table`: the ids we know prices for */
  source: 'provider' | 'pricing-table';
  fetched_at: string;
  error?: string;
}

export interface IdentifyResponse {
  provider: AiProviderId;
  model: string;
  candidates: IdentifyCandidate[];
  image_token: string;
  usage: { input_tokens: number; output_tokens: number; cost_usd: number };
}

/* ---------- labels ---------- */
export interface LabelFields {
  kind: 'item' | 'container';
  short_code: string;
  qr_url: string;
  name: string;
  primary_value: string;
  line2: string;
  line3: string;
  category_code: string;
  category_name: string;
  package: string;
  qty: string;
  mpn: string;
  manufacturer: string;
  parent_path: string;
  zone_code: string;
  contents: Array<{ text: string; qty: string; isChild?: boolean }>;
  printed_date: string;
  label_style: LabelStyle;
  pictogram: string | null;
  params: Record<string, unknown>;
  container_kind: string;
}

/* ---------- labels engine (packages/zpl) ---------- */
export interface LabelFields {
  /** settings: `label_header_text` (large container labels) */
  header_text?: string;
  /** settings: `label_owner_initials` */
  owner_initials?: string;
  /** zone codes up the container chain (ancestors with a zone code, then self) for the 4x6 cells */
  zone_cells?: Array<{ label: string; code: string }>;
  /** resolved label size name (e.g. "1x1"), informational */
  size_name?: string;
}

/* ---------- labels: sizes (orientation / hidden), container label lines ---------- */
export interface LabelSize {
  /** 'landscape' = same media, content laid out h×w and rotated 90° (migration 0003_labels) */
  orientation?: 'portrait' | 'landscape';
  /** 1 = kept in the DB but not offered in pickers */
  hidden?: number;
}
