/**
 * Label fields, size resolution and ZPL/SVG/PNG rendering for items and containers.
 * All rendering goes through @inventory/zpl; this module only gathers data.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { buildLabel, emitZpl, lintZpl, renderSvg, testSheet, type BuildOptions, type BuiltLabel, type EmitOptions } from '@inventory/zpl';
import { displayCode, primaryValue, qrUrl, secondaryValues } from '@inventory/shared';
import type { Container, Item, LabelFields, LabelSize, Printer } from '@inventory/shared';
import type { Ctx } from '../context.js';
import { all, one } from '../db/index.js';
import { HttpError, badRequest, notFound } from '../lib/errors.js';
import { today } from '../lib/time.js';
import { getItem, hydrateItem } from './items.js';
import { containerCrumbs, containerSubtreeIds, containerSummary, getContainer } from './containers.js';
import { themeLines, themesOfContainers } from './contentThemes.js';
import { effectiveCategoryMeta, effectiveSchema, itemSchema } from './categories.js';
import { getLabelSize } from './labelSizes.js';
import { getBool, getSetting } from './settings.js';

import { freshSummaryText, summaryTerms, variantForSize, type SummaryVariant } from './labelSummary.js';
export type LabelKind = 'item' | 'container';

export function parseKind(k: string): LabelKind {
  if (k === 'item' || k === 'items') return 'item';
  if (k === 'container' || k === 'containers') return 'container';
  throw badRequest(`kind must be item or container, got ${k}`);
}

function publicUrl(ctx: Ctx): string {
  return (getSetting(ctx, 'public_url') || ctx.config.publicUrl).replace(/\/+$/, '');
}

function fmtQty(q: number, unit: string | null | undefined): string {
  const n = Number.isFinite(q) ? parseFloat(q.toFixed(3)).toString() : String(q);
  const u = (unit ?? 'pcs').trim();
  return !u || u === 'pcs' || u === 'pc' || u === 'piece' || u === 'pieces' ? `×${n}` : `${n} ${u}`;
}

function firstLine(s: string | null | undefined): string {
  return (s ?? '').split(/\r?\n|;/).map((t) => t.trim()).find(Boolean) ?? '';
}

function common(ctx: Ctx, kind: LabelKind, shortCode: string): Pick<LabelFields, 'kind' | 'short_code' | 'qr_url' | 'printed_date' | 'header_text' | 'owner_initials'> {
  // header text / initials are optional chrome, off unless `label_show_header` is on
  const showHeader = getBool(ctx, 'label_show_header');
  return {
    kind,
    short_code: displayCode(kind, shortCode),
    qr_url: qrUrl(publicUrl(ctx), shortCode),
    printed_date: today(),
    header_text: showHeader ? (getSetting(ctx, 'label_header_text') ?? '') : '',
    owner_initials: showHeader ? (getSetting(ctx, 'label_owner_initials') ?? '') : '',
  };
}

/** Items get labels only when the `item_labels_enabled` setting is on (default off: labels go on containers). */
export function itemLabelsEnabled(ctx: Ctx): boolean {
  return getBool(ctx, 'item_labels_enabled');
}

export function itemLabelFields(ctx: Ctx, item: Item): LabelFields {
  const it = hydrateItem(ctx.db, item, { suppliers: false });
  const meta = effectiveCategoryMeta(ctx.db, it.category_id, it.params);
  const schema = itemSchema(ctx.db, it.category_id, it.params);
  const nctx = { schema, params: it.params ?? {}, package: it.package, mpn: it.mpn, manufacturer: it.manufacturer, noun: meta.noun, categoryName: meta.leaf?.name };
  const primary = (it.primary_value && it.primary_value.trim()) || primaryValue(nctx) || it.name;
  const l2 = secondaryValues(nctx, 2);
  const l3 = secondaryValues(nctx, 3);
  return {
    ...common(ctx, 'item', it.short_code),
    name: it.name,
    primary_value: primary,
    line2: l2.join(' · '),
    line3: l3.join(' · '),
    category_code: it.category_code ?? meta.code ?? '',
    category_name: meta.leaf?.name ?? '',
    package: it.package ?? (typeof it.params?.package === 'string' ? it.params.package : '') ?? '',
    qty: fmtQty(it.quantity, it.quantity_unit),
    mpn: it.mpn ?? '',
    manufacturer: it.manufacturer ?? '',
    parent_path: '',
    zone_code: '',
    contents: [],
    label_style: (meta.label_style as LabelFields['label_style']) || 'solid',
    pictogram: meta.pictogram,
    params: it.params ?? {},
    container_kind: '',
  };
}

