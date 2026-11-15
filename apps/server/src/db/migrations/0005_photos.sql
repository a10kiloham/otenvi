-- Photos: any number per item, at most one per container (building / room / box at every level).
-- An item's main photo is the row whose path equals items.image_path (list thumbnails keep using that column).
CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,
  owner_kind TEXT NOT NULL,           -- 'item' | 'container'
  owner_id TEXT NOT NULL,
  path TEXT NOT NULL,                 -- relative to the data dir
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS photos_owner ON photos(owner_kind, owner_id, created_at);
