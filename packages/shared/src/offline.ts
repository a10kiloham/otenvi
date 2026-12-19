/**
 * The offline copy: everything the phone needs to find a thing and say where it is without the
 * server, and the answers it gives from that copy (pure).
 *
 * The server hands out the whole catalogue in one piece (`OfflineSnapshot`). The phone keeps it and,
 * while it cannot reach the server, answers its own reads from it: search, an item, a container and
 * what is in it, the tree of places, a scanned code. The answers have the shape of the server's, so
 * the pages do not know the difference.
 *
 * Search follows the server's (`services/search.ts`) step by step, with the text index replaced by a
 * scan of the same columns scored the same way, so the same words find the same things in the same order.
 */
import { normaliseShortCode } from './ids.js';
import { parseQuery, type ParseOptions } from './query-parser.js';
import { buildSynonymMap, buildVariantSynonymMap } from './taxonomy.js';
import type { CategoryVariant, Container, ContainerCrumb, ContainerKind, Item, ParsedQuery, SearchFacet, SearchResponse, SearchResult } from './types.js';
import { PARAM_UNITS, formatSI } from './units.js';

export const OFFLINE_VERSION = 1;

/** One parameter value as the server compares it: key, text, number in the base unit, unit. */
export type OfflineParam = [key: string, text: string | null, num: number | null, unit: string | null];

export interface OfflineItem extends Item {
  /** text the server searches that the row does not hold: the category's words, the parameters as shown */
  fts: [category: string, params: string];
  /** supplier part numbers */
  pns: string[];
  /** parameter values, for "10k", "M3", "40V" */
  pv: OfflineParam[];
}

export interface OfflineContainer extends Container {
  /** a few of the things inside, for the one muted line in lists */
  contents: string[];
}

export interface OfflineCategory {
  id: string;
  parent_id: string | null;
  code: string;
  name: string;
  path: string;
  synonyms: string[];
  variants?: CategoryVariant[];
}

export interface OfflineSnapshot {
  v: number;
  /** changes whenever anything in the copy does */
  rev: string;
  /** when the server made it */
  at: string;
  items: OfflineItem[];
  containers: OfflineContainer[];
  categories: OfflineCategory[];
  kinds: ContainerKind[];
  /** codes on labels printed before a container got its present code: old code → container id */
  aliases: Record<string, string>;
}

/** What the server answers when the phone's copy is still right. */
export interface OfflineUnchanged { v: number; rev: string; at: string; unchanged: true }

interface Doc { id: string; cols: string[]; all: string; len: number }

export interface OfflineIndex {
  snapshot: OfflineSnapshot;
  items: Map<string, OfflineItem>;
  itemsByCode: Map<string, OfflineItem>;
  containers: Map<string, OfflineContainer>;
  containersByCode: Map<string, OfflineContainer>;
  categories: Map<string, OfflineCategory>;
  categoriesByCode: Map<string, OfflineCategory>;
  /** containers directly inside each one (`null`: at the top), in list order */
  kids: Map<string | null, OfflineContainer[]>;
  /** items directly inside each container (`null`: in none), in the copy's order */
  itemsIn: Map<string | null, OfflineItem[]>;
  parse: ParseOptions;
  itemDocs: Doc[];
  itemAvgLen: number;
  containerDocs: Doc[];
  containerAvgLen: number;
}

/** SQLite's default text order (by code point, capitals first), which the server's lists use. */
const bin = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const lc = (s: string | null | undefined) => (s ?? '').toLowerCase();

function doc(id: string, cols: Array<string | null | undefined>): Doc {
  const lower = cols.map(lc);
  // length as the text index counts it: three-letter pieces per column
  return { id, cols: lower, all: lower.join('\n'), len: lower.reduce((n, c) => n + Math.max(0, c.length - 2), 0) };
}

const avgLen = (docs: Doc[]) => (docs.length ? docs.reduce((n, d) => n + d.len, 0) / docs.length : 1) || 1;

