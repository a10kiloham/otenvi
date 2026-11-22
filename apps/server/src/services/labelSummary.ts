/**
 * The contents text under the name on a container label, written by the AI from what is in the
 * container and rewritten whenever that changes. One model call returns two lengths, `long` for the
 * portrait 4x6 and `short` for the 3x3 / landscape 4x6, so switching label size needs no further
 * round-trip. The text is a comma-separated list of things and themes, which the label engine flows
 * over as many rows as the size allows (and trims with "+N" if it ever runs out).
 *
 * The text is organised by theme. `contentThemes` reads the themes from the categories of the things
 * inside (a group's name where two or more of its categories are present, the main theme where more
 * than half of the contents share one) and the model is told to lead with them: "Fasteners: M3 to M6
 * socket screws, nyloc nuts, washers".
 *
 * A stored summary is used only while its fingerprint matches the container's current contents;
 * otherwise the label falls back to the plain list (hints, child containers, category groups) until
 * the sweeper has rewritten it. The sweeper waits for contents to stay unchanged for a short while, so
 * a run of "Save and New" costs one call.
 */
import { createHash } from 'node:crypto';
import type { Container, LabelSize } from '@inventory/shared';
import type { Ctx } from '../context.js';
import { all, one, run } from '../db/index.js';
import { nowIso } from '../lib/time.js';
import { getContainer, containerSubtreeIds, plainItemName } from './containers.js';
import { themesOfContainers, type ContentThemes } from './contentThemes.js';
import { hasAnyAiKey, resolveProvider, runCompletion } from '../ai/index.js';
import { extractJsonObject, asString } from '../ai/json.js';

/** Character budgets, measured against the label engine at its smallest contents row height. */
export const SUMMARY_BUDGET = { long: 480, short: 300 } as const;
export type SummaryVariant = keyof typeof SUMMARY_BUDGET;

export interface LabelSummary { container_id: string; hash: string; long_text: string; short_text: string; provider: string | null; model: string | null; generated_at: string }
interface Snapshot { hash: string; empty: boolean; lines: string[]; children: string[]; hint: string; themes: ContentThemes }

/** Part of the fingerprint: raise it when the instructions change, so every label text is written again. */
const SUMMARY_VERSION = 2;

/** Which stored text a label size uses: the long one only on a portrait label of 4x6 or more. */
export function variantForSize(size: Pick<LabelSize, 'width_in' | 'height_in' | 'orientation'>): SummaryVariant {
  return size.orientation !== 'landscape' && size.width_in * size.height_in >= 20 ? 'long' : 'short';
}

/** What is in the container (its whole subtree) and a fingerprint of it. */
export function contentsSnapshot(ctx: Ctx, c: Container): Snapshot {
  const ids = containerSubtreeIds(ctx.db, c.id);
  const ph = ids.map(() => '?').join(',');
  const items = all<{ name: string; quantity: number; path: string | null }>(ctx.db, `SELECT i.name, i.quantity, cat.path FROM items i LEFT JOIN categories cat ON cat.id = i.category_id WHERE i.container_id IN (${ph}) AND i.status != 'archived' ORDER BY i.name, i.id`, ...ids);
  const children = all<{ name: string }>(ctx.db, 'SELECT name FROM containers WHERE parent_id = ? ORDER BY sort_order, name', c.id).map((r) => r.name);
  const hint = (c.content_hint ?? '').trim();
  const lines = items.map((i) => `${plainItemName(i.name)}${i.quantity > 1 ? ` x${i.quantity}` : ''}${i.path ? ` [${i.path}]` : ''}`);
  const hash = createHash('sha1').update(JSON.stringify([SUMMARY_VERSION, c.name, hint, children, lines])).digest('hex');
  return { hash, empty: !items.length && !children.length && !hint, lines, children, hint, themes: themesOfContainers(ctx.db, ids, plainItemName) };
}

export function storedSummary(ctx: Ctx, containerId: string): LabelSummary | null {
  return one<LabelSummary>(ctx.db, 'SELECT * FROM label_summaries WHERE container_id = ?', containerId) ?? null;
}

/** The stored text for this label size, only when it was written for the container's current contents. */
export function freshSummaryText(ctx: Ctx, c: Container, variant: SummaryVariant): string | null {
  const row = storedSummary(ctx, c.id);
  if (!row || row.hash !== contentsSnapshot(ctx, c).hash) return null;
  return (variant === 'long' ? row.long_text : row.short_text) || null;
}

/** "a, b, c" → terms; whitespace tidied, empties and case-insensitive duplicates dropped. */
export function summaryTerms(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of text.split(/\s*[,;\n]\s*/).map((x) => x.replace(/\s+/g, ' ').trim().replace(/[.]+$/, '').trim())) {
    const k = t.toLowerCase();
    if (!t || seen.has(k)) continue;
    seen.add(k); out.push(t);
  }
  return out;
}

