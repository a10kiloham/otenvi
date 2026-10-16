-- Workshop Inventory initial schema. All JSON columns are TEXT holding JSON.
-- Design note: `params` / `extra` / `tags` are open JSON; nothing here enforces a taxonomy.

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  is_secret INTEGER NOT NULL DEFAULT 0,
  key_fingerprint TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS short_codes (
  code TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  issued_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS label_sizes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  width_in REAL NOT NULL,
  height_in REAL NOT NULL,
  width_dots INTEGER NOT NULL,
  height_dots INTEGER NOT NULL,
  variant TEXT NOT NULL DEFAULT 'auto',
  default_printer_id TEXT,
  is_builtin INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS container_kinds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  default_label_size_id TEXT REFERENCES label_sizes(id) ON DELETE SET NULL,
  icon TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES categories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  path TEXT NOT NULL,
  depth INTEGER NOT NULL DEFAULT 0,
  param_schema TEXT NOT NULL DEFAULT '[]',
  synonyms TEXT NOT NULL DEFAULT '[]',
  icon TEXT,
  label_style TEXT,
  pictogram TEXT,
  noun TEXT,
  name_template TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  extra TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS categories_code ON categories(code);
CREATE INDEX IF NOT EXISTS categories_parent ON categories(parent_id);

CREATE TABLE IF NOT EXISTS containers (
  id TEXT PRIMARY KEY,
  short_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'box',
  parent_id TEXT REFERENCES containers(id) ON DELETE RESTRICT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  description TEXT,
  content_hint TEXT,
  label_size_id TEXT REFERENCES label_sizes(id) ON DELETE SET NULL,
  zone_code TEXT,
  path TEXT NOT NULL DEFAULT '',
  path_ids TEXT NOT NULL DEFAULT '[]',
  depth INTEGER NOT NULL DEFAULT 0,
  tags TEXT NOT NULL DEFAULT '[]',
  extra TEXT NOT NULL DEFAULT '{}',
  label_printed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS containers_parent ON containers(parent_id);

CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  short_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  name_auto INTEGER NOT NULL DEFAULT 1,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  description TEXT,
  manufacturer TEXT,
  mpn TEXT,
  package TEXT,
  quantity REAL NOT NULL DEFAULT 0,
  quantity_unit TEXT NOT NULL DEFAULT 'pcs',
  pack_quantity REAL,
  min_quantity REAL,
  container_id TEXT REFERENCES containers(id) ON DELETE SET NULL,
  image_path TEXT,
  datasheet_url TEXT,
  notes TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  params TEXT NOT NULL DEFAULT '{}',
  primary_value TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  label_printed_at TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  extra TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS items_container ON items(container_id);
CREATE INDEX IF NOT EXISTS items_category ON items(category_id);
CREATE INDEX IF NOT EXISTS items_mpn ON items(mpn);
CREATE INDEX IF NOT EXISTS items_status ON items(status);
CREATE INDEX IF NOT EXISTS items_updated ON items(updated_at);

CREATE TABLE IF NOT EXISTS item_params (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  text_value TEXT,
  numeric_value REAL,
  unit TEXT,
  PRIMARY KEY (item_id, key)
);
CREATE INDEX IF NOT EXISTS item_params_key_num ON item_params(key, numeric_value);
CREATE INDEX IF NOT EXISTS item_params_key_text ON item_params(key, text_value);

CREATE TABLE IF NOT EXISTS item_suppliers (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  supplier TEXT NOT NULL,
  supplier_part_number TEXT,
  url TEXT,
  unit_price REAL,
  currency TEXT,
  price_qty REAL,
  stock_hint TEXT,
  last_seen_at TEXT,
  raw TEXT,
  UNIQUE (item_id, supplier, supplier_part_number)
);
CREATE INDEX IF NOT EXISTS item_suppliers_pn ON item_suppliers(supplier_part_number);

CREATE TABLE IF NOT EXISTS supplier_cache (
  key TEXT PRIMARY KEY,
  supplier TEXT NOT NULL,
  payload TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS supplier_cache_exp ON supplier_cache(expires_at);

CREATE TABLE IF NOT EXISTS supplier_status (
  id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_success_at TEXT,
  last_error TEXT,
  last_error_at TEXT,
  cooldown_until TEXT,
  extra TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS printers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  host TEXT NOT NULL,
  port INTEGER NOT NULL DEFAULT 9100,
  dpi INTEGER NOT NULL DEFAULT 300,
  loaded_label_size_id TEXT REFERENCES label_sizes(id) ON DELETE SET NULL,
  darkness INTEGER NOT NULL DEFAULT 20,
  print_speed_ips INTEGER NOT NULL DEFAULT 3,
  is_default INTEGER NOT NULL DEFAULT 0,
  ascii_safe INTEGER NOT NULL DEFAULT 0,
  last_ok_at TEXT,
  last_error TEXT,
  extra TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS print_jobs (
  id TEXT PRIMARY KEY,
  printer_id TEXT REFERENCES printers(id) ON DELETE SET NULL,
  target_kind TEXT NOT NULL,
  target_id TEXT,
  label_size_id TEXT,
  copies INTEGER NOT NULL DEFAULT 1,
  zpl TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  error TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE INDEX IF NOT EXISTS print_jobs_created ON print_jobs(created_at);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target_id TEXT,
  data TEXT NOT NULL DEFAULT '{}',
  undone INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS events_at ON events(at);

-- Learns every param key ever used, across categories.
CREATE TABLE IF NOT EXISTS field_registry (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'text',
  unit TEXT,
  enum_values TEXT NOT NULL DEFAULT '[]',
  use_count INTEGER NOT NULL DEFAULT 0,
  categories TEXT NOT NULL DEFAULT '[]',
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL
);

-- Frequency of chosen values per category/key so forms rank chips by what the user picks.
CREATE TABLE IF NOT EXISTS choice_usage (
  category_id TEXT NOT NULL DEFAULT '',
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  last_used TEXT NOT NULL,
  PRIMARY KEY (category_id, key, value)
);

CREATE TABLE IF NOT EXISTS ai_spend (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  purpose TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ai_spend_at ON ai_spend(at);

CREATE TABLE IF NOT EXISTS image_cache (
  hash TEXT PRIMARY KEY,
  source_url TEXT NOT NULL,
  path TEXT NOT NULL,
  content_type TEXT,
  fetched_at TEXT NOT NULL,
  bytes INTEGER NOT NULL DEFAULT 0
);

CREATE VIRTUAL TABLE IF NOT EXISTS items_fts USING fts5(
  item_id UNINDEXED,
  name, description, mpn, manufacturer, package, category_path, params_text, supplier_pns, tags, notes, container_path, short_code,
  tokenize = 'trigram'
);

CREATE VIRTUAL TABLE IF NOT EXISTS containers_fts USING fts5(
  container_id UNINDEXED,
  name, kind, description, content_hint, path, short_code, zone_code,
  tokenize = 'trigram'
);
