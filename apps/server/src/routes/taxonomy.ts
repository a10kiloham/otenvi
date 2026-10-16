import { z } from 'zod';
import type { Plugin } from './_util.js';
import { p, q, zStrN } from './_util.js';
import { adoptField, createCategory, deleteCategory, effectiveSchema, getCategory, listCategories, seedTaxonomy, updateCategory, effectiveCategoryMeta } from '../services/categories.js';
import { formHints, getField, listFields, suggestValues, updateField } from '../services/fields.js';
import { notFound } from '../lib/errors.js';

const paramDef = z.object({ key: z.string().min(1), label: z.string(), type: z.enum(['number', 'text', 'enum', 'boolean', 'url', 'date']), unit: z.string().optional(), inputScale: z.number().optional(), enumValues: z.array(z.string()).optional(), required: z.boolean().optional(), showOnLabel: z.union([z.literal(1), z.literal(2), z.literal(3), z.null()]).optional(), inName: z.boolean().optional(), help: z.string().optional(), match: z.enum(['exact', 'nearest', 'gte', 'lte', 'text']).optional(), tolerance: z.number().optional() }).loose();
const catBody = z.object({ name: z.string().optional(), code: z.string().optional(), parent_id: zStrN, param_schema: z.array(paramDef).optional(), synonyms: z.array(z.string()).optional(), icon: zStrN, label_style: zStrN, pictogram: zStrN, noun: zStrN, name_template: zStrN, sort_order: z.coerce.number().optional(), extra: z.record(z.string(), z.unknown()).optional() }).loose();

export const taxonomyRoutes: Plugin = async (app, { ctx }) => {
  const { db } = ctx;

  app.get('/api/categories', async (req) => listCategories(db, q(req).counts === '1'));
  app.get('/api/taxonomy', async () => {
    const cats = listCategories(db, true);
    const byId = new Map(cats.map((c) => [c.id, { ...c, children: [] as any[] }]));
    const roots: any[] = [];
    for (const c of byId.values()) { if (c.parent_id && byId.has(c.parent_id)) byId.get(c.parent_id)!.children.push(c); else roots.push(c); }
    return { tree: roots, flat: cats, fields: listFields(db) };
  });
  app.post('/api/categories', async (req, reply) => { reply.status(201); return createCategory(db, catBody.extend({ name: z.string().min(1) }).parse(req.body ?? {}) as any); });
  app.post('/api/categories/restore-defaults', async () => ({ created: seedTaxonomy(db) }));
  app.get('/api/categories/:id', async (req) => {
    const c = getCategory(db, p(req, 'id'));
    if (!c) throw notFound('Category not found');
    const schema = effectiveSchema(db, c.id);
    return { ...c, effective_schema: schema, meta: effectiveCategoryMeta(db, c.id), form: formHints(db, c.id, schema) };
  });
  app.get('/api/categories/:id/form', async (req) => {
    const id = p(req, 'id') === 'none' ? null : p(req, 'id');
    const schema = effectiveSchema(db, id);
    return { schema, meta: effectiveCategoryMeta(db, id), ...formHints(db, id, schema) };
  });
  app.patch('/api/categories/:id', async (req) => updateCategory(db, p(req, 'id'), catBody.parse(req.body ?? {}) as any));
  app.delete('/api/categories/:id', async (req) => { deleteCategory(db, p(req, 'id'), q(req).merge_into === undefined ? undefined : (q(req).merge_into === 'null' ? null : q(req).merge_into)); return { ok: true }; });
  app.post('/api/categories/:id/adopt-field', async (req) => adoptField(db, p(req, 'id'), paramDef.parse(req.body) as any));

  app.get('/api/fields', async () => listFields(db));
  app.get('/api/fields/:key', async (req) => {
    const f = getField(db, p(req, 'key'));
    if (!f) throw notFound('Field not found');
    return f;
  });
  app.patch('/api/fields/:key', async (req) => { updateField(db, p(req, 'key'), z.object({ label: z.string().optional(), type: z.enum(['number', 'text', 'enum', 'boolean', 'url', 'date']).optional(), unit: z.string().nullable().optional() }).parse(req.body ?? {}) as any); return getField(db, p(req, 'key')); });
  app.get('/api/fields/:key/suggest', async (req) => suggestValues(db, q(req).category_id || null, p(req, 'key'), []));
};
