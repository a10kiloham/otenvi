import { z } from 'zod';
import type { Plugin } from './_util.js';
import { q } from './_util.js';
import { all } from '../db/index.js';
import { createItem, hydrateItem, rowToItem, upsertItemSupplier } from '../services/items.js';
import { findCategoryByPath, getCategoryByCode, listCategories } from '../services/categories.js';
import { createContainer, getContainer, listContainers, rowToContainer } from '../services/containers.js';
import { reindexItemsInContainers } from '../services/items.js';
import { parseJson } from '../lib/json.js';
import { badRequest } from '../lib/errors.js';
import type { Container } from '@inventory/shared';

/** Minimal RFC4180 CSV parser/serialiser (no dependency). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', inQ = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQ) {
      if (ch === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(field); rows.push(row); row = []; field = ''; }
    else field += ch;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}
export function toCsv(rows: Array<Record<string, unknown>>, columns?: string[]): string {
  const cols = columns ?? [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const esc = (v: unknown) => { const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\r\n') + '\r\n';
}

const IMPORT_COLUMNS = ['name', 'category_path', 'category_code', 'quantity', 'quantity_unit', 'container_path', 'mpn', 'manufacturer', 'package', 'params', 'notes', 'description', 'tags', 'supplier', 'supplier_pn', 'supplier_url', 'unit_price', 'datasheet_url', 'primary_value'];

export const ioRoutes: Plugin = async (app, { ctx }) => {
  const { db } = ctx;
  const reindex = (ids: Array<string | null>) => reindexItemsInContainers(db, ids);

  app.get('/api/import/columns', async () => ({ columns: IMPORT_COLUMNS, note: 'Any other column becomes a param key. params may be a JSON object.' }));

  app.post('/api/import/csv', async (req) => {
    let text = '';
    let mapping: Record<string, string> = {};
    let dryRun = q(req).dry_run !== '0';
    let defaultContainer: string | null = null;
    if (req.isMultipart()) {
      const parts = req.parts();
      for await (const part of parts) {
        if (part.type === 'file') text = (await part.toBuffer()).toString('utf8');
        else if (part.fieldname === 'mapping') mapping = parseJson(part.value as string, {});
        else if (part.fieldname === 'dry_run') dryRun = part.value !== '0' && part.value !== 'false';
        else if (part.fieldname === 'default_container_id') defaultContainer = (part.value as string) || null;
      }
    } else {
      const b = z.object({ csv: z.string(), mapping: z.record(z.string(), z.string()).optional(), dry_run: z.boolean().optional(), default_container_id: z.string().nullable().optional() }).parse(req.body ?? {});
      text = b.csv; mapping = b.mapping ?? {}; dryRun = b.dry_run ?? dryRun; defaultContainer = b.default_container_id ?? null;
    }
    const rows = parseCsv(text);
    if (rows.length < 2) throw badRequest('CSV needs a header and at least one row');
    const header = rows[0].map((h) => (mapping[h] ?? h).trim());
    const preview: any[] = [];
    const errors: Array<{ row: number; error: string }> = [];
    const containerCache = new Map<string, string>();
    const ensureContainerPath = (pathStr: string): string | null => {
      const parts = pathStr.split(/\s*[\/›>]\s*/).map((s) => s.trim()).filter(Boolean);
      if (!parts.length) return null;
      let parent: string | null = null;
      let acc = '';
      for (const name of parts) {
        acc = acc ? `${acc} / ${name}` : name;
        if (containerCache.has(acc)) { parent = containerCache.get(acc)!; continue; }
        const existing: Container | undefined = listContainers(db, { parent_id: parent, withCounts: false }).find((c) => c.name.toLowerCase() === name.toLowerCase());
        if (existing) parent = existing.id;
        else if (dryRun) { containerCache.set(acc, `(new) ${acc}`); parent = `(new) ${acc}`; continue; }
        else parent = createContainer(db, { name, parent_id: parent, kind: parent ? 'box' : 'workspace' }, reindex).id;
        containerCache.set(acc, parent);
      }
      return parent;
    };
    let created = 0;
    const work = () => {
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        const rec: Record<string, string> = {};
        header.forEach((h, idx) => { if (h) rec[h] = (r[idx] ?? '').trim(); });
        try {
          const params: Record<string, unknown> = rec.params ? parseJson(rec.params, {}) : {};
          for (const [k, v] of Object.entries(rec)) if (!IMPORT_COLUMNS.includes(k) && v !== '') params[k] = v;
          let categoryId: string | null = null;
          if (rec.category_code) categoryId = getCategoryByCode(db, rec.category_code)?.id ?? null;
          if (!categoryId && rec.category_path) categoryId = findCategoryByPath(db, rec.category_path)?.id ?? null;
          let containerId: string | null = defaultContainer;
          if (rec.container_path) containerId = ensureContainerPath(rec.container_path);
          const input = { name: rec.name || null, category_id: categoryId, quantity: rec.quantity ? parseFloat(rec.quantity) : 0, quantity_unit: rec.quantity_unit || 'pcs', container_id: containerId && !containerId.startsWith('(new)') ? containerId : null, mpn: rec.mpn || null, manufacturer: rec.manufacturer || null, package: rec.package || null, params, notes: rec.notes || null, description: rec.description || null, tags: rec.tags ? rec.tags.split(/[;|,]/).map((s) => s.trim()).filter(Boolean) : [], datasheet_url: rec.datasheet_url || null, primary_value: rec.primary_value || null, source: 'import' as const };
          if (dryRun) preview.push({ row: i + 1, ...input, container_path: rec.container_path, category_resolved: !!categoryId, container_resolved: containerId });
          else {
            const it = createItem(db, input);
            if (rec.supplier && rec.supplier_pn) upsertItemSupplier(db, it.id, { supplier: rec.supplier, supplier_part_number: rec.supplier_pn, url: rec.supplier_url || null, unit_price: rec.unit_price ? parseFloat(rec.unit_price) : null });
            created++;
          }
        } catch (e: any) { errors.push({ row: i + 1, error: e.message }); }
      }
    };
    if (dryRun) work(); else db.transaction(work)();
    return { dry_run: dryRun, rows: rows.length - 1, created, errors, preview: preview.slice(0, 200), header };
  });

  app.get('/api/export.csv', async (req, reply) => {
    const items = all(db, 'SELECT i.*, cat.path category_path, cat.code category_code, c.path container_path FROM items i LEFT JOIN categories cat ON cat.id = i.category_id LEFT JOIN containers c ON c.id = i.container_id ORDER BY cat.path, i.name').map((r: any) => ({ ...rowToItem(r), category_path: r.category_path, category_code: r.category_code, container_path: r.container_path }));
    const sups = new Map<string, any[]>();
    for (const s of all<any>(db, 'SELECT * FROM item_suppliers')) { const a = sups.get(s.item_id) ?? []; a.push(s); sups.set(s.item_id, a); }
    const rows = items.map((it: any) => {
      const s = (sups.get(it.id) ?? [])[0];
      return { short_code: it.short_code, name: it.name, category_path: it.category_path, category_code: it.category_code, quantity: it.quantity, quantity_unit: it.quantity_unit, container_path: it.container_path, mpn: it.mpn, manufacturer: it.manufacturer, package: it.package, primary_value: it.primary_value, params: JSON.stringify(it.params), tags: it.tags.join('|'), notes: it.notes, description: it.description, datasheet_url: it.datasheet_url, status: it.status, supplier: s?.supplier ?? '', supplier_pn: s?.supplier_part_number ?? '', supplier_url: s?.url ?? '', unit_price: s?.unit_price ?? '', created_at: it.created_at, updated_at: it.updated_at };
    });
    reply.type('text/csv').header('content-disposition', `attachment; filename="inventory-${new Date().toISOString().slice(0, 10)}.csv"`);
    return toCsv(rows);
  });

  app.get('/api/export.json', async (_req, reply) => {
    reply.header('content-disposition', `attachment; filename="inventory-${new Date().toISOString().slice(0, 10)}.json"`);
    return {
      exported_at: new Date().toISOString(),
      categories: listCategories(db),
      containers: all(db, 'SELECT * FROM containers ORDER BY depth, sort_order').map(rowToContainer),
      items: all(db, 'SELECT * FROM items').map((r) => rowToItem(r)),
      item_suppliers: all(db, 'SELECT * FROM item_suppliers').map((r: any) => ({ ...r, raw: parseJson(r.raw, null) })),
      label_sizes: all(db, 'SELECT * FROM label_sizes'),
      container_kinds: all(db, 'SELECT * FROM container_kinds'),
      printers: all(db, 'SELECT id, name, host, port, dpi, loaded_label_size_id, darkness, print_speed_ips, is_default, ascii_safe FROM printers'),
      field_registry: all(db, 'SELECT * FROM field_registry').map((r: any) => ({ ...r, enum_values: parseJson(r.enum_values, []), categories: parseJson(r.categories, []) })),
    };
  });
  void hydrateItem; void getContainer;
};