/** Make the copy ready to answer from: everything by id and by code, and the text to search. */
export function indexOffline(snapshot: OfflineSnapshot): OfflineIndex {
  const containers = new Map(snapshot.containers.map((c) => [c.id, c]));
  const containersByCode = new Map(snapshot.containers.map((c) => [c.short_code, c]));
  for (const [code, id] of Object.entries(snapshot.aliases ?? {})) {
    const c = containers.get(id);
    if (c && !containersByCode.has(code)) containersByCode.set(code, c);
  }
  const kids = new Map<string | null, OfflineContainer[]>();
  for (const c of snapshot.containers) {
    const key = c.parent_id && containers.has(c.parent_id) ? c.parent_id : null;
    const l = kids.get(key);
    if (l) l.push(c); else kids.set(key, [c]);
  }
  for (const l of kids.values()) l.sort((a, b) => a.sort_order - b.sort_order || bin(a.name, b.name));
  const itemsIn = new Map<string | null, OfflineItem[]>();
  for (const it of snapshot.items) {
    const l = itemsIn.get(it.container_id ?? null);
    if (l) l.push(it); else itemsIn.set(it.container_id ?? null, [it]);
  }
  const itemDocs = snapshot.items.map((it) =>
    doc(it.id, [it.name, it.description, it.mpn, it.manufacturer, it.package, it.fts?.[0], it.fts?.[1], (it.pns ?? []).join(' '), (it.tags ?? []).join(' '), it.notes, it.container_id ? containers.get(it.container_id)?.path : '', it.short_code]),
  );
  const containerDocs = snapshot.containers.map((c) => doc(c.id, [c.name, c.kind, c.description, c.content_hint, c.path, c.short_code, c.zone_code]));
  return {
    snapshot,
    items: new Map(snapshot.items.map((it) => [it.id, it])),
    itemsByCode: new Map(snapshot.items.map((it) => [it.short_code, it])),
    containers,
    containersByCode,
    categories: new Map(snapshot.categories.map((c) => [c.id, c])),
    categoriesByCode: new Map(snapshot.categories.map((c) => [c.code, c])),
    kids,
    itemsIn,
    parse: { synonyms: buildSynonymMap(snapshot.categories), variantSynonyms: buildVariantSynonymMap(snapshot.categories) },
    itemDocs,
    itemAvgLen: avgLen(itemDocs),
    containerDocs,
    containerAvgLen: avgLen(containerDocs),
  };
}

/* ---------- things and places ---------- */

/** The containers a container is in, outermost first, ending with itself. */
export function offlineCrumbs(ix: OfflineIndex, id: string | null | undefined): ContainerCrumb[] {
  const c = id ? ix.containers.get(id) : null;
  if (!c) return [];
  return [...c.path_ids, c.id].map((i) => ix.containers.get(i)).filter((x): x is OfflineContainer => !!x).map((x) => ({ id: x.id, short_code: x.short_code, name: x.name, kind: x.kind }));
}

/** An item as the server sends it: with its category and where it is. */
function hydrate(ix: OfflineIndex, row: OfflineItem): Item {
  const { fts: _fts, pns: _pns, pv: _pv, ...it } = row;
  const cat = it.category_id ? ix.categories.get(it.category_id) : null;
  const cont = it.container_id ? ix.containers.get(it.container_id) : null;
  return {
    ...it,
    category_path: cat?.path ?? null,
    category_code: cat?.code ?? null,
    container_path: cont?.path ?? null,
    container_crumbs: offlineCrumbs(ix, it.container_id),
    image_url: it.image_path ? `/api/items/${it.id}/image?v=${encodeURIComponent(it.updated_at)}` : null,
  };
}

export function offlineItem(ix: OfflineIndex, id: string): Item | null {
  const row = ix.items.get(id);
  return row ? hydrate(ix, row) : null;
}

