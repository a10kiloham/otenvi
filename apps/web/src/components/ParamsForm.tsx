import { useMemo, useState } from 'react';
import type { ParamDef } from '@inventory/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useFields } from '../lib/queries';
import { labelFromKey, normaliseNumberInput, previewValue, sameValue, showParam, showSuggestion } from '../lib/params';
import { useToast } from '../lib/toast';
import type { FormField } from '../types';
import s from './ParamsForm.module.css';
import { Icon } from './Icon';

export interface ParamsFormProps {
  /** category schema (ordered) */
  schema: ParamDef[];
  /** `/api/categories/:id/form` fields with ranked suggestions; falls back to schema */
  fields?: FormField[];
  params: Record<string, unknown>;
  onChange: (params: Record<string, unknown>) => void;
  /** enables "Add to category schema" for unknown keys */
  categoryId?: string | null;
  /** keys seen on other items in this category that are not in the schema (from form.extraKeys): plain keys or `{ key, label }` objects */
  extraKeys?: Array<string | { key: string; label?: string }>;
  /** show only required fields first with a "more…" toggle (guided add) */
  guided?: boolean;
  /** maximum chips before "more…" per field */
  chipLimit?: number;
  /** called when a param is set from a chip in guided mode so the parent may auto-advance focus */
  onPicked?: (key: string) => void;
  /** keys to hide (e.g. `package` when edited elsewhere) */
  hideKeys?: string[];
}

/**
 * An item's parameters as facts to read: the ones that have a value, label then value, in as many
 * columns as fit. This is what the item page shows; the chips of possible values (`ParamsForm`) only
 * appear when a value is being changed, since most visits are to read.
 */
export function ParamsRead({ schema, params, onEdit }: { schema: ParamDef[]; params: Record<string, unknown>; onEdit: () => void }) {
  const filled = (v: unknown) => v !== undefined && v !== null && v !== '';
  const known = schema.filter((d) => filled(params[d.key]));
  const other = Object.keys(params).filter((k) => filled(params[k]) && !schema.some((d) => d.key === k));
  const unset = schema.filter((d) => !filled(params[d.key]));
  return (
    <div>
      {known.length + other.length > 0 && (
        <dl className={s.read}>
          {known.map((d) => <div key={d.key} onClick={onEdit} title="Change"><dt>{d.label || labelFromKey(d.key)}</dt><dd>{showParam(d.key, params[d.key], d)}</dd></div>)}
          {other.map((k) => <div key={k} onClick={onEdit} title="Change"><dt>{labelFromKey(k)}</dt><dd>{showParam(k, params[k])}</dd></div>)}
        </dl>
      )}
      <div className="row small muted" style={{ marginTop: known.length + other.length ? 8 : 0 }}>
        {known.length + other.length === 0 && <span>None recorded.</span>}
        {unset.length > 0 && <span className={s.unset} title={unset.map((d) => d.label || labelFromKey(d.key)).join(', ')}>Not set: {unset.slice(0, 6).map((d) => d.label || labelFromKey(d.key)).join(', ')}{unset.length > 6 ? ` and ${unset.length - 6} more` : ''}</span>}
      </div>
    </div>
  );
}

export function ParamsForm({ schema, fields, params, onChange, categoryId, extraKeys: extraKeysIn = [], guided, chipLimit = 8, hideKeys = [] }: ParamsFormProps) {
  const extraKeys = useMemo(() => (extraKeysIn ?? []).map((k) => (typeof k === 'string' ? k : k?.key)).filter((k): k is string => typeof k === 'string' && k.length > 0), [extraKeysIn]);
  const [showOptional, setShowOptional] = useState(!guided);
  const defs: FormField[] = useMemo(() => {
    const byKey = new Map((fields ?? []).map((f) => [f.key, f]));
    return schema.map((d) => byKey.get(d.key) ?? { ...d, suggestions: (d.enumValues ?? []).map((v) => ({ value: v, count: 0, source: 'schema' as const })) })
      .filter((d) => !hideKeys.includes(d.key));
  }, [schema, fields, hideKeys]);

  // Guided mode shows the fields that matter first: required ones, then anything that appears on the label or in
  // the composed name (schemas rarely flag `required`, so "required only" would show nothing). The rest sit behind "more…".
  const isPrimary = (d: FormField) => !!d.required || (guided && (d.showOnLabel === 1 || d.showOnLabel === 2 || !!d.inName));
  let required = defs.filter(isPrimary);
  if (guided && required.length === 0) required = defs.slice(0, 3);
  const optional = defs.filter((d) => !required.includes(d));
  const optionalFilled = optional.filter((d) => params[d.key] !== undefined && params[d.key] !== '' && params[d.key] !== null);
  const visibleOptional = showOptional ? optional : optionalFilled;
  const schemaKeys = new Set(schema.map((d) => d.key));
  const otherKeys = Object.keys(params).filter((k) => !schemaKeys.has(k) && !hideKeys.includes(k) && params[k] !== undefined);
  const set = (key: string, value: unknown) => {
    const next = { ...params };
    if (value === undefined || value === '' || value === null) delete next[key]; else next[key] = value;
    onChange(next);
  };

  return (
    <div>
      {required.map((d) => <FieldRow key={d.key} def={d} value={params[d.key]} onChange={(v) => set(d.key, v)} chipLimit={chipLimit} />)}
      {visibleOptional.map((d) => <FieldRow key={d.key} def={d} value={params[d.key]} onChange={(v) => set(d.key, v)} chipLimit={chipLimit} />)}
      {guided && !showOptional && optional.length > optionalFilled.length && (
        <button type="button" className="ghost sm" style={{ marginTop: 6 }} onClick={() => setShowOptional(true)}>more… ({optional.length - optionalFilled.length} optional fields)</button>
      )}
      {(otherKeys.length > 0 || extraKeys.length > 0 || true) && (
        <div className={s.section}>
          <h3>Other fields</h3>
          {otherKeys.length === 0 && <div className="small faint">No extra fields. Any key can be stored on this item — add one below.</div>}
          {otherKeys.map((k) => (
            <OtherRow key={k} k={k} value={params[k]} categoryId={categoryId} onChange={(v) => set(k, v)} onRemove={() => set(k, undefined)} />
          ))}
          <AddFieldRow existing={new Set([...schemaKeys, ...otherKeys])} suggestedKeys={extraKeys.filter((k) => !schemaKeys.has(k) && !(k in params))} onAdd={(k, v) => set(k, v)} />
        </div>
      )}
    </div>
  );
}

