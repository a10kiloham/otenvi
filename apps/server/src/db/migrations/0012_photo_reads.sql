-- What the latest reading of a contents photo said, as JSON:
--   { n, at, provider, model, found, added, removed, error }
-- `n` counts the readings. NULL on photos kept before readings were recorded: those were read once,
-- when they were taken. A photo is now stored before it is read, so one whose reading failed is kept
-- too (`error` is set) and can be read again.
ALTER TABLE photos ADD COLUMN last_read TEXT;
