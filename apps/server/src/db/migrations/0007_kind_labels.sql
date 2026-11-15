-- Places (building, room, workspace, vehicle) are where containers stand; they do not get a label.
ALTER TABLE container_kinds ADD COLUMN has_label INTEGER NOT NULL DEFAULT 1;
UPDATE container_kinds SET has_label = 0 WHERE id IN ('building', 'room', 'workspace', 'vehicle');
