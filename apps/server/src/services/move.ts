/**
 * Moving several things at once: any mix of items and containers into one destination (or out of
 * every container). All of it happens or none of it does. The result says where each thing was, so
 * the caller can put everything back.
 */
import type { DB } from '../db/index.js';
import { one } from '../db/index.js';
import { badRequest } from '../lib/errors.js';
import { containerSubtreeIds, getContainer, moveContainer, type Recoded } from './containers.js';
import { moveItem } from './items.js';

export interface MoveManyInput {
  /** destination container; null: not inside anything */
  to: string | null;
  items?: string[];
  containers?: string[];
}

export interface MoveManyResult {
  to: string | null;
  /** what moved, with the container each thing was in before */
  items: Array<{ id: string; from: string | null }>;
  containers: Array<{ id: string; from: string | null }>;
  /** already in the destination, or no longer there to move */
  unchanged: number;
  /** containers whose code changed because the place they are in now has another zone (the moved ones and any inside them) */
  recoded: Recoded[];
}

export function moveMany(db: DB, input: MoveManyInput, reindexItems: (ids: Array<string | null>) => void): MoveManyResult {
  const to = input.to || null;
  if (to && !getContainer(db, to)) throw badRequest('Destination not found');
  const res: MoveManyResult = { to, items: [], containers: [], unchanged: 0, recoded: [] };
  const tx = db.transaction(() => {
    for (const id of new Set(input.containers ?? [])) {
      const c = getContainer(db, id);
      if (!c || (c.parent_id ?? null) === to) { res.unchanged++; continue; }
      if (to && (to === id || containerSubtreeIds(db, id).includes(to))) throw badRequest(`${c.name} cannot be moved into itself`);
      const before = new Map(containerSubtreeIds(db, id).map((x) => [x, getContainer(db, x)?.short_code ?? '']));
      moveContainer(db, id, to, reindexItems);
      res.containers.push({ id, from: c.parent_id ?? null });
      for (const [x, was] of before) { const now = getContainer(db, x)?.short_code ?? was; if (now !== was) res.recoded.push({ id: x, from: was, to: now }); }
    }
    for (const id of new Set(input.items ?? [])) {
      const it = one<{ container_id: string | null }>(db, 'SELECT container_id FROM items WHERE id = ?', id);
      if (!it || (it.container_id ?? null) === to) { res.unchanged++; continue; }
      moveItem(db, id, to);
      res.items.push({ id, from: it.container_id ?? null });
    }
  });
  tx();
  return res;
}