function FieldRow({ def, value, onChange, chipLimit }: { def: FormField; value: unknown; onChange: (v: unknown) => void; chipLimit: number }) {
  const [more, setMore] = useState(false);
  const [text, setText] = useState<string | null>(null);
  const suggestions = useMemo(() => {
    const seen = new Set<string>();
    const out: FormField['suggestions'] = [];
    for (const sg of def.suggestions ?? []) { const k = sg.value.trim().toLowerCase(); if (!k || seen.has(k)) continue; seen.add(k); out.push(sg); }
    for (const v of def.enumValues ?? []) { const k = v.trim().toLowerCase(); if (!k || seen.has(k)) continue; seen.add(k); out.push({ value: v, count: 0, source: 'schema' }); }
    return out;
  }, [def]);
  const shown = more ? suggestions : suggestions.slice(0, chipLimit);
  const hasValue = value !== undefined && value !== null && value !== '';
  const selectedInChips = hasValue && suggestions.some((sg) => sameValue(sg.value, value) || (def.type === 'number' && sameValue(normaliseNumberInput(def.key, sg.value, def).value, value)));
  const inputText = text ?? (hasValue && !selectedInChips ? String(value) : '');
  const numPreview = def.type === 'number' && inputText ? normaliseNumberInput(def.key, inputText, def).preview : null;

  const commitText = (t: string) => {
    setText(null);
    if (!t.trim()) { if (!selectedInChips) onChange(undefined); return; }
    if (def.type === 'number') onChange(normaliseNumberInput(def.key, t, def).value);
    else onChange(t.trim());
  };

  return (
    <div className={s.field}>
      <div className={s.label}>
        <b>{def.label || labelFromKey(def.key)}</b>{def.required && <span className={s.req}>*</span>}
        {def.unit && <span className="faint"> ({def.type === 'number' && def.unit === 'm' && def.inputScale === -3 ? 'mm' : def.unit})</span>}
        {def.help && <div className="small faint">{def.help}</div>}
      </div>
      <div className="col" style={{ gap: 6 }}>
        {def.type === 'boolean' ? (
          <div className={s.chips}>
            {[true, false].map((b) => <button key={String(b)} type="button" className={`chip ${value === b ? 'on' : ''}`} onClick={() => onChange(value === b ? undefined : b)}>{b ? 'yes' : 'no'}</button>)}
          </div>
        ) : (
          <>
            {shown.length > 0 && (
              <div className={s.chips}>
                {shown.map((sg) => {
                  const norm = def.type === 'number' ? normaliseNumberInput(def.key, sg.value, def).value : sg.value;
                  const on = hasValue && (sameValue(sg.value, value) || sameValue(norm, value));
                  return (
                    <button key={sg.value} type="button" className={`chip ${on ? 'on' : ''}`} title={sg.count ? `used ${sg.count}×` : sg.source === 'schema' ? 'schema value' : undefined}
                      onClick={() => { setText(null); onChange(on ? undefined : norm); }}>
                      {showSuggestion(def.key, sg.value, def)}
                    </button>
                  );
                })}
                {suggestions.length > chipLimit && <button type="button" className="chip muted" onClick={() => setMore((m) => !m)}>{more ? 'less' : `more… (${suggestions.length - chipLimit})`}</button>}
              </div>
            )}
            <div className={s.input}>
              <input
                type={def.type === 'date' ? 'date' : def.type === 'url' ? 'url' : 'text'}
                inputMode={def.type === 'number' ? 'decimal' : undefined}
                placeholder={def.type === 'number' ? `e.g. ${exampleFor(def)}` : def.type === 'url' ? 'https://…' : 'other value…'}
                value={inputText}
                onChange={(e) => setText(e.target.value)}
                onBlur={(e) => { if (text !== null) commitText(e.target.value); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitText((e.target as HTMLInputElement).value); } }}
                aria-label={`${def.label} value`}
              />
              {numPreview && <span className={s.preview}>= {numPreview}</span>}
              {!numPreview && hasValue && !selectedInChips && def.type === 'number' && previewValue(def.key, value, def) && <span className={s.preview}>= {previewValue(def.key, value, def)}</span>}
              {hasValue && <button type="button" className="ghost sm" onClick={() => { setText(null); onChange(undefined); }} aria-label={`Clear ${def.label}`}><Icon name="close" /></button>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function exampleFor(def: ParamDef): string {
  switch (def.unit) {
    case 'Ω': return '4k7, 10R, 1M';
    case 'F': return '100n, 2n2, 10u';
    case 'H': return '10u, 2m2';
    case 'V': return '3V3, 12';
    case 'A': return '500m, 2';
    case 'W': return '1/4, 250m';
    case 'm': return '10 (mm), 1/2"';
    case 'Hz': return '16M, 32k768';
    default: return def.type === 'number' ? '12' : 'value';
  }
}

function OtherRow({ k, value, categoryId, onChange, onRemove }: { k: string; value: unknown; categoryId?: string | null; onChange: (v: unknown) => void; onRemove: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const adopt = useMutation({
    mutationFn: () => api.adoptField(categoryId!, { key: k, label: labelFromKey(k), type: typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'text' }),
    onSuccess: () => { toast.ok(`"${labelFromKey(k)}" added to the category schema`); qc.invalidateQueries({ queryKey: ['taxonomy'] }); qc.invalidateQueries({ queryKey: ['form'] }); qc.invalidateQueries({ queryKey: ['item'] }); },
    onError: (e) => toast.error(e, 'Could not adopt field'),
  });
  return (
    <div className={s.other}>
      <div className={s.label}><b>{labelFromKey(k)}</b> <span className="faint small mono">{k}</span></div>
      <input value={typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')} onChange={(e) => onChange(coerce(e.target.value))} aria-label={`${k} value`} />
      <div className="row nowrap">
        {categoryId && <button type="button" className="sm" onClick={() => adopt.mutate()} disabled={adopt.isPending} title="Promote this ad-hoc field into the category's param schema">Add to category schema</button>}
        <button type="button" className="ghost sm" onClick={onRemove} aria-label={`Remove ${k}`}><Icon name="close" /></button>
      </div>
    </div>
  );
}

function coerce(text: string): unknown {
  const t = text.trim();
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  return text;
}

export function AddFieldRow({ existing, suggestedKeys = [], onAdd }: { existing: Set<string>; suggestedKeys?: string[]; onAdd: (key: string, value: unknown) => void }) {
  const fields = useFields();
  const [key, setKey] = useState('');
  const [val, setVal] = useState('');
  const listId = useMemo(() => `fields-${Math.random().toString(36).slice(2, 8)}`, []);
  const k = key.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  const submit = () => { if (!k) return; onAdd(k, val.trim() === '' ? '' : coerce(val)); setKey(''); setVal(''); };
  return (
    <div className="col" style={{ gap: 4, marginTop: 6 }}>
      {suggestedKeys.length > 0 && (
        <div className={s.chips}><span className="small faint">Seen on similar items:</span>
          {suggestedKeys.slice(0, 8).map((sk) => <button key={sk} type="button" className="chip muted" onClick={() => setKey(sk)}>{labelFromKey(sk)}</button>)}
        </div>
      )}
      <div className="row nowrap" style={{ flexWrap: 'wrap' }}>
        <input list={listId} placeholder="Add field… (key)" value={key} onChange={(e) => setKey(e.target.value)} style={{ width: 180 }} aria-label="New field key"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.currentTarget.nextElementSibling as HTMLElement | null)?.focus(); } }} />
        <datalist id={listId}>{(fields.data ?? []).filter((f) => !existing.has(f.key)).map((f) => <option key={f.key} value={f.key}>{f.label} · used {f.use_count}×</option>)}</datalist>
        <input placeholder="value" value={val} onChange={(e) => setVal(e.target.value)} style={{ width: 160 }} aria-label="New field value" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }} />
        <button type="button" className="sm" disabled={!k || existing.has(k)} onClick={submit}>Add field</button>
        {k && existing.has(k) && <span className="small faint">already present</span>}
      </div>
    </div>
  );
}
