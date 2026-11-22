-- A photo that a container's items were read from is kept with the container (owner_kind 'contents',
-- any number per container), so the list can be checked against it later. `added` is how many items
-- were created from it, which stays true after some of them have been deleted.
ALTER TABLE photos ADD COLUMN added INTEGER NOT NULL DEFAULT 0;
