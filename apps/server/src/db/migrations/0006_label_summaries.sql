-- AI-written contents text for container labels, in two lengths so the label size can change without
-- another model call. `hash` is the contents fingerprint the text was written for; a row is used only
-- while it matches the container's current contents.
CREATE TABLE IF NOT EXISTS label_summaries (
  container_id TEXT PRIMARY KEY,
  hash TEXT NOT NULL,
  long_text TEXT NOT NULL,      -- portrait 4x6
  short_text TEXT NOT NULL,     -- 3x3 and landscape 4x6
  provider TEXT,
  model TEXT,
  generated_at TEXT NOT NULL
);
