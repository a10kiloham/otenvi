-- Labels milestone 3b: container-only labels on three offered sizes.
-- `orientation` lets a size share media with another (4x6 landscape = the 4x6 roll, content rotated);
-- `hidden` keeps the old item/strip sizes (and any data referencing them) without offering them in pickers.
-- Row data (new ls_4x6l size, hidden flags, new building/room/container kinds, kind defaults) is applied
-- idempotently by services/labelSizes.ts applyLabelsV3Data() after the built-in sizes are seeded, because
-- container_kinds.default_label_size_id references label_sizes and a fresh DB has no sizes yet here.
ALTER TABLE label_sizes ADD COLUMN orientation TEXT NOT NULL DEFAULT 'portrait';
ALTER TABLE label_sizes ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
