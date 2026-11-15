import { beforeEach, describe, expect, it } from 'vitest';
import { loadPlace, placeStore, previousValues, rankCategories, recentCategories, rememberValues, setPlace, type KV } from '../store/place';

function memKV(initial: Record<string, string> = {}): KV & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: async (k) => data[k] ?? null, setItem: async (k, v) => void (data[k] = v) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('place persistence', () => {
  beforeEach(() => placeStore.set({ place: null, lastItemId: null, lastValues: {}, categoryUsage: {}, printOnSave: false, loaded: false }));

  it('restores the current place and last values from storage', async () => {
    const kv = memKV();
    await loadPlace(kv);
    setPlace({ id: 'c1', name: 'Crate 5', short_code: '0RRC2', kind: 'crate' });
    rememberValues('c1', { category_id: 'screws', params: { thread: 'M3', length: 10 }, package: null, quantity: 100 });
    await sleep(80);
    expect(Object.keys(kv.data)).toHaveLength(1);
    placeStore.set({ place: null, lastValues: {} });
    await loadPlace(kv);
    expect(placeStore.get().place?.name).toBe('Crate 5');
    expect(previousValues(placeStore.get(), 'c1', 'screws')?.params).toEqual({ thread: 'M3', length: 10 });
  });

  it('pre-selects the most recent category in a container when none is given', async () => {
    await loadPlace(memKV());
    rememberValues('c1', { category_id: 'screws', params: { thread: 'M3' }, package: null, quantity: 1 });
    await sleep(2);
    rememberValues('c1', { category_id: 'nuts', params: { thread: 'M4' }, package: null, quantity: 1 });
    expect(previousValues(placeStore.get(), 'c1')?.category_id).toBe('nuts');
    expect(previousValues(placeStore.get(), 'c2')).toBeNull();
    expect(previousValues(placeStore.get(), null)).toBeNull();
  });

  it('ranks categories by local usage, then item count', () => {
    const cats = [
      { id: 'a', name: 'A', item_count: 5, sort_order: 10 },
      { id: 'b', name: 'B', item_count: 50, sort_order: 20 },
      { id: 'c', name: 'C', item_count: 0, sort_order: 0 },
    ];
    expect(rankCategories(cats, { c: 3 }).map((c) => c.id)).toEqual(['c', 'b', 'a']);
    expect(rankCategories(cats, {}).map((c) => c.id)).toEqual(['b', 'a', 'c']);
  });

  it('lists recently used categories newest first, local taps as tie-break, never unused ones', () => {
    const cats = [
      { id: 'a', name: 'A', last_used: '2026-11-10T10:00:00Z' },
      { id: 'b', name: 'B', last_used: '2026-11-15T09:00:00Z' },
      { id: 'c', name: 'C', last_used: null },
      { id: 'd', name: 'D', last_used: '2026-11-15T09:00:00Z' },
      { id: 'e', name: 'E' },
    ];
    expect(recentCategories(cats, { d: 2 }).map((c) => c.id)).toEqual(['d', 'b', 'a']);
    expect(recentCategories(cats, { e: 1 }, 2).map((c) => c.id)).toEqual(['b', 'd']);
    expect(recentCategories(cats, { e: 1 }).map((c) => c.id)).toContain('e');
  });
});
