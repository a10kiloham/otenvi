/**
 * Supplier lookup orchestrator: detect what the query is, fan out to the enabled adapters with
 * per-adapter (8 s) and overall (10 s) budgets, merge into cards, classify, proxy images, and
 * stream progress as events. `lookup()` is the buffered form of `lookupStream()`.
 */
import { classifyPart, type ClassifyResult, type ItemSupplier, type LookupCard, type LookupResponse, type NormalizedPart, type SupplierStatus } from '@inventory/shared';
import type { Ctx } from '../context.js';
import { getSetting, getBool } from '../services/settings.js';
import { getCategoryByCode, listCategories } from '../services/categories.js';
import { getItem, itemSuppliers, upsertItemSupplier } from '../services/items.js';
import { classifyWithLlm, hasAnyAiKey } from '../ai/index.js';
import { makeSupplierFetch, type FetchOptions, type FetchResult } from './http.js';
import { detect, googleSearchUrl, type Detected } from './heuristics.js';
import { cardForClassification, mergeParts } from './merge.js';
import { proxiedImageUrl } from './images.js';
import { allStatusRows, clearCooldown, cooldownUntil, getStatusRow, markError, markSuccess } from './status.js';
import { supplierSearchUrl } from './heuristics.js';
import { createLcscAdapter } from './lcsc.js';
import { createRsAdapter } from './rs.js';
import { createDigikeyAdapter } from './digikey.js';
import { createMouserAdapter } from './mouser.js';
import { createOctopartAdapter } from './octopart.js';
import { ADAPTER_IDS, AdapterUnavailable, type AdapterEnv, type AdapterId, type SupplierAdapter } from './types.js';

export { detect, googleSearchUrl } from './heuristics.js';
export { mergeParts } from './merge.js';
export { resolveProxiedImage, proxiedImageUrl } from './images.js';

export const PER_ADAPTER_TIMEOUT_MS = 8000;
export const OVERALL_TIMEOUT_MS = 10000;
export const CLASSIFY_LLM_TIMEOUT_MS = 6000;

export type Adapters = Record<AdapterId, SupplierAdapter>;

export interface BuildOpts { fresh?: boolean; fetchImpl?: (url: string, opts?: FetchOptions) => Promise<FetchResult> }

let adapterFactoryOverride: ((ctx: Ctx, opts: BuildOpts) => Adapters) | null = null;
/** test hook: make every route/orchestrator call use these adapters */
export function _setAdaptersForTests(f: ((ctx: Ctx, opts: BuildOpts) => Adapters) | null): void { adapterFactoryOverride = f; }

export function buildAdapters(ctx: Ctx, opts: BuildOpts = {}): Adapters {
  if (adapterFactoryOverride) return adapterFactoryOverride(ctx, opts);
  const env = (id: AdapterId): AdapterEnv => ({
    ctx,
    fetch: makeSupplierFetch(ctx, id, opts.fetchImpl),
    setting: (k) => getSetting(ctx, k),
    country: getSetting(ctx, 'supplier_country') || 'GB',
    currency: getSetting(ctx, 'supplier_currency') || 'GBP',
    fresh: opts.fresh,
  });
  return { lcsc: createLcscAdapter(env('lcsc')), rs: createRsAdapter(env('rs')), digikey: createDigikeyAdapter(env('digikey')), mouser: createMouserAdapter(env('mouser')), octopart: createOctopartAdapter(env('octopart')) };
}

/* ---------- status / test ---------- */

export function supplierStatuses(ctx: Ctx, adapters: Adapters = buildAdapters(ctx)): SupplierStatus[] {
  const rows = new Map(allStatusRows(ctx.db).map((r) => [r.id, r]));
  return ADAPTER_IDS.map((id) => {
    const r = rows.get(id);
    const enabled = getSetting(ctx, `supplier_enabled_${id}`) !== '0';
    return { id, enabled, mode: adapters[id].mode(), last_success_at: r?.last_success_at ?? null, last_error: r?.last_error ?? null, last_error_at: r?.last_error_at ?? null, cooldown_until: cooldownUntil(ctx.db, id) };
  });
}

export function resetSupplier(ctx: Ctx, id: string): void { clearCooldown(ctx.db, id); }

