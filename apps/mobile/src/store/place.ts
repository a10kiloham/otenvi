/**
 * "Current place" (the container new items go into) + last-used values per container, persisted
 * so that adding twenty screw variants to one crate is two taps each. Storage is injectable
 * for tests.
 */
import type { ContainerCrumb } from '@inventory/shared';
import { withRecent } from '@/lib/move';
import { createStore, useStore } from '@/lib/store';

export interface PlaceRef {
  id: string;
  name: string;
  short_code: string;
  kind: string;
  crumbs?: ContainerCrumb[];
}

export interface LastValues {
  category_id: string | null;
  params: Record<string, unknown>;
  package: string | null;
  quantity: number;
  at: number;
}

export interface PlaceState {
  place: PlaceRef | null;
  /** last item created, for "Repeat last" */
  lastItemId: string | null;
  /** container id → category id → values */
  lastValues: Record<string, Record<string, LastValues>>;
  /** category id → how often it was chosen in the guided flow */
  categoryUsage: Record<string, number>;
  printOnSave: boolean;
  /** containers things were moved into lately, most recent first (offered first when moving) */
  recentDestinations?: string[];
  /** the item added last on this phone: offered on Add manually to start the next one from */
  lastAdded?: { name: string; categoryId: string | null } | null;
  /** container page that was open last (null: the Places list); the app reopens there */
  lastViewedContainerId?: string | null;
  loaded: boolean;
}

export interface KV {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

const KEY = 'inventory.place.v1';

export const placeStore = createStore<PlaceState>({ place: null, lastItemId: null, lastValues: {}, categoryUsage: {}, printOnSave: false, loaded: false });

let storage: KV | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

export function usePlace<R = PlaceState>(selector?: (s: PlaceState) => R): R {
  return useStore(placeStore, selector);
}

export async function loadPlace(kv: KV): Promise<void> {
  storage = kv;
  try {
    const raw = await kv.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PlaceState>;
      placeStore.set({ ...parsed, loaded: true });
      return;
    }
  } catch {
    /* ignore */
  }
  placeStore.set({ loaded: true });
}

function persist() {
  if (!storage) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const { loaded: _l, ...rest } = placeStore.get();
    storage?.setItem(KEY, JSON.stringify(rest)).catch(() => {});
  }, 50);
}

export function setPlace(place: PlaceRef | null) {
  placeStore.set({ place });
  persist();
}

export function setLastViewedContainer(id: string | null) {
  if (placeStore.get().lastViewedContainerId === id) return;
  placeStore.set({ lastViewedContainerId: id });
  persist();
}

export function rememberDestination(id: string) {
  placeStore.set((s) => ({ ...s, recentDestinations: withRecent(s.recentDestinations, id) }));
  persist();
}

export function rememberLastAdded(name: string, categoryId: string | null) {
  const n = name.trim();
  if (!n) return;
  placeStore.set({ lastAdded: { name: n, categoryId } });
  persist();
}

export function setLastItem(id: string | null) {
  placeStore.set({ lastItemId: id });
  persist();
}

export function setPrintOnSave(v: boolean) {
  placeStore.set({ printOnSave: v });
  persist();
}

const NO_CONTAINER = '__none__';
const MAX_CATEGORIES_PER_CONTAINER = 12;

export function rememberValues(containerId: string | null, v: Omit<LastValues, 'at'>) {
  const cid = containerId ?? NO_CONTAINER;
  const catKey = v.category_id ?? '__none__';
  placeStore.set((s) => {
    const forContainer = { ...(s.lastValues[cid] ?? {}) };
    forContainer[catKey] = { ...v, at: Date.now() };
    // keep the map small: drop the oldest category entries
    const entries = Object.entries(forContainer).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_CATEGORIES_PER_CONTAINER);
    return { ...s, lastValues: { ...s.lastValues, [cid]: Object.fromEntries(entries) } };
  });
  persist();
}

/**
 * Values to pre-select for a new item in `containerId`. With a category: that category's last
 * values in this container; without: the most recent category used in the container.
 */
export function previousValues(state: PlaceState, containerId: string | null, categoryId?: string | null): LastValues | null {
  const forContainer = state.lastValues[containerId ?? NO_CONTAINER];
  if (!forContainer) return null;
  if (categoryId !== undefined) return forContainer[categoryId ?? '__none__'] ?? null;
  const all = Object.values(forContainer).sort((a, b) => b.at - a.at);
  return all[0] ?? null;
}

export function bumpCategoryUsage(categoryId: string) {
  placeStore.set((s) => ({ ...s, categoryUsage: { ...s.categoryUsage, [categoryId]: (s.categoryUsage[categoryId] ?? 0) + 1 } }));
  persist();
}

/** Order categories by local usage, then by server item_count, then by sort_order. */
export function rankCategories<T extends { id: string; item_count?: number; sort_order?: number; name: string }>(cats: T[], usage: Record<string, number>): T[] {
  return [...cats].sort((a, b) => {
    const ua = usage[a.id] ?? 0;
    const ub = usage[b.id] ?? 0;
    if (ua !== ub) return ub - ua;
    const ca = a.item_count ?? 0;
    const cb = b.item_count ?? 0;
    if (ca !== cb) return cb - ca;
    if ((a.sort_order ?? 0) !== (b.sort_order ?? 0)) return (a.sort_order ?? 0) - (b.sort_order ?? 0);
    return a.name.localeCompare(b.name);
  });
}

/**
 * The categories used most recently (the server's `last_used` per category; local taps break ties and
 * keep never-synced picks visible), newest first, at most `limit`. Dynamic by design: what you add today is what
 * the quick row shows tomorrow.
 */
export function recentCategories<T extends { id: string; last_used?: string | null; name: string }>(cats: T[], usage: Record<string, number>, limit = 10): T[] {
  return cats
    .filter((c) => c.last_used || (usage[c.id] ?? 0) > 0)
    .sort((a, b) => (b.last_used ?? '').localeCompare(a.last_used ?? '') || (usage[b.id] ?? 0) - (usage[a.id] ?? 0) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/**
 * Best category guesses for a typed line: the server parser's codes first, then categories whose
 * name, synonyms or path match the typed words (whole word beats prefix beats path), most-used first
 * on ties. Pure text analysis; no network.
 */
export function guessCategories<T extends { id: string; code: string; name: string; path: string; synonyms?: string[]; item_count?: number }>(text: string, cats: T[], parsedCodes: string[] = [], limit = 3): T[] {
  const out: T[] = [];
  for (const code of parsedCodes) { const c = cats.find((x) => x.code === code); if (c && !out.includes(c)) out.push(c); }
  const stem = (w: string) => (w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
  const words = text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !/^\d/.test(w)).map(stem);
  if (words.length) {
    const scored: Array<{ c: T; score: number }> = [];
    for (const c of cats) {
      if (out.includes(c)) continue;
      const own = [c.name, ...(c.synonyms ?? [])].join(' ').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(stem);
      const path = c.path.toLowerCase();
      let score = 0;
      for (const w of words) {
        if (own.includes(w)) score += 3;
        else if (own.some((o) => o.startsWith(w) || (o.length >= 4 && w.startsWith(o)))) score += 2;
        else if (path.includes(w)) score += 1;
      }
      if (score > 0) scored.push({ c, score });
    }
    scored.sort((a, b) => b.score - a.score || (b.c.item_count ?? 0) - (a.c.item_count ?? 0) || a.c.name.localeCompare(b.c.name));
    for (const x of scored) out.push(x.c);
  }
  return out.slice(0, limit);
}