/** The item list (`GET /api/items`): everything not archived, newest change first unless asked otherwise. */
export function offlineItems(ix: OfflineIndex, opts: { limit?: number; sort?: string; container_id?: string } = {}): { items: Item[]; total: number } {
  let rows = ix.snapshot.items.filter((it) => it.status !== 'archived');
  if (opts.container_id === 'none') rows = rows.filter((it) => !it.container_id);
  else if (opts.container_id) rows = rows.filter((it) => it.container_id === opts.container_id);
  const by: Record<string, (a: OfflineItem, b: OfflineItem) => number> = {
    name: (a, b) => bin(a.name, b.name),
    updated: (a, b) => bin(b.updated_at, a.updated_at),
    created: (a, b) => bin(b.created_at, a.created_at),
    qty: (a, b) => a.quantity - b.quantity,
  };
  rows = [...rows].sort(by[opts.sort ?? 'updated'] ?? by.updated);
  return { items: rows.slice(0, opts.limit ?? 100).map((r) => hydrate(ix, r)), total: rows.length };
}

const plain = ({ contents: _c, ...c }: OfflineContainer): Container => c;
/** A container as its own page gets it: without the counts the lists carry. */
const bare = ({ contents: _c, item_count: _i, child_count: _k, ...c }: OfflineContainer): Container => c;

/** Every container (`GET /api/containers`): outermost first. */
export function offlineContainers(ix: OfflineIndex): Container[] {
  return [...ix.snapshot.containers].sort((a, b) => a.depth - b.depth || a.sort_order - b.sort_order || bin(a.name, b.name)).map(plain);
}

export type OfflineTreeNode = Container & { children: OfflineTreeNode[]; subtree_item_count: number; contents: string[] };

/** The tree of places (`GET /api/containers/tree`). */
export function offlineTree(ix: OfflineIndex): OfflineTreeNode[] {
  const build = (c: OfflineContainer): OfflineTreeNode => {
    const children = (ix.kids.get(c.id) ?? []).map(build);
    return { ...c, children, subtree_item_count: (c.item_count ?? 0) + children.reduce((n, k) => n + k.subtree_item_count, 0) };
  };
  return (ix.kids.get(null) ?? []).map(build);
}

const liveItemsIn = (ix: OfflineIndex, id: string) => (ix.itemsIn.get(id) ?? []).filter((it) => it.status !== 'archived');

function subtreeIds(ix: OfflineIndex, id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) for (const k of ix.kids.get(out[i]!) ?? []) out.push(k.id);
  return out;
}

export interface OfflineContainerDetail extends Container {
  crumbs: ContainerCrumb[];
  summary: { children: Array<{ id: string; short_code: string; name: string; kind: string; content_hint: string | null; item_count: number; subtree_item_count: number; contents: string[] }>; groups: never[]; item_count: number; subtree_item_count: number };
  photo: null;
  has_label: boolean;
}

/** Whether a kind of container gets a label; places (building, room…) do not. */
export function offlineKindHasLabel(ix: OfflineIndex, kind: string): boolean {
  const k = ix.snapshot.kinds.find((x) => x.id === kind || x.name === kind);
  return k ? !!k.has_label : !['building', 'room', 'workspace', 'vehicle'].includes(kind);
}

/** One container's page (`GET /api/containers/:id`). Its photo is not in the copy. */
export function offlineContainer(ix: OfflineIndex, id: string): OfflineContainerDetail | null {
  const c = ix.containers.get(id);
  if (!c) return null;
  const inSubtree = (cid: string) => subtreeIds(ix, cid).reduce((n, x) => n + liveItemsIn(ix, x).length, 0);
  const children = (ix.kids.get(id) ?? []).map((k) => ({ id: k.id, short_code: k.short_code, name: k.name, kind: k.kind, content_hint: k.content_hint, item_count: liveItemsIn(ix, k.id).length, subtree_item_count: inSubtree(k.id), contents: k.contents ?? [] }));
  const subtree = inSubtree(id);
  return { ...bare(c), crumbs: offlineCrumbs(ix, id), summary: { children, groups: [], item_count: liveItemsIn(ix, id).length, subtree_item_count: subtree }, photo: null, has_label: offlineKindHasLabel(ix, c.kind) };
}