/** `ok` is typed optional only so callers may spread it after their own `ok`; it is always set. */
export async function testSupplier(ctx: Ctx, id: string): Promise<{ supplier: string; mode: string; ok?: boolean; sample?: string; error?: string }> {
  if (!ADAPTER_IDS.includes(id as AdapterId)) return { supplier: id, mode: 'disabled', ok: false, error: 'unknown supplier' };
  const a = buildAdapters(ctx)[id as AdapterId];
  const mode = a.mode();
  if (mode === 'disabled') return { supplier: id, mode, ok: false, error: id === 'octopart' ? 'needs Nexar client id/secret' : 'disabled in settings' };
  try {
    const r = await withTimeout(a.test(), 15000, 'test timed out');
    if (r.ok) { clearCooldown(ctx.db, id); markSuccess(ctx.db, id); } else markError(ctx.db, id, r.error ?? 'test failed');
    return { supplier: id, mode, ...r };
  } catch (e) {
    markError(ctx.db, id, (e as Error).message);
    return { supplier: id, mode, ok: false, error: (e as Error).message };
  }
}

/* ---------- lookup ---------- */

export type LookupEvent =
  | { event: 'detected'; data: LookupResponse['detected'] & { kind: string; mpn?: string | null; quantity?: number | null; shortCode?: string } }
  | { event: 'card'; data: LookupCard }
  | { event: 'error'; data: { supplier: AdapterId; error: string } }
  | { event: 'done'; data: LookupResponse };

interface Task { adapter: SupplierAdapter; kind: 'pn' | 'mpn' | 'keyword'; value: string }

function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(msg)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

/** Plan which adapters run with which query. */
export function planTasks(det: Detected, adapters: Adapters, active: AdapterId[]): Task[] {
  const tasks: Task[] = [];
  const add = (id: AdapterId, kind: Task['kind'], value: string) => { if (active.includes(id) && value && !tasks.some((t) => t.adapter.id === id)) tasks.push({ adapter: adapters[id], kind, value }); };
  switch (det.kind) {
    case 'inventory-url': return [];
    case 'ecia-2d':
      if (det.supplier) add(det.supplier, 'pn', det.value);
      if (det.mpn) for (const id of active) add(id, 'mpn', det.mpn);
      else if (!det.supplier) for (const id of active) add(id, 'mpn', det.value);
      return tasks;
    case 'supplier-pn':
    case 'url':
      if (det.supplier) add(det.supplier, 'pn', det.value);
      else for (const id of active) add(id, 'keyword', det.value);
      // RS blocks automated access (Akamai); Octopart/Nexar indexes RS stock numbers as seller SKUs,
      // so an RS number always also goes to Octopart as a keyword search.
      if (det.supplier === 'rs') add('octopart', 'keyword', det.value);
      return tasks;
    case 'mpn':
      for (const id of active) add(id, 'mpn', det.value);
      return tasks;
    case 'ean':
    case 'keyword':
    default:
      for (const id of active) add(id, 'keyword', det.value);
      return tasks;
  }
}

async function runTask(ctx: Ctx, t: Task): Promise<NormalizedPart[]> {
  const p = t.kind === 'keyword' ? t.adapter.searchByKeyword(t.value) : t.adapter.searchByPartNumber(t.value);
  const parts = await withTimeout(p, PER_ADAPTER_TIMEOUT_MS, `${t.adapter.id} timed out after ${PER_ADAPTER_TIMEOUT_MS / 1000}s`);
  // a blocked fetch inside the adapter soft-fails to [] and sets a cooldown; that is not a success
  if (!cooldownUntil(ctx.db, t.adapter.id)) markSuccess(ctx.db, t.adapter.id);
  for (const part of parts) {
    part.imageUrl = proxiedImageUrl(ctx, part.imageUrl, part.supplier);
    if (part.score === 0) part.score = 0.3;
  }
  return parts;
}

function attachClassification(ctx: Ctx, card: LookupCard, override?: ClassifyResult | null): void {
  const base = classifyPart(cardForClassification(card));
  const res = override && override.categoryCode && (override.confidence > base.confidence || !base.categoryCode) ? { ...override, params: { ...base.params, ...override.params }, package: override.package ?? base.package } : base;
  const cat = res.categoryCode ? getCategoryByCode(ctx.db, res.categoryCode) : null;
  card.classified = { ...res, categoryId: cat?.id ?? null, categoryPath: cat?.path ?? null };
}

export interface LookupOpts extends BuildOpts { adapters?: Adapters; llm?: boolean }

