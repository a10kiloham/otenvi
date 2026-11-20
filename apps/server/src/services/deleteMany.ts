/**
 * Deleting several things at once: any mix of items and containers, ticked in a list on the phone.
 * All of it happens or none of it does.
 *
 * Each thing is deleted exactly as it would be on its own: an item is removed for good; a container
 * is removed and whatever is inside it moves up to the place it was in. Nothing inside a deleted
 * container is deleted with it, unless it was ticked too.
 */
import type { DB } from '../db/index.js';
import { deleteContainer, getContainer } from './containers.js';
import { deleteItem, getItem } from './items.js';

export interface DeleteManyInput {
  items?: string[];
  containers?: string[];
}

export interface DeleteManyResult {
  /** what was deleted, with the container each thing was in */
  items: Array<{ id: string; from: string | null }>;
  containers: Array<{ id: string; from: string | null }>;
  /** already gone when the request arrived */
  missing: number;
}

export function deleteMany(db: DB, input: DeleteManyInput, reindexItems: (ids: Array<string | null>) => void): DeleteManyResult {
  const res: DeleteManyResult = { items: [], containers: [], missing: 0 };
  const tx = db.transaction(() => {
    // items first: one that sits in a container being deleted goes, it does not move up with the rest
    for (const id of new Set(input.items ?? [])) {
      const it = getItem(db, id);
      if (!it) { res.missing++; continue; }
      deleteItem(db, id);
      res.items.push({ id, from: it.container_id ?? null });
    }
    for (const id of new Set(input.containers ?? [])) {
      const c = getContainer(db, id);
      if (!c) { res.missing++; continue; }
      deleteContainer(db, id, {}, reindexItems);
      res.containers.push({ id, from: c.parent_id ?? null });
    }
  });
  tx();
  return res;
}