/** What is directly inside a container (`GET /api/containers/:id/contents`): items by name. */
export function offlineContents(ix: OfflineIndex, id: string): { container: Container; crumbs: ContainerCrumb[]; children: Container[]; items: Item[]; total: number } | null {
  const c = ix.containers.get(id);
  if (!c) return null;
  const rows = liveItemsIn(ix, id).sort((a, b) => bin(a.name, b.name));
  return { container: bare(c), crumbs: offlineCrumbs(ix, id), children: (ix.kids.get(id) ?? []).map(plain), items: rows.slice(0, 500).map((r) => hydrate(ix, r)), total: rows.length };
}

/** What a scanned or typed code is (`GET /api/resolve/:code`). */
export function offlineResolve(ix: OfflineIndex, raw: string): { kind: 'item' | 'container'; id: string; short_code: string; name: string } | null {
  const code = normaliseShortCode(raw);
  const it = ix.itemsByCode.get(code);
  if (it) return { kind: 'item', id: it.id, short_code: it.short_code, name: it.name };
  const c = ix.containersByCode.get(code);
  return c ? { kind: 'container', id: c.id, short_code: c.short_code, name: c.name } : null;
}

/** How much is in the copy, for telling the person. */
export function offlineCounts(snapshot: OfflineSnapshot): { items: number; containers: number } {
  return { items: snapshot.items.filter((it) => it.status !== 'archived').length, containers: snapshot.containers.length };
}

/* ---------- search ---------- */

/** Column weights of the item text index, in column order (name … short code). */
const ITEM_WEIGHTS = [10, 2, 8, 4, 5, 3, 6, 8, 2, 1, 1, 10];
const K1 = 1.2;
const B = 0.75;

function occurrences(hay: string, needle: string): number {
  let n = 0;
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) n++;
  return n;
}

/**
 * Rows holding the terms (all of them, or `any`), best first, scored as SQLite's FTS5 `bm25()` does
 * with a trigram index: `s` is negative, lower is better.
 */
function rank(docs: Doc[], avg: number, terms: string[], weights: number[] | null, any = false): Array<{ id: string; s: number }> {
  const needles = terms.map(lc).filter(Boolean);
  if (!needles.length) return [];
  const has = needles.map((t) => docs.map((d) => d.all.includes(t)));
  const idf = has.map((h) => {
    const n = h.reduce((a, x) => a + (x ? 1 : 0), 0);
    const v = Math.log((docs.length - n + 0.5) / (n + 0.5));
    return v > 0 ? v : 1e-6;
  });
  const out: Array<{ id: string; s: number }> = [];
  docs.forEach((d, di) => {
    if (any ? !has.some((h) => h[di]) : !has.every((h) => h[di])) return;
    let score = 0;
    needles.forEach((t, ti) => {
      if (!has[ti]![di]) return;
      let wtf = 0;
      d.cols.forEach((c, ci) => { const tf = occurrences(c, t); if (tf) wtf += tf * (weights ? weights[ci] ?? 1 : 1); });
      score += idf[ti]! * (wtf * (K1 + 1)) / (wtf + K1 * (1 - B + (B * d.len) / avg));
    });
    out.push({ id: d.id, s: -score });
  });
  return out.sort((a, b) => a.s - b.s);
}

