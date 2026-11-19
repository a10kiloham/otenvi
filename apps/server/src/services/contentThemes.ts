/**
 * What a container is about, read from the categories of the things in it.
 *
 * The owner asked for the text under a container's name on its label to "group things into logical
 * categories based on the theme of the container if there is a majority of similar category items",
 * and to "use the taxonomy ... by choosing the parent category if there are two peer child
 * categories". So:
 *
 *  - Things are gathered by the group their category belongs to ("Fasteners", "Lighting").
 *  - A group with two or more of its categories present is one theme under the group's name
 *    (screws and nuts → "Fasteners"). A group with a single category present is a theme under that
 *    category's name (only bulbs → "Light bulbs").
 *  - The theme that holds more than half of everything is the container's main theme.
 *  - Things with no category, or in a catch-all group ("Unsorted"), belong to no theme.
 */
import { CATCH_ALL_GROUPS } from '@inventory/shared';
import type { DB } from '../db/index.js';
import { all } from '../db/index.js';

/** One thing in the container: its name and where its category sits in the list (null: no category). */
export interface ThemedThing {
  name: string;
  /** the category directly under the group; null when the thing is filed under the group itself, or has no category */
  category: string | null;
  group: string | null;
  groupCode: string | null;
}

export interface ContentTheme {
  label: string;
  /** `group`: two or more of the group's categories are here (or things filed under the group itself) */
  level: 'group' | 'category';
  count: number;
  /** the categories inside a group theme, largest first */
  parts: Array<{ label: string; count: number }>;
  names: string[];
}

export interface ContentThemes {
  total: number;
  /** largest first */
  themes: ContentTheme[];
  /** the theme more than half of the things share, if there is one */
  main: ContentTheme | null;
  /** names of the things that belong to no theme */
  loose: string[];
}

export function contentThemes(things: ThemedThing[]): ContentThemes {
  const groups = new Map<string, { label: string; count: number; parts: Map<string, number>; own: number; names: string[] }>();
  const loose: string[] = [];
  for (const t of things) {
    if (!t.group || (t.groupCode && CATCH_ALL_GROUPS.has(t.groupCode.toUpperCase()))) { loose.push(t.name); continue; }
    const g = groups.get(t.group) ?? { label: t.group, count: 0, parts: new Map<string, number>(), own: 0, names: [] };
    g.count += 1;
    g.names.push(t.name);
    if (t.category) g.parts.set(t.category, (g.parts.get(t.category) ?? 0) + 1); else g.own += 1;
    groups.set(t.group, g);
  }
  const themes: ContentTheme[] = [...groups.values()].map((g) => {
    const parts = [...g.parts.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    // one category and nothing filed under the group itself: the category says it best
    if (parts.length === 1 && g.own === 0) return { label: parts[0]!.label, level: 'category' as const, count: g.count, parts: [], names: g.names };
    return { label: g.label, level: 'group' as const, count: g.count, parts, names: g.names };
  }).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  const total = things.length;
  const main = themes[0] && themes[0].count * 2 > total ? themes[0] : null;
  return { total, themes, main, loose };
}

interface CategoryRow { id: string; parent_id: string | null; name: string; code: string }

/** Where each category sits: its group (top ancestor) and the category directly under that group. */
export function categoryPlaces(db: DB): Map<string, { category: string | null; group: string; groupCode: string }> {
  const rows = all<CategoryRow>(db, 'SELECT id, parent_id, name, code FROM categories');
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = new Map<string, { category: string | null; group: string; groupCode: string }>();
  for (const r of rows) {
    const chain: CategoryRow[] = [];
    for (let cur: CategoryRow | undefined = r; cur && chain.length < 8; cur = cur.parent_id ? byId.get(cur.parent_id) : undefined) chain.unshift(cur);
    const top = chain[0]!;
    out.set(r.id, { category: chain[1]?.name ?? null, group: top.name, groupCode: top.code });
  }
  return out;
}

/** The themes of everything in these containers (a container and all the containers inside it). */
export function themesOfContainers(db: DB, containerIds: string[], plainName: (name: string) => string = (n) => n): ContentThemes {
  if (!containerIds.length) return contentThemes([]);
  const places = categoryPlaces(db);
  const rows = all<{ name: string; category_id: string | null }>(db, `SELECT name, category_id FROM items WHERE container_id IN (${containerIds.map(() => '?').join(',')}) AND status != 'archived' ORDER BY name, id`, ...containerIds);
  return contentThemes(rows.map((r) => {
    const p = r.category_id ? places.get(r.category_id) : undefined;
    return { name: plainName(r.name), category: p?.category ?? null, group: p?.group ?? null, groupCode: p?.groupCode ?? null };
  }));
}

/** The themes as the label lists them when there is no written text: the main theme first, with its count. */
export function themeLines(t: ContentThemes, opts: { max?: number; skip?: string[] } = {}): Array<{ text: string; count: number }> {
  const skip = new Set((opts.skip ?? []).map((s) => s.trim().toLowerCase()));
  // a single small theme adds nothing to a list of two or three names; a heading earns its line once it covers several things
  return t.themes.filter((th) => th.count >= 2 && !skip.has(th.label.toLowerCase())).slice(0, opts.max ?? 4).map((th) => ({ text: th.label, count: th.count }));
}
