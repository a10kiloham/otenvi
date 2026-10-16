-- Supplier lookup milestone: remember which original CDN URL a /api/img/<hash> refers to so the
-- image can be fetched lazily on first GET (long after the lookup that produced it).
CREATE TABLE IF NOT EXISTS image_urls (
  hash TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  supplier TEXT,
  created_at TEXT NOT NULL
);
