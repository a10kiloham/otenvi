/**
 * Field registry + choice usage: the system learns which param keys and values are in use
 * so forms can offer them, rank them, and categories can adopt them.
 */
import { inferParamType, labelFromKey, PARAM_UNITS } from '@inventory/shared';
import type { FieldRegistryEntry, ParamDef } from '@inventory/shared';
import { all, one, run } from '../db/index.js';
import type { DB } from '../db/index.js';
import { nowIso } from '../lib/time.js';
import { parseJson } from '../lib/json.js';

const MAX_ENUM_VALUES = 60;

export function recordParamUsage(db: DB, categoryId: string | null, params: Record<string, unknown>, schema: ParamDef[] = []): void {
  const now = nowIso();
  const defs = new Map(schema.map((d) => [d.key, d]));
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === null || value === undefined || value === '') continue;
    const def = defs.get(key);
    const type = def?.type ?? inferParamType(value);
    const unit = def?.unit ?? PARAM_UNITS[key]?.symbol ?? null;
    const row = one<any>(db, 'SELECT * FROM field_registry WHERE key = ?', key);
    const strVal = typeof value === 'object' ? JSON.stringify(value) : typeof value === 'number' ? String(Number(value.toPrecision(10))) : String(value);
    if (!row) {
      run(db, 'INSERT INTO field_registry (key, label, type, unit, enum_values, use_count, categories, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)',
        key, def?.label ?? labelFromKey(key), type, unit, JSON.stringify(type === 'number' && !def ? [] : [{ value: strVal, count: 1 }]), JSON.stringify(categoryId ? [categoryId] : []), now, now);
    } else {
      const enums: Array<{ value: string; count: number }> = parseJson(row.enum_values, []);
      const cats: string[] = parseJson(row.categories, []);
      if (categoryId && !cats.includes(categoryId)) cats.push(categoryId);
      const e = enums.find((x) => x.value === strVal);
      if (e) e.count++;
      else if (enums.length < MAX_ENUM_VALUES && strVal.length <= 80) enums.push({ value: strVal, count: 1 });
      run(db, 'UPDATE field_registry SET type = ?, unit = COALESCE(?, unit), enum_values = ?, use_count = use_count + 1, categories = ?, last_seen = ?, label = ? WHERE key = ?',
        row.type === 'text' && type !== 'text' ? row.type : type, unit, JSON.stringify(enums), JSON.stringify(cats), now, def?.label ?? row.label, key);
    }
    // choice usage (per category and global '')
    for (const cid of [categoryId ?? '', '']) {
      run(db, `INSERT INTO choice_usage (category_id, key, value, count, last_used) VALUES (?, ?, ?, 1, ?)
        ON CONFLICT(category_id, key, value) DO UPDATE SET count = count + 1, last_used = excluded.last_used`, cid, key, strVal.slice(0, 200), now);
      if (!categoryId) break;
    }
  }
}

export function listFields(db: DB): FieldRegistryEntry[] {
  return all<any>(db, 'SELECT * FROM field_registry ORDER BY use_count DESC, key').map((r) => ({ ...r, enum_values: parseJson(r.enum_values, []), categories: parseJson(r.categories, []) }));
}

export function getField(db: DB, key: string): FieldRegistryEntry | null {
  const r = one<any>(db, 'SELECT * FROM field_registry WHERE key = ?', key);
  return r ? { ...r, enum_values: parseJson(r.enum_values, []), categories: parseJson(r.categories, []) } : null;
}

export function updateField(db: DB, key: string, patch: Partial<Pick<FieldRegistryEntry, 'label' | 'type' | 'unit'>>): void {
  const row = getField(db, key);
  if (!row) return;
  run(db, 'UPDATE field_registry SET label = ?, type = ?, unit = ? WHERE key = ?', patch.label ?? row.label, patch.type ?? row.type, patch.unit === undefined ? row.unit : patch.unit, key);
}

/** Ranked value suggestions for a key in a category: category usage first, then the schema's own values, then values used elsewhere. */
export function suggestValues(db: DB, categoryId: string | null, key: string, schemaValues: string[] = [], limit = 24): Array<{ value: string; count: number; source: 'category' | 'global' | 'schema' }> {
  const out: Array<{ value: string; count: number; source: 'category' | 'global' | 'schema' }> = [];
  const seen = new Set<string>();
  if (categoryId) {
    for (const r of all<any>(db, 'SELECT value, count FROM choice_usage WHERE category_id = ? AND key = ? ORDER BY count DESC, last_used DESC LIMIT ?', categoryId, key, limit)) {
      if (!seen.has(r.value)) { seen.add(r.value); out.push({ value: r.value, count: r.count, source: 'category' }); }
    }
  }
  for (const v of schemaValues) if (!seen.has(v)) { seen.add(v); out.push({ value: v, count: 0, source: 'schema' }); }
  for (const r of all<any>(db, "SELECT value, count FROM choice_usage WHERE category_id = '' AND key = ? ORDER BY count DESC, last_used DESC LIMIT ?", key, limit)) {
    if (!seen.has(r.value)) { seen.add(r.value); out.push({ value: r.value, count: r.count, source: 'global' }); }
  }
  return out.slice(0, limit + schemaValues.length);
}

/** Everything a form needs for one category: schema + ranked suggestions + ad-hoc keys seen in this category. */
export function formHints(db: DB, categoryId: string | null, schema: ParamDef[]): { fields: Array<ParamDef & { suggestions: Array<{ value: string; count: number }>; usage: number }>; extraKeys: Array<{ key: string; label: string; type: string; unit: string | null; count: number; suggestions: Array<{ value: string; count: number }> }> } {
  const fields = schema.map((d) => {
    const usage = categoryId ? one<any>(db, 'SELECT SUM(count) c FROM choice_usage WHERE category_id = ? AND key = ?', categoryId, d.key)?.c ?? 0 : 0;
    return { ...d, suggestions: suggestValues(db, categoryId, d.key, d.enumValues ?? []).slice(0, 24), usage };
  });
  // required first, then most-used, then schema order (stable)
  fields.sort((a, b) => Number(!!b.required) - Number(!!a.required) || 0);
  const schemaKeys = new Set(schema.map((d) => d.key));
  const extraKeys: any[] = [];
  if (categoryId) {
    for (const r of all<any>(db, 'SELECT key, SUM(count) c FROM choice_usage WHERE category_id = ? GROUP BY key ORDER BY c DESC LIMIT 20', categoryId)) {
      if (schemaKeys.has(r.key)) continue;
      const f = getField(db, r.key);
      extraKeys.push({ key: r.key, label: f?.label ?? labelFromKey(r.key), type: f?.type ?? 'text', unit: f?.unit ?? null, count: r.c, suggestions: suggestValues(db, categoryId, r.key, [], 12) });
    }
  }
  return { fields, extraKeys };
}