export async function* lookupStream(ctx: Ctx, query: string, hint?: string | null, opts: LookupOpts = {}): AsyncGenerator<LookupEvent> {
  const t0 = Date.now();
  const det = detect(query, hint);
  yield { event: 'detected', data: { kind: det.kind, supplier: det.supplier, value: det.value, mpn: det.mpn ?? undefined, quantity: det.quantity ?? undefined, shortCode: det.shortCode } };

  const adapters = opts.adapters ?? buildAdapters(ctx, opts);
  const errors: LookupResponse['errors'] = [];
  const active: AdapterId[] = [];
  for (const id of ADAPTER_IDS) {
    const a = adapters[id];
    if (a.mode() === 'disabled') continue;
    const cd = cooldownUntil(ctx.db, id);
    if (cd) { const err = { supplier: id, error: `cooling down until ${cd}` }; errors.push(err); yield { event: 'error', data: err }; continue; }
    active.push(id);
  }

  const tasks = planTasks(det, adapters, active);
  const allParts: NormalizedPart[] = [];
  const emitted = new Map<string, string>(); // key → signature
  const deadline = t0 + OVERALL_TIMEOUT_MS;

  // channel of settled tasks
  type Settled = { task: Task; parts?: NormalizedPart[]; error?: string };
  const queue: Settled[] = [];
  let pending = 0; let wake: (() => void) | null = null;
  const notify = () => { if (wake) { const w = wake; wake = null; w(); } };
  const launch = (t: Task) => {
    pending++;
    runTask(ctx, t).then((parts) => queue.push({ task: t, parts }), (e: Error) => queue.push({ task: t, error: e instanceof AdapterUnavailable ? `unavailable: ${e.message}` : e.message })).finally(() => { pending--; notify(); });
  };
  for (const t of tasks) launch(t);

  let secondPhase = det.kind !== 'ecia-2d' && det.kind !== 'mpn' && det.kind !== 'keyword' && !!det.supplier;
  const emitCards = function* (): Generator<LookupEvent> {
    for (const card of mergeParts(allParts)) {
      const sig = card.parts.map((p) => `${p.supplier}:${p.supplierPartNumber}:${p.score}`).join(',') + (card.classified ? `|${card.classified.categoryCode}:${card.classified.via}` : '');
      if (emitted.get(card.key) !== sig) { emitted.set(card.key, sig); attachClassification(ctx, card); yield { event: 'card', data: card }; }
    }
  };

  while (pending > 0 || queue.length) {
    if (!queue.length) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await new Promise<void>((r) => { wake = r; setTimeout(r, remaining); });
      continue;
    }
    const s = queue.shift()!;
    if (s.error) {
      if (!s.error.startsWith('unavailable')) markError(ctx.db, s.task.adapter.id, s.error);
      const err = { supplier: s.task.adapter.id, error: s.error };
      errors.push(err);
      yield { event: 'error', data: err };
      continue;
    }
    allParts.push(...(s.parts ?? []));
    // the adapter answered, but if it got blocked on the way it has just entered cooldown: say so
    const cd = cooldownUntil(ctx.db, s.task.adapter.id);
    if (cd && !errors.some((e) => e.supplier === s.task.adapter.id)) {
      const err = { supplier: s.task.adapter.id, error: `${getStatusRow(ctx.db, s.task.adapter.id)?.last_error ?? 'blocked'}; cooling down until ${cd}` };
      errors.push(err); yield { event: 'error', data: err };
    }
    // second phase: a supplier PN lookup revealed an MPN → ask the other suppliers about it
    if (secondPhase && s.parts?.length && s.task.kind === 'pn') {
      secondPhase = false;
      const mpn = s.parts.find((p) => p.mpn)?.mpn;
      if (mpn && deadline - Date.now() > 2500) for (const id of active) if (id !== s.task.adapter.id && !tasks.some((t) => t.adapter.id === id)) { const t: Task = { adapter: adapters[id], kind: 'mpn', value: mpn }; tasks.push(t); launch(t); }
    }
    yield* emitCards();
  }
  if (pending > 0) for (const t of tasks) { /* unfinished tasks after the overall deadline */
    if (!queue.some((q) => q.task === t) && !allParts.some((p) => p.supplier === t.adapter.id) && !errors.some((e) => e.supplier === t.adapter.id)) {
      const err = { supplier: t.adapter.id, error: `no answer within ${OVERALL_TIMEOUT_MS / 1000}s` };
      errors.push(err); yield { event: 'error', data: err };
    }
  }

  let cards = mergeParts(allParts);
  for (const c of cards) attachClassification(ctx, c);

  // LLM fallback for low-confidence top cards
  const useLlm = (opts.llm ?? true) && getBool(ctx, 'ai_classify_fallback') && hasAnyAiKey(ctx);
  if (useLlm) {
    const cats = listCategories(ctx.db);
    const targets = cards.filter((c) => (c.classified?.confidence ?? 0) < 0.6).slice(0, 3);
    const results = await Promise.allSettled(targets.map((c) => withTimeout(classifyWithLlm(ctx, cardForClassification(c), cats), CLASSIFY_LLM_TIMEOUT_MS, 'llm classify timed out')));
    results.forEach((r, i) => { if (r.status === 'fulfilled' && r.value) { attachClassification(ctx, targets[i], r.value); } else if (r.status === 'rejected') ctx.log.warn({ err: r.reason?.message }, 'llm classify failed'); });
    for (const c of targets) { emitted.delete(c.key); }
    for (const card of cards) {
      const sig = card.parts.map((p) => `${p.supplier}:${p.supplierPartNumber}:${p.score}`).join(',') + (card.classified ? `|${card.classified.categoryCode}:${card.classified.via}` : '');
      if (emitted.get(card.key) !== sig) { emitted.set(card.key, sig); yield { event: 'card', data: card }; }
    }
  }

  const hints = cards[0] ? [cards[0].manufacturer ?? '', cards[0].mpn && cards[0].mpn !== query ? cards[0].mpn : ''] : [];
  const response: LookupResponse = {
    query,
    detected: { kind: det.kind, supplier: det.supplier, value: det.value },
    cards,
    errors,
    googleUrl: googleSearchUrl(query, det, hints.filter(Boolean)),
    supplierUrl: supplierSearchUrl(det),
    took_ms: Date.now() - t0,
  };
  yield { event: 'done', data: response };
}

