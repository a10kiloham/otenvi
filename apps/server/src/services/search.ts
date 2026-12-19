/**
 * Search pipeline: parse → candidates (FTS trigram / params) → parametric scoring → rank.
 */
import { formatSI, parseQuery, PARAM_UNITS } from '@inventory/shared';
import type { ParamDef, ParsedQuery, SearchFacet, SearchResponse, SearchResult } from '@inventory/shared';
import { all, one } from '../db/index.js';
import type { DB } from '../db/index.js';
import { effectiveSchema, getCategoryByCode, parseOptions, subtreeIds } from './categories.js';
import { containerCrumbs, containerSubtreeIds, getContainer, getContainerByCode } from './containers.js';
import { getItemByCode, rowToItem } from './items.js';
import { parseJson } from '../lib/json.js';

export interface SearchOptions { category?: string; container?: string; limit?: number; status?: string }

interface Cand { id: string; textScore: number; why: string[]; match: 'exact' | 'close' | 'text'; score: number }

const DEFAULT_TOL: Record<string, number> = { resistance: 0.2, capacitance: 0.2, inductance: 0.2, length: 0.25, diameter: 0.25, od: 0.25, width: 0.25, frequency: 0.05, voltage: 0.3, power: 0.5, current: 0.5 };
const GTE_KEYS = new Set(['power', 'voltage', 'current', 'vr', 'if', 'vds', 'id', 'vce', 'ic', 'iout']);

/** How many matching containers a search lists (the same number in the phone's copy: `shared/offline.ts`). */
const MAX_CONTAINERS = 30;

function fmt(key: string, v: number, unit: string | null): string {
  return unit ? formatSI(v, unit) : String(v);
}