export function containerLabelFields(ctx: Ctx, c: Container, variant: SummaryVariant = 'short'): LabelFields {
  const crumbs = containerCrumbs(ctx.db, c.id).filter((x) => x.id !== c.id);
  let contents: LabelFields['contents'] = [];
  for (const l of (c.content_hint ?? '').split(/\r?\n|;/).map((t) => t.trim()).filter((t) => t && t.toLowerCase() !== c.name.trim().toLowerCase())) contents.push({ text: l, qty: '' }); // a note that only repeats the name adds nothing
  const summary = containerSummary(ctx.db, c.id);
  // children by item count (the label shows "Bag 1 · Bag 2 · Bag 3"), then what is inside: the names the user typed, category groups for auto-named items
  for (const ch of [...summary.children].sort((a, b) => b.item_count - a.item_count)) contents.push({ text: ch.name, qty: String(ch.item_count), isChild: true });
  // what the things inside have in common comes first ("Fasteners", "Lighting"), then the things themselves.
  // No count on these lines: the label lists lines without a count ahead of everything else, which is where a theme belongs.
  // (not a theme that only repeats the name, the note, a container inside or a line that follows anyway)
  const said = [c.name, ...contents.map((x) => x.text), ...summary.groups.map((g) => g.label)];
  for (const th of themeLines(themesOfContainers(ctx.db, containerSubtreeIds(ctx.db, c.id)), { skip: said })) contents.push({ text: th.text, qty: '' });
  for (const g of summary.groups) contents.push({ text: g.label + (g.packages.length ? ' ' + g.packages.slice(0, 2).join('/') : ''), qty: g.count > 1 ? String(g.count) : '' });
  void firstLine;
  // the AI-written contents text for this label size replaces the plain list while it matches the current contents
  const written = freshSummaryText(ctx, c, variant);
  if (written) contents = summaryTerms(written).map((text) => ({ text, qty: '' }));
  const ids = [...c.path_ids, c.id];
  const zoneRows = ids.length ? all<{ id: string; kind: string; zone_code: string | null }>(ctx.db, `SELECT id, kind, zone_code FROM containers WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids) : [];
  const byId = new Map(zoneRows.map((r) => [r.id, r]));
  const zone_cells = ids.map((i) => byId.get(i)).filter((r): r is { id: string; kind: string; zone_code: string } => !!r && !!r.zone_code).map((r) => ({ label: r.kind, code: r.zone_code }));
  return {
    ...common(ctx, 'container', c.short_code),
    name: c.name,
    primary_value: c.name,
    line2: '',
    line3: '',
    category_code: '',
    category_name: '',
    package: '',
    qty: String(summary.subtree_item_count),
    mpn: '',
    manufacturer: '',
    parent_path: crumbs.map((x) => x.name).join(' > '),
    zone_code: c.zone_code ?? '',
    contents,
    label_style: 'solid',
    pictogram: null,
    params: {},
    container_kind: c.kind,
    zone_cells,
  };
}

export function labelFieldsFor(ctx: Ctx, kind: LabelKind, id: string, sizeId?: string): LabelFields {
  const size = resolveSize(ctx, kind, id, sizeId);
  const f = kind === 'item' ? itemLabelFields(ctx, mustItem(ctx, id)) : containerLabelFields(ctx, mustContainer(ctx, id), variantForSize(size));
  f.size_name = size.name;
  return f;
}

function mustItem(ctx: Ctx, id: string): Item {
  const it = getItem(ctx.db, id) ?? (one(ctx.db, 'SELECT * FROM items WHERE short_code = ?', id) ? getItem(ctx.db, one<any>(ctx.db, 'SELECT id FROM items WHERE short_code = ?', id).id) : null);
  if (!it) throw notFound('Item not found');
  return it;
}
function mustContainer(ctx: Ctx, id: string): Container {
  const c = getContainer(ctx.db, id) ?? (one(ctx.db, 'SELECT * FROM containers WHERE short_code = ?', id) ? getContainer(ctx.db, one<any>(ctx.db, 'SELECT id FROM containers WHERE short_code = ?', id).id) : null);
  if (!c) throw notFound('Container not found');
  return c;
}

/**
 * explicit → container label_size_id → kind default → 3x3 (containers);
 * explicit → `default_item_label_size_id` setting → 1x1 (items).
 */
export function resolveSize(ctx: Ctx, kind: LabelKind, id: string, sizeId?: string | null): LabelSize {
  if (sizeId) {
    const s = getLabelSize(ctx.db, sizeId);
    if (!s) throw badRequest(`Unknown label size ${sizeId}`);
    return s;
  }
  if (kind === 'container') {
    const c = mustContainer(ctx, id);
    if (c.label_size_id) { const s = getLabelSize(ctx.db, c.label_size_id); if (s) return s; }
    const k = one<{ default_label_size_id: string | null }>(ctx.db, 'SELECT default_label_size_id FROM container_kinds WHERE id = ? OR name = ?', c.kind, c.kind);
    if (k?.default_label_size_id) { const s = getLabelSize(ctx.db, k.default_label_size_id); if (s) return s; }
    const s3 = getLabelSize(ctx.db, 'ls_3x3');
    if (s3) return s3;
  } else {
    const def = getSetting(ctx, 'default_item_label_size_id');
    if (def) { const s = getLabelSize(ctx.db, def); if (s) return s; }
  }
  const s = getLabelSize(ctx.db, 'ls_1x1');
  if (!s) throw new HttpError(500, 'No label sizes configured', 'no_label_sizes');
  return s;
}

export function emitOptionsFor(printer?: Printer | null, extra: EmitOptions = {}): EmitOptions {
  return { darkness: printer?.darkness ?? 20, speed: printer?.print_speed_ips ?? 3, asciiSafe: !!printer?.ascii_safe, ...extra };
}

export interface BuiltFor extends BuiltLabel { fields: LabelFields; labelSize: LabelSize }

export function buildZplFor(ctx: Ctx, kind: LabelKind, id: string, sizeId?: string | null, printer?: Printer | null, opts: BuildOptions = {}): BuiltFor {
  const labelSize = resolveSize(ctx, kind, id, sizeId);
  const fields = labelFieldsFor(ctx, kind, id, labelSize.id);
  const built = buildLabel(fields, { w: labelSize.width_dots, h: labelSize.height_dots, variant: labelSize.variant, orientation: labelSize.orientation ?? 'portrait' }, { ...emitOptionsFor(printer), ...opts });
  if (built.problems.length) ctx.log.warn({ kind, id, size: labelSize.name, problems: built.problems }, 'label geometry problems');
  return { ...built, fields, labelSize };
}

export function labelSvgFor(ctx: Ctx, kind: LabelKind, id: string, sizeId?: string | null, grid = false): string {
  const b = buildZplFor(ctx, kind, id, sizeId);
  return renderSvg(b.primitives, b.size, { grid });
}

export function testSheetZpl(ctx: Ctx, size: LabelSize, printer?: Printer | null): string {
  const prims = testSheet({ w: size.width_dots, h: size.height_dots }, { name: size.name, date: today(), url: qrUrl(publicUrl(ctx), 'TEST1') });
  return emitZpl(prims, { w: size.width_dots, h: size.height_dots }, emitOptionsFor(printer));
}

/** Lint ZPL before it leaves the server; throws 400 on failure. */
export function assertZplOk(zpl: string, size?: LabelSize, opts: { minQrMag?: number } = {}): void {
  const r = lintZpl(zpl, { size: size ? { w: size.width_dots, h: size.height_dots } : undefined, ...opts });
  if (!r.ok) throw badRequest('ZPL failed lint: ' + r.errors.join('; '), { errors: r.errors });
}

/* ---------- Labelary PNG preview with cache ---------- */

export const LABELARY_BASE = 'https://api.labelary.com/v1/printers/12dpmm/labels';

function previewPath(ctx: Ctx, kind: LabelKind, id: string, size: LabelSize, zpl: string): string {
  const hash = crypto.createHash('sha1').update(zpl).digest('hex').slice(0, 12);
  return path.join(ctx.config.dataDir, 'previews', `${kind}-${id}-${size.name.replace(/[^\w.-]/g, '_')}-${hash}.png`);
}

export async function labelaryPng(zpl: string, widthIn: number, heightIn: number, timeoutMs = 15000): Promise<Buffer> {
  const fmt = (n: number) => parseFloat(n.toFixed(3)).toString();
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${LABELARY_BASE}/${fmt(widthIn)}x${fmt(heightIn)}/0/`, { method: 'POST', headers: { Accept: 'image/png', 'Content-Type': 'application/x-www-form-urlencoded' }, body: zpl, signal: ac.signal });
    if (!res.ok) throw new Error(`Labelary ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return Buffer.from(await res.arrayBuffer());
  } finally { clearTimeout(t); }
}

export async function previewPngFor(ctx: Ctx, kind: LabelKind, id: string, sizeId?: string | null): Promise<{ png: Buffer; cached: boolean; zpl: string }> {
  const b = buildZplFor(ctx, kind, id, sizeId);
  if (!getBool(ctx, 'labelary_enabled')) throw new HttpError(503, 'Labelary previews are disabled in Settings', 'preview_unavailable', { zpl: b.zpl });
  const file = previewPath(ctx, kind, id, b.labelSize, b.zpl);
  if (fs.existsSync(file)) return { png: fs.readFileSync(file), cached: true, zpl: b.zpl };
  try {
    const png = await labelaryPng(b.zpl, b.labelSize.width_in, b.labelSize.height_in);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, png);
    // drop stale previews of the same target/size
    const prefix = `${kind}-${id}-${b.labelSize.name.replace(/[^\w.-]/g, '_')}-`;
    for (const f of fs.readdirSync(path.dirname(file))) if (f.startsWith(prefix) && path.join(path.dirname(file), f) !== file) { try { fs.unlinkSync(path.join(path.dirname(file), f)); } catch { /* ignore */ } }
    return { png, cached: false, zpl: b.zpl };
  } catch (err: any) {
    throw new HttpError(503, `Preview unavailable: ${err?.message ?? err}`, 'preview_unavailable', { zpl: b.zpl });
  }
}

/* ---------- CSV ---------- */

export const LABEL_CSV_COLUMNS: Array<keyof LabelFields> = ['kind', 'short_code', 'qr_url', 'name', 'primary_value', 'line2', 'line3', 'category_code', 'category_name', 'package', 'qty', 'mpn', 'manufacturer', 'parent_path', 'zone_code', 'contents', 'printed_date', 'label_style', 'pictogram', 'params', 'container_kind', 'header_text', 'owner_initials', 'zone_cells', 'size_name'];

export function labelFieldsCsv(rows: LabelFields[]): string {
  const esc = (v: unknown) => { const s = v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = [LABEL_CSV_COLUMNS.join(',')];
  for (const r of rows) {
    lines.push(LABEL_CSV_COLUMNS.map((k) => {
      const v = r[k];
      if (k === 'contents') return esc((v as LabelFields['contents']).map((c) => `${c.isChild ? '> ' : ''}${c.text}${c.qty ? ` (${c.qty})` : ''}`).join('; '));
      if (k === 'zone_cells') return esc(((v as LabelFields['zone_cells']) ?? []).map((z) => `${z.label}:${z.code}`).join('; '));
      return esc(v);
    }).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

/** Parse `ids=item:ID,container:ID,...` */
export function parseTargets(ids: string | undefined): Array<{ kind: LabelKind; id: string }> {
  if (!ids) return [];
  return ids.split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const [k, ...rest] = s.split(':');
    const id = rest.join(':');
    if (!id) throw badRequest(`bad target ${s}; expected kind:id`);
    return { kind: parseKind(k), id };
  });
}