export async function lookup(ctx: Ctx, query: string, hint?: string | null, opts: LookupOpts = {}): Promise<LookupResponse> {
  let done: LookupResponse | null = null;
  for await (const ev of lookupStream(ctx, query, hint, opts)) if (ev.event === 'done') done = ev.data;
  return done!;
}

/** Rules classifier + LLM fallback for a single part (POST /api/classify). */
export async function classifyPartFull(ctx: Ctx, part: NormalizedPart, opts: { llm?: boolean } = {}): Promise<ClassifyResult> {
  const base = classifyPart(part);
  let res: ClassifyResult = base;
  if ((opts.llm ?? true) && base.confidence < 0.6 && getBool(ctx, 'ai_classify_fallback') && hasAnyAiKey(ctx)) {
    try {
      const llm = await withTimeout(classifyWithLlm(ctx, part), CLASSIFY_LLM_TIMEOUT_MS, 'llm classify timed out');
      if (llm?.categoryCode && (llm.confidence > base.confidence || !base.categoryCode)) res = { ...llm, params: { ...base.params, ...llm.params }, package: llm.package ?? base.package };
    } catch (e) { ctx.log.warn({ err: (e as Error).message }, 'llm classify failed'); }
  }
  const cat = res.categoryCode ? getCategoryByCode(ctx.db, res.categoryCode) : null;
  return { ...res, categoryId: cat?.id ?? null, categoryPath: cat?.path ?? null };
}

/* ---------- item refresh ---------- */

export async function refreshItemSuppliers(ctx: Ctx, itemId: string, opts: LookupOpts = {}): Promise<ItemSupplier[] | null> {
  const item = getItem(ctx.db, itemId);
  if (!item) return null;
  const adapters = opts.adapters ?? buildAdapters(ctx, { ...opts, fresh: true });
  const existing = itemSuppliers(ctx.db, itemId);
  const upsert = (p: NormalizedPart) => upsertItemSupplier(ctx.db, itemId, {
    supplier: p.supplier, supplier_part_number: p.supplierPartNumber || null, url: p.productUrl, unit_price: p.unitPrice, currency: p.currency,
    price_qty: p.priceBreaks?.[0]?.qty ?? p.qtyPerPack ?? null, stock_hint: p.stock !== null && p.stock !== undefined ? String(p.stock) : null,
    raw: { mpn: p.mpn, manufacturer: p.manufacturer, description: p.description, priceBreaks: p.priceBreaks ?? [], packaging: p.packaging, imageUrl: p.imageUrl, datasheetUrl: p.datasheetUrl },
  });
  let refreshed = 0;
  for (const s of existing) {
    const id = s.supplier as AdapterId;
    if (!ADAPTER_IDS.includes(id) || !s.supplier_part_number) continue;
    const a = adapters[id];
    if (a.mode() === 'disabled' || cooldownUntil(ctx.db, id)) continue;
    try {
      const parts = await withTimeout(a.searchByPartNumber(s.supplier_part_number), PER_ADAPTER_TIMEOUT_MS, 'timed out');
      const hit = parts.find((p) => p.supplierPartNumber.replace(/\W/g, '').toLowerCase() === s.supplier_part_number!.replace(/\W/g, '').toLowerCase()) ?? parts[0];
      if (hit) { upsert(hit); refreshed++; markSuccess(ctx.db, id); }
    } catch (e) { markError(ctx.db, id, (e as Error).message); }
  }
  if (item.mpn && refreshed === 0) {
    const res = await lookup(ctx, item.mpn, null, { ...opts, adapters, llm: false });
    const mpnNorm = item.mpn.replace(/\W/g, '').toLowerCase();
    for (const c of res.cards) for (const p of c.parts) if ((p.mpn ?? '').replace(/\W/g, '').toLowerCase() === mpnNorm) upsert(p);
  }
  return itemSuppliers(ctx.db, itemId);
}
