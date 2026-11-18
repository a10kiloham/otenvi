import { useMemo, useState } from 'react';

/**
 * Select mode for a list: off until `start`, then rows carry tick boxes and a tap ticks instead of
 * opening. Ids of things that have since left the list are simply ignored by whoever reads `has`.
 */
export function useSelection() {
  const [ids, setIds] = useState<ReadonlySet<string> | null>(null); // null: not selecting
  const actions = useMemo(
    () => ({
      /** enter select mode, optionally with one row already ticked (a long press) */
      start: (id?: string) => setIds(new Set(id ? [id] : [])),
      stop: () => setIds(null),
      toggle: (id: string) =>
        setIds((s) => {
          const n = new Set(s ?? []);
          n.has(id) ? n.delete(id) : n.add(id);
          return n;
        }),
      /** tick or untick a whole list (one section's "Select all") */
      setAll: (list: string[], on: boolean) =>
        setIds((s) => {
          const n = new Set(s ?? []);
          for (const id of list) on ? n.add(id) : n.delete(id);
          return n;
        }),
    }),
    [],
  );
  // `ids` changes whenever a tick does: a recycling list passes it as `extraData` so its rows redraw
  return { active: ids !== null, ids, has: (id: string) => !!ids?.has(id), ...actions };
}