/** Words the text index can look for: three letters or more, without quotes. */
const terms = (tokens: string[]) => tokens.map((t) => t.replace(/"/g, '')).filter((t) => t.length >= 3);

const DEFAULT_TOL: Record<string, number> = { resistance: 0.2, capacitance: 0.2, inductance: 0.2, length: 0.25, diameter: 0.25, od: 0.25, width: 0.25, frequency: 0.05, voltage: 0.3, power: 0.5, current: 0.5 };
const GTE_KEYS = new Set(['power', 'voltage', 'current', 'vr', 'if', 'vds', 'id', 'vce', 'ic', 'iout']);
const fmt = (v: number, unit: string | null) => (unit ? formatSI(v, unit) : String(v));
const label = (k: string) => k.replace(/_/g, ' ');

/** How many matching containers a search lists (as the server: `services/search.ts`). */
const MAX_CONTAINERS = 30;

export interface OfflineSearchOptions { category?: string; container?: string; limit?: number; status?: string; /** the time, for the small bonus recently changed things get */ now?: number }

interface Cand { id: string; why: string[]; match: 'exact' | 'close' | 'text'; score: number }

export function offlineSearch(ix: OfflineIndex, q: string, opts: OfflineSearchOptions = {}): SearchResponse {
  const t0 = Date.now();
  const parsed: ParsedQuery = parseQuery(q, ix.parse);
  const limit = Math.min(opts.limit ?? 50, 500);
  const items = ix.snapshot.items;
  const cands = new Map<string, Cand>();
  const add = (id: string, score: number, why: string, match: Cand['match'] = 'text') => {
    const c = cands.get(id) ?? { id, why: [], match: 'text' as const, score: 0 };
    c.score += score;
    if (why && !c.why.includes(why)) c.why.push(why);
    if (match === 'exact' || (match === 'close' && c.match !== 'exact')) c.match = match;
    cands.set(id, c);
  };

  // --- what the search is limited to
  const categorySubtree = (id: string) => {
    const out = [id];
    for (let i = 0; i < out.length; i++) for (const c of ix.snapshot.categories) if (c.parent_id === out[i]) out.push(c.id);
    return out;
  };
  const categoryScope = opts.category ? categorySubtree(opts.category) : null;
  const containerScope = opts.container ? subtreeIds(ix, opts.container) : null;
  // limited to one container (and all inside it) or one category: every match counts, not only the best few hundred of the whole catalogue
  const scoped = !!(categoryScope || containerScope || opts.status);
  const cap = scoped ? 100000 : 400;
  const detectedCats = parsed.categoryCodes.map((c) => ix.categoriesByCode.get(c)).filter((c): c is OfflineCategory => !!c);
  const detectedScope = detectedCats.length ? detectedCats.flatMap((c) => categorySubtree(c.id)) : null;

  // --- a code, a maker's part number or a supplier's
  const withMpn = (v: string) => items.filter((it) => it.mpn && lc(it.mpn) === lc(v));
  const withPn = (v: string) => items.filter((it) => (it.pns ?? []).some((p) => lc(p) === lc(v)));
  for (const code of parsed.codeHints) {
    const it = ix.itemsByCode.get(code);
    if (it) add(it.id, 1000, 'matches short code', 'exact');
    for (const r of withPn(code)) add(r.id, 900, 'matches supplier part number', 'exact');
    for (const r of withMpn(code)) add(r.id, 900, 'matches MPN', 'exact');
  }
  for (const t of parsed.text) {
    if (t.length < 4) continue;
    const it = ix.itemsByCode.get(t.toUpperCase());
    if (it) add(it.id, 800, 'matches short code', 'exact');
    for (const r of withMpn(t)) add(r.id, 700, 'matches MPN', 'exact');
    for (const r of withPn(t)) add(r.id, 700, 'matches supplier part number', 'exact');
  }

  // --- the words
  const coreTokens = [...parsed.text, ...parsed.packages, ...Object.values(parsed.textParams)];
  const ftsTokens = [...coreTokens, ...parsed.categoryWords];
  const ftsTerms = terms(ftsTokens);
  const hasParams = Object.keys(parsed.params).length > 0;
  if (ftsTerms.length) {
    let rows = rank(ix.itemDocs, ix.itemAvgLen, ftsTerms, ITEM_WEIGHTS).slice(0, cap);
    for (const r of rows) add(r.id, Math.max(1, 30 - r.s), 'text match', 'text');
    // a category's word need not be written on the thing: try again with only the other words
    if (rows.length < 5 && parsed.categoryWords.length && coreTokens.length) {
      const core = terms(coreTokens);
      if (core.length) { rows = rank(ix.itemDocs, ix.itemAvgLen, core, ITEM_WEIGHTS).slice(0, cap); for (const r of rows) add(r.id, Math.max(1, 25 - r.s), 'text match', 'text'); }
    }
    // few things hold every word: take those holding any
    if (rows.length < 5 && ftsTokens.length > 1) {
      for (const r of rank(ix.itemDocs, ix.itemAvgLen, ftsTerms, null, true).slice(0, 200)) add(r.id, Math.max(1, 10 - r.s), 'partial text match', 'text');
    }
    // words too short for the index: in the name, or the package itself
    for (const t of ftsTokens.filter((x) => x.length > 0 && x.length < 3)) {
      for (const it of items.filter((x) => lc(x.name).includes(lc(t)) || x.package === t.toUpperCase()).slice(0, 100)) add(it.id, 2, 'text match');
    }
  }
  // everything in a category that was named is a (weak) candidate
  if (detectedScope) {
    const weight = !terms(coreTokens).length && !hasParams ? 5 : 2;
    for (const it of items.filter((x) => x.category_id && detectedScope.includes(x.category_id) && x.status !== 'archived').slice(0, 1000)) add(it.id, weight, `in ${detectedCats[0]!.name}`);
  }

  // --- values: by unit (any field with that unit), better still in the field that was meant
  const paramHits = new Map<string, Set<string>>();
  for (const [key, pv] of Object.entries(parsed.params)) {
    const unit = PARAM_UNITS[key]?.symbol ?? pv.unit ?? null;
    const byKeyOnly = !unit || (unit === 'm' && key !== 'length');
    const rows: Array<{ id: string; key: string; num: number }> = [];
    for (const it of items) for (const p of it.pv ?? []) if (p[2] !== null && (byKeyOnly ? p[0] === key : p[3] === unit || p[0] === key)) rows.push({ id: it.id, key: p[0], num: p[2] });
    const hits = new Set<string>();
    const v = pv.value;
    const eps = Math.abs(v || 1e-12) * 0.005;
    for (const r of rows.filter((x) => Math.abs(x.num - v) <= eps)) { hits.add(r.id); add(r.id, r.key === key ? 120 : 90, `${label(r.key)} is exactly ${fmt(v, unit)}`, r.key === key ? 'exact' : 'close'); }
    const tol = DEFAULT_TOL[key] ?? 0.25;
    const lo = v * (1 - tol), hi = v * (1 + tol);
    const near = rows.filter((x) => x.num >= Math.min(lo, hi) && x.num <= Math.max(lo, hi) && Math.abs(x.num - v) > eps).sort((a, b) => Math.abs(a.num - v) - Math.abs(b.num - v)).slice(0, 150);
    for (const r of near) {
      const rel = Math.abs(r.num - v) / Math.abs(v || 1e-12);
      hits.add(r.id);
      add(r.id, Math.max(10, 80 * (1 - rel / tol)) * (r.key === key ? 1 : 0.8), `${fmt(r.num, unit)} is close to ${fmt(v, unit)}`, 'close');
    }
    if (GTE_KEYS.has(key) || unit === 'V' || unit === 'A' || unit === 'W') {
      for (const r of rows.filter((x) => x.num > hi).sort((a, b) => a.num - b.num).slice(0, 150)) { hits.add(r.id); add(r.id, 25, `${label(r.key)} ${fmt(r.num, unit)} exceeds ${fmt(v, unit)}`, 'close'); }
    }
    paramHits.set(key, hits);
  }
  for (const [key, val] of Object.entries(parsed.textParams)) {
    for (const it of items) if ((it.pv ?? []).some((p) => p[0] === key && p[1] !== null && lc(p[1]) === lc(val))) add(it.id, 100, `${label(key)} ${val}`, 'exact');
  }
  for (const pkg of parsed.packages) {
    for (const it of items) if (it.package && lc(it.package) === lc(pkg)) add(it.id, 60, `package ${pkg}`, 'exact');
  }

  // --- rank and filter
  let list = [...cands.values()];
  if (categoryScope || containerScope || opts.status) {
    list = list.filter((c) => {
      const r = ix.items.get(c.id);
      return !!r && (!categoryScope || (!!r.category_id && categoryScope.includes(r.category_id))) && (!containerScope || (!!r.container_id && containerScope.includes(r.container_id))) && (!opts.status || r.status === opts.status);
    });
  }
  const needParamKeys = Object.keys(parsed.params);
  const needTextKeys = Object.keys(parsed.textParams);
  const now = opts.now ?? Date.now();
  for (const c of list) {
    const r = ix.items.get(c.id);
    if (!r) { c.score = -1; continue; }
    if (r.status === 'archived') c.score *= 0.2;
    if (detectedScope && r.category_id && detectedScope.includes(r.category_id)) c.score += 40;
    else if (detectedScope) c.score *= 0.6;
    if (needParamKeys.length) {
      // lacking a value that was asked for halves the score; having it, but far off, costs more
      const have = new Set((r.pv ?? []).map((p) => p[0]));
      needParamKeys.forEach((k, idx) => {
        if (paramHits.get(k)?.has(c.id)) return;
        c.score *= have.has(k) ? 0.3 : 0.5;
        if (idx === 0) c.score *= 0.3; // the first value in the query matters most
      });
    }
    // a text value (thread M3, dimensions) that is there but different is a strong mismatch
    for (const p of r.pv ?? []) if (needTextKeys.includes(p[0]) && lc(String(p[1])) !== lc(String(parsed.textParams[p[0]]))) c.score *= 0.3;
    c.score += Math.max(0, 5 - (now - Date.parse(r.updated_at)) / 86400000 / 30);
  }
  list = list.filter((c) => c.score > 0).sort((a, b) => b.score - a.score);
  const total = scoped ? list.length : cands.size;
  list = list.slice(0, limit);

  const results: SearchResult[] = list.map((c) => {
    const row = ix.items.get(c.id)!;
    const it = hydrate(ix, row);
    const cont = it.container_id ? ix.containers.get(it.container_id) : null;
    return {
      id: it.id, short_code: it.short_code, name: it.name, primary_value: it.primary_value, category_id: it.category_id, category_path: it.category_path ?? null, category_code: it.category_code ?? null,
      package: it.package, quantity: it.quantity, quantity_unit: it.quantity_unit, manufacturer: it.manufacturer, mpn: it.mpn, params: it.params,
      container: cont ? { id: cont.id, short_code: cont.short_code, name: cont.name, path: offlineCrumbs(ix, cont.id) } : null,
      image_url: it.image_url ?? null,
      match: c.match, why: c.why.slice(0, 2).join('; '), score: Math.round(c.score * 10) / 10,
    };
  });

  // --- containers the words fit; within a container, only the ones inside it
  const containers: SearchResponse['containers'] = [];
  const seen = new Set<string>();
  const inside = containerScope ? new Set(containerScope.filter((id) => id !== opts.container)) : null;
  const addContainer = (c: OfflineContainer | undefined) => {
    if (!c || seen.has(c.id) || (inside && !inside.has(c.id)) || containers.length >= MAX_CONTAINERS) return;
    seen.add(c.id);
    containers.push({ id: c.id, short_code: c.short_code, name: c.name, kind: c.kind, path: c.path, item_count: (ix.itemsIn.get(c.id) ?? []).length });
  };
  for (const code of parsed.codeHints) addContainer(ix.containersByCode.get(code));
  if (ftsTerms.length) for (const r of rank(ix.containerDocs, ix.containerAvgLen, ftsTerms, null).slice(0, inside ? 1000 : MAX_CONTAINERS)) addContainer(ix.containers.get(r.id));

  return { query: q, parsed, results, containers, facets: facetsOf(results), took_ms: Date.now() - t0, total };
}

/** The values the results differ in, for narrowing them down. */
function facetsOf(results: SearchResult[]): SearchFacet[] {
  const facets: SearchFacet[] = [];
  if (!results.length) return facets;
  const pk = new Map<string, number>();
  const pv = new Map<string, number>();
  const cat = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const r of results) {
    if (r.package) bump(pk, r.package);
    if (r.primary_value) bump(pv, r.primary_value);
    if (r.category_path) bump(cat, r.category_path.split(' / ').pop()!);
  }
  const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([value, count]) => ({ value, count }));
  if (pk.size > 1) facets.push({ key: 'package', values: top(pk) });
  if (pv.size > 1) facets.push({ key: 'primary_value', values: top(pv) });
  if (cat.size > 1) facets.push({ key: 'category', values: top(cat) });
  return facets;
}