function sanitizeFts(tokens: string[]): string {
  // trigram tokenizer needs >= 3 chars per term; quote each term
  const terms = tokens.map((t) => t.replace(/"/g, '')).filter((t) => t.length >= 3);
  return terms.map((t) => `"${t}"`).join(' ');
}

export function search(db: DB, q: string, opts: SearchOptions = {}): SearchResponse {
  const t0 = performance.now();
  const parsed: ParsedQuery = parseQuery(q, parseOptions(db));
  const limit = Math.min(opts.limit ?? 50, 500);
  const cands = new Map<string, Cand>();
  const add = (id: string, score: number, why: string, match: Cand['match'] = 'text') => {
    const c = cands.get(id) ?? { id, textScore: 0, why: [], match: 'text', score: 0 };
    c.score += score;
    if (why && !c.why.includes(why)) c.why.push(why);
    if (match === 'exact' || (match === 'close' && c.match !== 'exact')) c.match = match;
    cands.set(id, c);
  };

  // --- scope filters
  let categoryScope: string[] | null = null;
  if (opts.category) categoryScope = subtreeIds(db, opts.category);
  let containerScope: string[] | null = null;
  if (opts.container) containerScope = containerSubtreeIds(db, opts.container);
  // limited to one container (and all inside it) or one category: every match counts, not only the best few hundred of the whole catalogue
  const scoped = !!(categoryScope || containerScope || opts.status);
  const cap = scoped ? 100000 : 400;
  const detectedCats = parsed.categoryCodes.map((c) => getCategoryByCode(db, c)).filter(Boolean);
  const detectedScope = detectedCats.length ? detectedCats.flatMap((c) => subtreeIds(db, c!.id)) : null;

  // --- exact code hits
  for (const code of parsed.codeHints) {
    const it = getItemByCode(db, code);
    if (it) add(it.id, 1000, 'matches short code', 'exact');
    const bySupplier = all<any>(db, 'SELECT item_id FROM item_suppliers WHERE supplier_part_number = ? COLLATE NOCASE', code);
    for (const r of bySupplier) add(r.item_id, 900, 'matches supplier part number', 'exact');
    const byMpn = all<any>(db, 'SELECT id FROM items WHERE mpn = ? COLLATE NOCASE', code);
    for (const r of byMpn) add(r.id, 900, 'matches MPN', 'exact');
  }
  // every bare token may be a short code / MPN too
  for (const t of parsed.text) {
    if (t.length >= 4) {
      const it = getItemByCode(db, t.toUpperCase());
      if (it) add(it.id, 800, 'matches short code', 'exact');
      for (const r of all<any>(db, 'SELECT id FROM items WHERE mpn = ? COLLATE NOCASE', t)) add(r.id, 700, 'matches MPN', 'exact');
      for (const r of all<any>(db, 'SELECT item_id FROM item_suppliers WHERE supplier_part_number = ? COLLATE NOCASE', t)) add(r.item_id, 700, 'matches supplier part number', 'exact');
    }
  }

  // --- FTS candidates on free text (plus packages/text params so "X7R" still matches)
  const coreTokens = [...parsed.text, ...parsed.packages, ...Object.values(parsed.textParams)];
  const ftsTokens = [...coreTokens, ...parsed.categoryWords];
  const ftsQuery = sanitizeFts(ftsTokens);
  const hasParams = Object.keys(parsed.params).length > 0;
  if (ftsQuery) {
    let rows = all<any>(db, `SELECT item_id, bm25(items_fts, 0, 10, 2, 8, 4, 5, 3, 6, 8, 2, 1, 1, 10) s FROM items_fts WHERE items_fts MATCH ? ORDER BY s LIMIT ${cap}`, ftsQuery);
    for (const r of rows) add(r.item_id, Math.max(1, 30 - r.s), 'text match', 'text');
    // category words may not literally appear; retry with only the core words
    if (rows.length < 5 && parsed.categoryWords.length && coreTokens.length) {
      const coreQ = sanitizeFts(coreTokens);
      if (coreQ) { rows = all<any>(db, `SELECT item_id, bm25(items_fts, 0, 10, 2, 8, 4, 5, 3, 6, 8, 2, 1, 1, 10) s FROM items_fts WHERE items_fts MATCH ? ORDER BY s LIMIT ${cap}`, coreQ); for (const r of rows) add(r.item_id, Math.max(1, 25 - r.s), 'text match', 'text'); }
    }
    // OR fallback when AND finds little: match any term
    if (rows.length < 5 && ftsTokens.length > 1) {
      const orQ = ftsTokens.map((t) => t.replace(/"/g, '')).filter((t) => t.length >= 3).map((t) => `"${t}"`).join(' OR ');
      if (orQ) for (const r of all<any>(db, `SELECT item_id, bm25(items_fts) s FROM items_fts WHERE items_fts MATCH ? ORDER BY s LIMIT 200`, orQ)) add(r.item_id, Math.max(1, 10 - r.s), 'partial text match', 'text');
    }
    // short tokens (<3 chars) via LIKE on name/package
    for (const t of ftsTokens.filter((t) => t.length > 0 && t.length < 3)) {
      for (const r of all<any>(db, 'SELECT id FROM items WHERE name LIKE ? OR package = ? LIMIT 100', `%${t}%`, t.toUpperCase())) add(r.id, 2, 'text match');
    }
  }
  // a detected category always contributes its subtree as (weak) candidates
  if (detectedScope) {
    const weight = !sanitizeFts(coreTokens) && !hasParams ? 5 : 2;
    for (const r of all<any>(db, `SELECT id FROM items WHERE category_id IN (${detectedScope.map(() => '?').join(',')}) AND status != 'archived' LIMIT 1000`, ...detectedScope)) add(r.id, weight, `in ${detectedCats[0]!.name}`);
  }

  // --- parametric
  // Matching is by *unit* (any key with the same unit), with a bonus for the same key, so that
  // "40V" finds vr/vds/vout/… and brand-new fields work without configuration. Lengths (m) match by key.
  const paramHits = new Map<string, Set<string>>(); // key → item ids with an acceptable match
  for (const [key, pv] of Object.entries(parsed.params)) {
    const unit = PARAM_UNITS[key]?.symbol ?? pv.unit ?? null;
    // bare "6mm" parses as `length`; let it match any length-like key (diameter, od, …) at a discount
    const byKeyOnly = !unit || (unit === 'm' && key !== 'length');
    const where = byKeyOnly ? 'key = ?' : '(unit = ? OR key = ?)';
    const wargs = byKeyOnly ? [key] : [unit, key];
    const hits = new Set<string>();
    const label = (k: string) => k.replace(/_/g, ' ');
    const exact = all<any>(db, `SELECT item_id, key FROM item_params WHERE ${where} AND ABS(numeric_value - ?) <= ABS(?) * 0.005`, ...wargs, pv.value, pv.value || 1e-12);
    for (const r of exact) { hits.add(r.item_id); add(r.item_id, r.key === key ? 120 : 90, `${label(r.key)} is exactly ${fmt(key, pv.value, unit)}`, r.key === key ? 'exact' : 'close'); }
    const tol = DEFAULT_TOL[key] ?? 0.25;
    const lo = pv.value * (1 - tol), hi = pv.value * (1 + tol);
    const near = all<any>(db, `SELECT item_id, key, numeric_value FROM item_params WHERE ${where} AND numeric_value BETWEEN ? AND ? AND ABS(numeric_value - ?) > ABS(?) * 0.005 ORDER BY ABS(numeric_value - ?) LIMIT 150`, ...wargs, Math.min(lo, hi), Math.max(lo, hi), pv.value, pv.value || 1e-12, pv.value);
    for (const r of near) {
      const rel = Math.abs(r.numeric_value - pv.value) / Math.abs(pv.value || 1e-12);
      hits.add(r.item_id);
      add(r.item_id, Math.max(10, 80 * (1 - rel / tol)) * (r.key === key ? 1 : 0.8), `${fmt(key, r.numeric_value, unit)} is close to ${fmt(key, pv.value, unit)}`, 'close');
    }
    if (GTE_KEYS.has(key) || unit === 'V' || unit === 'A' || unit === 'W') {
      const gte = all<any>(db, `SELECT item_id, key, numeric_value FROM item_params WHERE ${where} AND numeric_value > ? ORDER BY numeric_value LIMIT 150`, ...wargs, hi);
      for (const r of gte) { hits.add(r.item_id); add(r.item_id, 25, `${label(r.key)} ${fmt(key, r.numeric_value, unit)} exceeds ${fmt(key, pv.value, unit)}`, 'close'); }
    }
    paramHits.set(key, hits);
  }
  for (const [key, val] of Object.entries(parsed.textParams)) {
    for (const r of all<any>(db, 'SELECT item_id FROM item_params WHERE key = ? AND text_value = ? COLLATE NOCASE', key, val)) add(r.item_id, 100, `${key.replace(/_/g, ' ')} ${val}`, 'exact');
  }
  for (const pkg of parsed.packages) {
    for (const r of all<any>(db, 'SELECT id FROM items WHERE package = ? COLLATE NOCASE', pkg)) add(r.id, 60, `package ${pkg}`, 'exact');
  }

  // when the query is only numeric params and candidates exist, they already come from item_params.
  // --- rank & filter
  let list = [...cands.values()];
  if (categoryScope || containerScope || opts.status) {
    const ids = list.map((c) => c.id);
    if (ids.length) {
      const rows = all<any>(db, `SELECT id, category_id, container_id, status FROM items WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
      const ok = new Set(rows.filter((r) => (!categoryScope || categoryScope.includes(r.category_id)) && (!containerScope || containerScope.includes(r.container_id)) && (!opts.status || r.status === opts.status)).map((r) => r.id));
      list = list.filter((c) => ok.has(c.id));
    }
  }
  const ids = list.map((c) => c.id);
  const rowsById = new Map<string, any>();
  if (ids.length) {
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      for (const r of all<any>(db, `SELECT i.*, cat.path cat_path, cat.code cat_code FROM items i LEFT JOIN categories cat ON cat.id = i.category_id WHERE i.id IN (${chunk.map(() => '?').join(',')})`, ...chunk)) rowsById.set(r.id, r);
    }
  }
  // boosts: category match, exact primary value, recency, non-archived
  const needParamKeys = Object.keys(parsed.params);
  const needTextKeys = Object.keys(parsed.textParams);
  for (const c of list) {
    const r = rowsById.get(c.id);
    if (!r) { c.score = -1; continue; }
    if (r.status === 'archived') c.score *= 0.2;
    if (detectedScope && detectedScope.includes(r.category_id)) { c.score += 40; } else if (detectedScope) { c.score *= 0.6; }
    if (needParamKeys.length) {
      // penalise candidates that lack a requested param (×0.5) or have it but with a far value (×0.3)
      const have = new Set(all<any>(db, `SELECT key FROM item_params WHERE item_id = ? AND key IN (${needParamKeys.map(() => '?').join(',')})`, c.id, ...needParamKeys).map((x) => x.key));
      needParamKeys.forEach((k, idx) => {
        if (paramHits.get(k)?.has(c.id)) return;
        c.score *= have.has(k) ? 0.3 : 0.5;
        if (idx === 0) c.score *= 0.3; // the first parameter in the query is the one that matters most
      });
    }
    if (needTextKeys.length) {
      // text params (thread M3, dims …) that are present but different are a strong mismatch
      const rows2 = all<any>(db, `SELECT key, text_value FROM item_params WHERE item_id = ? AND key IN (${needTextKeys.map(() => '?').join(',')})`, c.id, ...needTextKeys);
      for (const r2 of rows2) if (String(r2.text_value).toLowerCase() !== String(parsed.textParams[r2.key]).toLowerCase()) c.score *= 0.3;
    }
    const ageDays = (Date.now() - Date.parse(r.updated_at)) / 86400000;
    c.score += Math.max(0, 5 - ageDays / 30);
  }
  list = list.filter((c) => c.score > 0).sort((a, b) => b.score - a.score);
  const total = scoped ? list.length : cands.size;
  list = list.slice(0, limit);

  const results: SearchResult[] = list.map((c) => {
    const r = rowsById.get(c.id);
    const it = rowToItem(r);
    const cont = it.container_id ? getContainer(db, it.container_id) : null;
    return {
      id: it.id, short_code: it.short_code, name: it.name, primary_value: it.primary_value, category_id: it.category_id, category_path: r.cat_path ?? null, category_code: r.cat_code ?? null,
      package: it.package, quantity: it.quantity, quantity_unit: it.quantity_unit, manufacturer: it.manufacturer, mpn: it.mpn, params: it.params,
      container: cont ? { id: cont.id, short_code: cont.short_code, name: cont.name, path: containerCrumbs(db, cont.id) } : null,
      image_url: it.image_path ? `/api/items/${it.id}/image?v=${encodeURIComponent(it.updated_at)}` : null,
      match: c.match, why: c.why.slice(0, 2).join('; '), score: Math.round(c.score * 10) / 10,
    };
  });

  // containers matching the text; within a container, only the ones inside it
  const containers: SearchResponse['containers'] = [];
  if (ftsQuery || parsed.codeHints.length) {
    const seen = new Set<string>();
    const inside = containerScope ? new Set(containerScope.filter((id) => id !== opts.container)) : null;
    const addContainer = (c: ReturnType<typeof getContainer>) => {
      if (!c || seen.has(c.id) || (inside && !inside.has(c.id)) || containers.length >= MAX_CONTAINERS) return;
      seen.add(c.id);
      containers.push({ id: c.id, short_code: c.short_code, name: c.name, kind: c.kind, path: c.path, item_count: one<any>(db, 'SELECT COUNT(*) c FROM items WHERE container_id = ?', c.id)?.c ?? 0 });
    };
    for (const code of parsed.codeHints) addContainer(getContainerByCode(db, code));
    if (ftsQuery) for (const r of all<any>(db, `SELECT container_id FROM containers_fts WHERE containers_fts MATCH ? ORDER BY bm25(containers_fts) LIMIT ${inside ? 1000 : MAX_CONTAINERS}`, ftsQuery)) addContainer(getContainer(db, r.container_id));
  }

  // facets from the result set
  const facets: SearchFacet[] = [];
  if (results.length) {
    const pk = new Map<string, number>();
    const pv = new Map<string, number>();
    const cat = new Map<string, number>();
    for (const r of results) {
      if (r.package) pk.set(r.package, (pk.get(r.package) ?? 0) + 1);
      if (r.primary_value) pv.set(r.primary_value, (pv.get(r.primary_value) ?? 0) + 1);
      if (r.category_path) cat.set(r.category_path.split(' / ').pop()!, (cat.get(r.category_path.split(' / ').pop()!) ?? 0) + 1);
    }
    const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([value, count]) => ({ value, count }));
    if (pk.size > 1) facets.push({ key: 'package', values: top(pk) });
    if (pv.size > 1) facets.push({ key: 'primary_value', values: top(pv) });
    if (cat.size > 1) facets.push({ key: 'category', values: top(cat) });
  }
  return { query: q, parsed, results, containers, facets, took_ms: Math.round((performance.now() - t0) * 10) / 10, total };
}

/** Schema lookup used by the facets UI */
export function schemaFor(db: DB, categoryId: string | null): ParamDef[] { return effectiveSchema(db, categoryId); }
export { parseJson };