/** Keep whole terms from the front until the budget is used up. */
export function fitToBudget(text: string, budget: number): string {
  const out: string[] = [];
  let n = 0;
  for (const t of summaryTerms(text)) {
    const add = t.length + (out.length ? 2 : 0);
    if (n + add > budget) { if (!out.length) out.push(t.slice(0, budget)); break; }
    out.push(t); n += add;
  }
  return out.join(', ');
}

const SYSTEM = `You write the contents text printed on a storage container's label in a home office and workshop, so someone can tell from across the room what is inside. You are given the container's name, everything recorded in it, and the themes those things fall into in the owner's own category list.

Write a comma-separated list of terms, organised by theme:
- When a main theme is given, most of the contents share it: begin with that theme's name and a colon, then the terms that tell its contents apart (kinds, sizes, values, brands), for example "Fasteners: M3 to M6 socket screws, nyloc nuts, washers".
- Then the other themes, largest first. Write a theme's name and a colon before its things when it covers several; a theme of one or two things is just those things.
- Use the theme names exactly as given and do not replace them with words of your own. A theme is one category, or, where two or more categories of the same group are in the container, that group: never list those categories as separate themes.
- Things that belong to no theme come last, by name.
- If a theme only repeats the container's name or the owner's note, leave the theme word out and go straight to what tells the contents apart.

Inside a theme, group similar items into one term ("M3 to M6 screws", "USB cables", "drill bits 1 to 10 mm") instead of listing each, and keep distinctive single items by name ("Makita drill", "label printer"). Build the terms from the owner's own words in the item names and note, and always keep brand names, model names and other distinctive words the owner typed (\"Hue\", \"Makita\", \"IKEA\"), because that is what they will look for. Never write filler such as \"miscellaneous\", \"uncategorised\", \"other items\", \"various\" or \"assorted\"; name the things instead. An item called \"Zipper bag of X\" is a labelled bag: write only X, and where there are several such bags put them together as one run (\"bags of X, Y, Z\"). Use plain short terms, no sentences, no quantities unless they are the point, no category paths, no brackets, no trailing full stop, and do not repeat the container's name. Do not invent anything that is not in the list.

Return two versions in one JSON object:
- "long": for a 4x6 inch label. Use as much of the budget as the contents justify, up to ${SUMMARY_BUDGET.long} characters. A container with few things gets a short text; never pad.
- "short": for a 3x3 inch label, up to ${SUMMARY_BUDGET.short} characters. It must stand on its own: the same themes with fewer terms under each, not the long text cut off.

Respond with ONLY this JSON object, no prose or fences:
{"long": "Theme: term, term, term", "short": "Theme: term, term"}`;

/** The themes as the model is given them: the main one marked, each with its categories and how many things. */
export function themesText(t: ContentThemes): string | null {
  if (!t.themes.length) return null;
  const line = (th: ContentThemes['themes'][number]) => `- ${th === t.main ? 'MAIN THEME: ' : ''}${th.label} (${th.count} of ${t.total} things)${th.parts.length ? `, made up of ${th.parts.map((p) => `${p.label} ${p.count}`).join(', ')}` : ''}`;
  return [`Themes, from the owner's categories:`, ...t.themes.map(line), t.loose.length ? `- in no theme: ${t.loose.length} thing${t.loose.length === 1 ? '' : 's'}` : null].filter(Boolean).join('\n');
}

function userText(c: Container, s: Snapshot): string {
  const lines = s.lines.slice(0, 400);
  return [
    `Container: "${c.name}" (${c.kind})`,
    s.hint ? `Owner's note about the contents: ${s.hint}` : null,
    s.children.length ? `Containers inside it: ${s.children.join(', ')}` : null,
    themesText(s.themes),
    lines.length ? `Items inside (${s.lines.length}${s.lines.length > lines.length ? `, first ${lines.length} shown` : ''}), as "name xQuantity [category]":\n${lines.join('\n')}` : 'No items are recorded directly.',
    'Return the JSON only.',
  ].filter(Boolean).join('\n');
}

/**
 * Write (or rewrite) the summary for the container's current contents. Returns null without a call when
 * no AI key is configured or the container is empty (an empty container's stored summary is dropped).
 */
export async function generateLabelSummary(ctx: Ctx, containerId: string): Promise<LabelSummary | null> {
  const c = getContainer(ctx.db, containerId);
  if (!c) return null;
  const snap = contentsSnapshot(ctx, c);
  if (snap.empty) { run(ctx.db, 'DELETE FROM label_summaries WHERE container_id = ?', c.id); return null; }
  if (!hasAnyAiKey(ctx)) return null;
  const { provider, apiKey, model } = resolveProvider(ctx, null);
  const res = await runCompletion(ctx, provider, { apiKey, model, system: SYSTEM, text: userText(c, snap), maxTokens: 1500, effort: 'low' }, 'classify');
  const j = extractJsonObject(res.result.text);
  const long = fitToBudget(asString(j?.long ?? j?.long_text) ?? '', SUMMARY_BUDGET.long);
  const short = fitToBudget(asString(j?.short ?? j?.short_text) ?? long, SUMMARY_BUDGET.short);
  if (!long && !short) throw new Error('the model returned no summary text');
  const row: LabelSummary = { container_id: c.id, hash: snap.hash, long_text: long || short, short_text: short || fitToBudget(long, SUMMARY_BUDGET.short), provider, model: res.model, generated_at: nowIso() };
  run(ctx.db, `INSERT INTO label_summaries (container_id, hash, long_text, short_text, provider, model, generated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(container_id) DO UPDATE SET hash = excluded.hash, long_text = excluded.long_text, short_text = excluded.short_text, provider = excluded.provider, model = excluded.model, generated_at = excluded.generated_at`,
    row.container_id, row.hash, row.long_text, row.short_text, row.provider, row.model, row.generated_at);
  // the label changed: move updated_at so open pages re-render their preview
  run(ctx.db, 'UPDATE containers SET updated_at = ? WHERE id = ?', row.generated_at, c.id);
  return row;
}

/** Containers whose stored summary does not match their contents (or that have contents and no summary). */
export function staleContainers(ctx: Ctx): Array<{ id: string; hash: string }> {
  const stored = new Map(all<{ container_id: string; hash: string }>(ctx.db, 'SELECT container_id, hash FROM label_summaries').map((r) => [r.container_id, r.hash]));
  const out: Array<{ id: string; hash: string }> = [];
  for (const row of all<{ id: string }>(ctx.db, 'SELECT id FROM containers WHERE kind NOT IN (SELECT id FROM container_kinds WHERE has_label = 0)')) { // places have no label to write for
    const c = getContainer(ctx.db, row.id);
    if (!c) continue;
    const snap = contentsSnapshot(ctx, c);
    if (snap.empty) { if (stored.has(c.id)) run(ctx.db, 'DELETE FROM label_summaries WHERE container_id = ?', c.id); continue; }
    if (stored.get(c.id) !== snap.hash) out.push({ id: c.id, hash: snap.hash });
  }
  return out;
}

export interface SweepState { firstSeen: Map<string, { hash: string; at: number }>; failed: Map<string, { hash: string; until: number }>; running: boolean }
export const newSweepState = (): SweepState => ({ firstSeen: new Map(), failed: new Map(), running: false });

/**
 * One pass: rewrite summaries for containers whose contents changed and then stayed unchanged for
 * `settleMs`. At most `max` model calls per pass; a failure backs that contents state off for `retryMs`.
 */
export async function sweepLabelSummaries(ctx: Ctx, state: SweepState, opts: { settleMs?: number; max?: number; retryMs?: number; now?: number } = {}): Promise<string[]> {
  if (state.running || !hasAnyAiKey(ctx)) return [];
  state.running = true;
  const done: string[] = [];
  try {
    const now = opts.now ?? Date.now();
    const stale = staleContainers(ctx);
    const staleIds = new Set(stale.map((s) => s.id));
    for (const id of [...state.firstSeen.keys()]) if (!staleIds.has(id)) state.firstSeen.delete(id);
    for (const s of stale) {
      const seen = state.firstSeen.get(s.id);
      if (!seen || seen.hash !== s.hash) { state.firstSeen.set(s.id, { hash: s.hash, at: now }); if ((opts.settleMs ?? 20_000) > 0) continue; }
      else if (now - seen.at < (opts.settleMs ?? 20_000)) continue;
      const f = state.failed.get(s.id);
      if (f && f.hash === s.hash && now < f.until) continue;
      if (done.length >= (opts.max ?? 3)) break;
      try { if (await generateLabelSummary(ctx, s.id)) done.push(s.id); state.failed.delete(s.id); }
      catch (e) { state.failed.set(s.id, { hash: s.hash, until: now + (opts.retryMs ?? 600_000) }); ctx.log.warn({ err: (e as Error).message, container: s.id }, 'label summary failed'); }
    }
  } finally { state.running = false; }
  return done;
}

/** Background sweeper for the running server (not started in tests). Returns a stop function. */
export function startLabelSummarySweeper(ctx: Ctx, everyMs = 10_000): () => void {
  const state = newSweepState();
  const timer = setInterval(() => { void sweepLabelSummaries(ctx, state).catch((e) => ctx.log.warn({ err: (e as Error).message }, 'label summary sweep failed')); }, everyMs);
  timer.unref?.();
  return () => clearInterval(timer);
}
