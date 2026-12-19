import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Category, FieldRegistryEntry, LabelStyle, ParamDef, ParamType } from '@inventory/shared';
import { api } from '../api';
import { useFields, useTaxonomy } from '../lib/queries';
import { useToast } from '../lib/toast';
import { labelFromKey } from '../lib/params';
import type { CategoryInput, CategoryNode } from '../types';
import { Confirm, ErrorBox, Modal, Spinner } from '../components/Basics';
import { CategoryPicker } from '../components/CategoryPicker';
import s from './TaxonomyPage.module.css';
import { Icon } from '../components/Icon';

const TYPES: ParamType[] = ['number', 'text', 'enum', 'boolean', 'url', 'date'];
const STYLES: LabelStyle[] = ['solid', 'double-rule', 'outline', 'black-corner'];
const MATCHES = ['', 'exact', 'nearest', 'gte', 'lte', 'text'] as const;

export default function TaxonomyPage() {
  const [tab, setTab] = useState<'categories' | 'fields'>('categories');
  return (
    <div className="page wide">
      <div className="page-head"><h1>Taxonomy</h1><span className="muted">Categories are data: rename, re-parent, merge, and shape their parameter schemas. Schemas are advisory — any field can be stored on any item.</span></div>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'categories'} className={tab === 'categories' ? 'active' : ''} onClick={() => setTab('categories')}>Categories</button>
        <button role="tab" aria-selected={tab === 'fields'} className={tab === 'fields' ? 'active' : ''} onClick={() => setTab('fields')}>Fields</button>
      </div>
      {tab === 'categories' ? <Categories /> : <Fields />}
    </div>
  );
}

function Categories() {
  const tax = useTaxonomy();
  const qc = useQueryClient();
  const toast = useToast();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState<{ parentId: string | null } | null>(null);
  const [filter, setFilter] = useState('');
  const flat = tax.data?.flat ?? [];
  const selected = flat.find((c) => c.id === selectedId) ?? null;
  const invalidate = () => { qc.invalidateQueries({ queryKey: ['taxonomy'] }); qc.invalidateQueries({ queryKey: ['form'] }); };
  const reparent = useMutation({
    mutationFn: ({ id, parent }: { id: string; parent: string | null }) => api.updateCategory(id, { parent_id: parent }),
    onSuccess: (c) => { toast.ok(`Moved ${c.name}`); invalidate(); },
    onError: (e) => toast.error(e, 'Move failed'),
  });
  const restore = useMutation({ mutationFn: api.restoreDefaults, onSuccess: (r) => { toast.ok(`Restored ${r.created} missing default categor${r.created === 1 ? 'y' : 'ies'}`); invalidate(); }, onError: (e) => toast.error(e) });
  useEffect(() => { if (tax.data && expanded.size === 0) setExpanded(new Set(tax.data.tree.map((n) => n.id))); }, [tax.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const descendantsOf = (id: string) => new Set(flat.filter((c) => c.id === id || c.path.startsWith(flat.find((x) => x.id === id)!.path + ' / ')).map((c) => c.id));
  const toggle = (id: string) => setExpanded((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const matches = useMemo(() => {
    if (!filter) return null;
    const f = filter.toLowerCase();
    const hit = new Set<string>();
    for (const c of flat) if (c.name.toLowerCase().includes(f) || c.code.toLowerCase().includes(f) || c.synonyms.some((x) => x.toLowerCase().includes(f))) { hit.add(c.id); for (const a of flat) if (c.path.startsWith(a.path + ' / ')) hit.add(a.id); }
    return hit;
  }, [filter, flat]);
  const [restoreOpen, setRestoreOpen] = useState(false);

  const render = (nodes: CategoryNode[], depth: number) => (
    <ul className={depth === 0 ? s.tree : undefined}>
      {nodes.filter((n) => !matches || matches.has(n.id)).map((n) => {
        const open = expanded.has(n.id) || !!matches;
        const leaf = n.children.length === 0;
        return (
          <li key={n.id}>
            <div className={`${s.node} ${n.id === selectedId ? s.active : ''} ${over === n.id ? s.over : ''}`} onClick={() => setSelectedId(n.id)}
              draggable onDragStart={(e) => { e.dataTransfer.setData('text/category-id', n.id); setDragging(n.id); }} onDragEnd={() => { setDragging(null); setOver(null); }}
              onDragOver={(e) => { if (dragging && dragging !== n.id && !descendantsOf(dragging).has(n.id)) { e.preventDefault(); setOver(n.id); } }} onDragLeave={() => setOver((o) => (o === n.id ? null : o))}
              onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/category-id'); setOver(null); if (id && id !== n.id) reparent.mutate({ id, parent: n.id }); }}>
              <button type="button" className={`${s.toggle} ${leaf ? s.leaf : ''}`} onClick={(e) => { e.stopPropagation(); toggle(n.id); }} tabIndex={-1} aria-label={open ? 'Collapse' : 'Expand'}><Icon name={open ? 'chevron-down' : 'chevron-forward'} size={12} /></button>
              <span className={s.code}>{n.code}</span>
              <span className="ellipsis">{n.name}</span>
              <span className={s.count}>{n.item_count || ''}</span>
            </div>
            {!leaf && open && render(n.children, depth + 1)}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="split">
      <aside className={`card ${s.side}`}>
        <div className="row" style={{ marginBottom: 8 }}>
          <input placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} className="grow" aria-label="Filter categories" />
          <button className="sm primary" onClick={() => setAdding({ parentId: null })} title="New top-level category">+</button>
        </div>
        <div className={`${s.node} ${over === '__root' ? s.over : ''}`} style={{ color: 'var(--fg-faint)', fontStyle: 'italic' }}
          onDragOver={(e) => { if (dragging) { e.preventDefault(); setOver('__root'); } }} onDragLeave={() => setOver((o) => (o === '__root' ? null : o))}
          onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/category-id'); setOver(null); if (id) reparent.mutate({ id, parent: null }); }}>(top level — drop here)</div>
        {tax.isLoading && <Spinner />}
        {tax.error && <ErrorBox error={tax.error} />}
        {tax.data && render(tax.data.tree, 0)}
        <div className="row" style={{ marginTop: 10 }}>
          <button className="sm" onClick={() => setRestoreOpen(true)}>Restore defaults</button>
          <span className="small faint">re-adds missing seed categories; never deletes</span>
        </div>
      </aside>
      <section>
        {selected ? (
          <CategoryEditor key={selected.id} cat={selected} all={flat} onAddChild={() => setAdding({ parentId: selected.id })} onDeleted={() => setSelectedId(null)} />
        ) : (
          <div className="card"><h2>Pick a category</h2><p className="muted">Select a category on the left to edit it, or drag one onto another to re-parent it.</p></div>
        )}
      </section>
      {adding && <NewCategory parentId={adding.parentId} onClose={() => setAdding(null)} onCreated={(c) => { setAdding(null); invalidate(); setSelectedId(c.id); if (adding.parentId) setExpanded((p) => new Set([...p, adding.parentId!])); }} />}
      <Confirm open={restoreOpen} title="Restore default categories?" body="Adds any seed categories that are missing (matched by code). Existing categories and their schemas are left alone." confirmLabel="Restore" onCancel={() => setRestoreOpen(false)} onConfirm={() => { setRestoreOpen(false); restore.mutate(); }} />
    </div>
  );
}

function NewCategory({ parentId, onClose, onCreated }: { parentId: string | null; onClose: () => void; onCreated: (c: Category) => void }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [parent, setParent] = useState<string | null>(parentId);
  const toast = useToast();
  const m = useMutation({ mutationFn: () => api.createCategory({ name: name.trim(), code: code.trim() || undefined, parent_id: parent }), onSuccess: onCreated, onError: (e) => toast.error(e, 'Create failed') });
  return (
    <Modal title="New category" onClose={onClose}>
      <form className="form-grid" onSubmit={(e) => { e.preventDefault(); if (name.trim()) m.mutate(); }}>
        <label className="lbl" htmlFor="nc-name">Name</label><input id="nc-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} required />
        <label className="lbl" htmlFor="nc-code">Code</label><input id="nc-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="auto" style={{ maxWidth: 120 }} />
        <div className="lbl">Parent</div><CategoryPicker value={parent} onChange={(id) => setParent(id)} placeholder="top level" />
        <div /><div className="row" style={{ justifyContent: 'flex-end' }}><button type="button" onClick={onClose}>Cancel</button><button type="submit" className="primary" disabled={m.isPending}>Create</button></div>
      </form>
    </Modal>
  );
}

function CategoryEditor({ cat, all, onAddChild, onDeleted }: { cat: Category; all: Category[]; onAddChild: () => void; onDeleted: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState<CategoryInput>({ name: cat.name, code: cat.code, parent_id: cat.parent_id, synonyms: cat.synonyms, label_style: cat.label_style, pictogram: cat.pictogram, noun: cat.noun, name_template: cat.name_template, param_schema: cat.param_schema.map((d) => ({ ...d })) });
  const [syn, setSyn] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [mergeInto, setMergeInto] = useState<string | null>(cat.parent_id);
  const dirty = JSON.stringify(f) !== JSON.stringify({ name: cat.name, code: cat.code, parent_id: cat.parent_id, synonyms: cat.synonyms, label_style: cat.label_style, pictogram: cat.pictogram, noun: cat.noun, name_template: cat.name_template, param_schema: cat.param_schema });
  const invalidate = () => { qc.invalidateQueries({ queryKey: ['taxonomy'] }); qc.invalidateQueries({ queryKey: ['form'] }); qc.invalidateQueries({ queryKey: ['item'] }); };
  const save = useMutation({
    mutationFn: () => api.updateCategory(cat.id, { ...f, param_schema: (f.param_schema ?? []).filter((d) => d.key.trim()).map(cleanDef) }),
    onSuccess: () => { toast.ok('Category saved'); invalidate(); },
    onError: (e) => toast.error(e, 'Save failed'),
  });
  const del = useMutation({
    mutationFn: () => api.deleteCategory(cat.id, mergeInto),
    onSuccess: () => { toast.ok(`Deleted ${cat.name}`); invalidate(); onDeleted(); },
    onError: (e) => toast.error(e, 'Delete failed'),
  });
  const subtreeCount = all.filter((c) => c.id === cat.id || c.path.startsWith(cat.path + ' / ')).reduce((a, c) => a + (c.item_count ?? 0), 0);
  const schema = f.param_schema ?? [];
  const setDef = (i: number, patch: Partial<ParamDef>) => setF({ ...f, param_schema: schema.map((d, j) => (j === i ? { ...d, ...patch } : d)) });
  const moveDef = (i: number, dir: -1 | 1) => { const j = i + dir; if (j < 0 || j >= schema.length) return; const n = [...schema]; [n[i], n[j]] = [n[j], n[i]]; setF({ ...f, param_schema: n }); };
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="card">
        <div className="row" style={{ marginBottom: 8 }}>
          <h2 style={{ margin: 0 }}>{cat.path}</h2>
          <span className="badge">{cat.item_count ?? 0} items{subtreeCount !== (cat.item_count ?? 0) ? ` · ${subtreeCount} in subtree` : ''}</span>
          <span className="spacer" />
          <Link to={`/?q=${encodeURIComponent(cat.name.toLowerCase())}`} className="btn sm">Search items</Link>
          <button className="sm" onClick={onAddChild}>+ Child</button>
          <button className="sm danger" onClick={() => setDeleting(true)}>Delete…</button>
        </div>
        <div className="form-grid">
          <label className="lbl" htmlFor="c-name">Name</label><input id="c-name" value={f.name ?? ''} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <label className="lbl" htmlFor="c-code">Code</label><div className="row"><input id="c-code" value={f.code ?? ''} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} style={{ width: 120 }} /><span className="small faint">printed on labels; keep it short and unique</span></div>
          <label className="lbl" htmlFor="c-noun">Noun</label><div className="row"><input id="c-noun" value={f.noun ?? ''} onChange={(e) => setF({ ...f, noun: e.target.value || null })} placeholder={cat.name.replace(/s$/, '')} style={{ width: 200 }} /><span className="small faint">singular used in composed names</span></div>
          <div className="lbl">Parent</div><CategoryPicker value={f.parent_id} onChange={(id) => setF({ ...f, parent_id: id })} placeholder="top level" excludeId={cat.id} />
          <div className="lbl">Synonyms</div>
          <div className="chips">
            {(f.synonyms ?? []).map((sy) => <span key={sy} className={s.enumChip}>{sy}<button onClick={() => setF({ ...f, synonyms: f.synonyms!.filter((x) => x !== sy) })} aria-label={`Remove ${sy}`}><Icon name="close" /></button></span>)}
            <input value={syn} onChange={(e) => setSyn(e.target.value)} placeholder="add synonym…" style={{ width: 140, minHeight: 26 }} onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ',') && syn.trim()) { e.preventDefault(); setF({ ...f, synonyms: [...new Set([...(f.synonyms ?? []), syn.trim().toLowerCase()])] }); setSyn(''); } }} />
          </div>
          <label className="lbl" htmlFor="c-style">Label style</label>
          <div className="row">
            <select id="c-style" value={f.label_style ?? ''} onChange={(e) => setF({ ...f, label_style: e.target.value || null })}><option value="">inherit</option>{STYLES.map((st) => <option key={st} value={st}>{st}</option>)}</select>
            <label className="small" htmlFor="c-picto">pictogram</label><input id="c-picto" value={f.pictogram ?? ''} onChange={(e) => setF({ ...f, pictogram: e.target.value || null })} placeholder="e.g. resistor, screw" style={{ width: 160 }} />
          </div>
          <label className="lbl" htmlFor="c-tpl">Name template</label>
          <div className="row"><input id="c-tpl" value={f.name_template ?? ''} onChange={(e) => setF({ ...f, name_template: e.target.value || null })} placeholder="{noun} {resistance} {power} {package}" className="grow" /><span className="small faint">{'{noun} {mpn} {manufacturer} {<param key>}'}</span></div>
        </div>
      </div>

      <div className="card">
        <div className="row" style={{ marginBottom: 6 }}>
          <h3 style={{ margin: 0 }}>Parameter schema</h3>
          <span className="small faint">order = form order = name order · drag rows or use ↑↓</span>
          <span className="spacer" />
          <button className="sm" onClick={() => setF({ ...f, param_schema: [...schema, { key: '', label: '', type: 'text' }] })}>+ Field</button>
        </div>
        {schema.length === 0 && <div className="small faint">No fields. Items in this category can still carry any params; promote them from the item page or the Fields tab.</div>}
        {schema.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table className={`grid ${s.schema}`}>
              <thead><tr><th></th><th>Key</th><th>Label</th><th>Type</th><th>Unit</th><th>Values</th><th title="Required in guided add">Req</th><th title="Position on label: 1 = primary">Label</th><th title="Include in auto-composed name">Name</th><th>Match</th><th>Tol.</th><th></th></tr></thead>
              <tbody>
                {schema.map((d, i) => (
                  <tr key={i} draggable onDragStart={() => setDragIdx(i)} onDragOver={(e) => { if (dragIdx !== null) e.preventDefault(); }}
                    onDrop={(e) => { e.preventDefault(); if (dragIdx === null || dragIdx === i) return; const n = [...schema]; const [m] = n.splice(dragIdx, 1); n.splice(i, 0, m); setF({ ...f, param_schema: n }); setDragIdx(null); }} style={{ cursor: 'grab' }}>
                    <td className="nowrap"><button className="ghost sm" onClick={() => moveDef(i, -1)} aria-label="Move up" disabled={i === 0}>↑</button><button className="ghost sm" onClick={() => moveDef(i, 1)} aria-label="Move down" disabled={i === schema.length - 1}>↓</button></td>
                    <td><input type="text" className={s.key} value={d.key} onChange={(e) => setDef(i, { key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })} placeholder="key" /></td>
                    <td><input type="text" value={d.label} onChange={(e) => setDef(i, { label: e.target.value })} placeholder={labelFromKey(d.key)} style={{ width: 120 }} /></td>
                    <td><select value={d.type} onChange={(e) => setDef(i, { type: e.target.value as ParamType })}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></td>
                    <td><input type="text" className={s.unit} value={d.unit ?? ''} onChange={(e) => setDef(i, { unit: e.target.value || undefined })} placeholder="Ω" disabled={d.type !== 'number'} /></td>
                    <td><EnumEditor values={d.enumValues ?? []} onChange={(v) => setDef(i, { enumValues: v.length ? v : undefined })} /></td>
                    <td><input type="checkbox" checked={!!d.required} onChange={(e) => setDef(i, { required: e.target.checked || undefined })} aria-label="Required" /></td>
                    <td><select value={d.showOnLabel ?? ''} onChange={(e) => setDef(i, { showOnLabel: e.target.value ? (Number(e.target.value) as 1 | 2 | 3) : null })} aria-label="Show on label"><option value="">—</option><option value="1">1 ★</option><option value="2">2</option><option value="3">3</option></select></td>
                    <td><input type="checkbox" checked={!!d.inName} onChange={(e) => setDef(i, { inName: e.target.checked || undefined })} aria-label="In name" /></td>
                    <td><select value={d.match ?? ''} onChange={(e) => setDef(i, { match: (e.target.value || undefined) as ParamDef['match'] })} aria-label="Match mode">{MATCHES.map((m) => <option key={m} value={m}>{m || 'auto'}</option>)}</select></td>
                    <td><input type="text" className={s.tol} value={d.tolerance ?? ''} onChange={(e) => setDef(i, { tolerance: e.target.value ? Number(e.target.value) : undefined })} placeholder="0.2" disabled={d.match !== 'nearest' && d.match !== 'gte' && d.match !== 'lte'} /></td>
                    <td><button className="ghost sm" onClick={() => setF({ ...f, param_schema: schema.filter((_, j) => j !== i) })} aria-label="Remove field"><Icon name="close" /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="row">
        <span className="spacer" />
        {dirty && <button onClick={() => setF({ name: cat.name, code: cat.code, parent_id: cat.parent_id, synonyms: cat.synonyms, label_style: cat.label_style, pictogram: cat.pictogram, noun: cat.noun, name_template: cat.name_template, param_schema: cat.param_schema.map((d) => ({ ...d })) })}>Discard</button>}
        <button className="primary" onClick={() => save.mutate()} disabled={!dirty || save.isPending}>{save.isPending ? 'Saving…' : 'Save category'}</button>
      </div>

      <Confirm open={deleting} title={`Delete “${cat.name}”?`} confirmLabel="Delete" danger onCancel={() => setDeleting(false)} onConfirm={() => { setDeleting(false); del.mutate(); }}>
        <p className="small muted">{subtreeCount} item{subtreeCount === 1 ? '' : 's'} reference this category or its children. Choose where they (and child categories) go:</p>
        <CategoryPicker value={mergeInto} onChange={(id) => setMergeInto(id)} placeholder="no category (items keep params, lose category)" excludeId={cat.id} />
      </Confirm>
    </div>
  );
}

function cleanDef(d: ParamDef): ParamDef {
  const out: ParamDef = { key: d.key.trim(), label: d.label?.trim() || labelFromKey(d.key), type: d.type };
  if (d.unit) out.unit = d.unit;
  if (d.inputScale !== undefined) out.inputScale = d.inputScale;
  if (d.enumValues?.length) out.enumValues = d.enumValues;
  if (d.required) out.required = true;
  if (d.showOnLabel) out.showOnLabel = d.showOnLabel;
  if (d.inName) out.inName = true;
  if (d.help) out.help = d.help;
  if (d.match) out.match = d.match;
  if (d.tolerance !== undefined && !Number.isNaN(d.tolerance)) out.tolerance = d.tolerance;
  return out;
}

function EnumEditor({ values, onChange }: { values: string[]; onChange: (v: string[]) => void }) {
  const [t, setT] = useState('');
  return (
    <div className={s.enumChips}>
      {values.map((v) => <span key={v} className={s.enumChip}>{v}<button onClick={() => onChange(values.filter((x) => x !== v))} aria-label={`Remove ${v}`}><Icon name="close" /></button></span>)}
      <input type="text" value={t} onChange={(e) => setT(e.target.value)} placeholder="+ value" style={{ width: 80 }} aria-label="Add enum value"
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ',') && t.trim()) { e.preventDefault(); onChange([...new Set([...values, ...t.split(',').map((x) => x.trim()).filter(Boolean)])]); setT(''); } }}
        onBlur={() => { if (t.trim()) { onChange([...new Set([...values, t.trim()])]); setT(''); } }} />
    </div>
  );
}

function Fields() {
  const q = useFields();
  const tax = useTaxonomy();
  const qc = useQueryClient();
  const toast = useToast();
  const [filter, setFilter] = useState('');
  const [adoptTarget, setAdoptTarget] = useState<Record<string, string | null>>({});
  const adopt = useMutation({
    mutationFn: ({ f, cid }: { f: FieldRegistryEntry; cid: string }) => api.adoptField(cid, { key: f.key, label: f.label || labelFromKey(f.key), type: f.type, unit: f.unit ?? undefined, enumValues: f.type === 'enum' ? f.enum_values.map((v) => v.value) : undefined }),
    onSuccess: (c, { f }) => { toast.ok(`“${f.label || f.key}” added to ${c.name}`); qc.invalidateQueries({ queryKey: ['taxonomy'] }); qc.invalidateQueries({ queryKey: ['form'] }); },
    onError: (e) => toast.error(e, 'Adopt failed'),
  });
  const update = useMutation({ mutationFn: ({ key, body }: { key: string; body: { label?: string; type?: string; unit?: string | null } }) => api.updateField(key, body), onSuccess: () => qc.invalidateQueries({ queryKey: ['fields'] }), onError: (e) => toast.error(e) });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBox error={q.error} prefix="Fields" />;
  const list = (q.data ?? []).filter((f) => !filter || f.key.includes(filter.toLowerCase()) || f.label.toLowerCase().includes(filter.toLowerCase()));
  const catName = (id: string) => tax.data?.flat.find((c) => c.id === id || c.code === id)?.name ?? id;
  const inSchemaOf = (key: string) => (tax.data?.flat ?? []).filter((c) => c.param_schema.some((d) => d.key === key));
  return (
    <div className="col">
      <div className="row"><input placeholder="Filter fields…" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter fields" /><span className="small muted">{list.length} keys ever used on items. Promote any of them into a category schema.</span></div>
      <div className="card pad0" style={{ overflowX: 'auto' }}>
        <table className="grid">
          <thead><tr><th>Key</th><th>Label</th><th>Type</th><th>Unit</th><th className="num">Uses</th><th>Seen values</th><th>Used in / in schema of</th><th>Adopt into category</th></tr></thead>
          <tbody>
            {list.map((f) => {
              const schemas = inSchemaOf(f.key);
              return (
                <tr key={f.key}>
                  <td className="mono">{f.key}</td>
                  <td><input defaultValue={f.label} onBlur={(e) => { if (e.target.value !== f.label) update.mutate({ key: f.key, body: { label: e.target.value } }); }} style={{ width: 130 }} aria-label={`Label for ${f.key}`} /></td>
                  <td><select value={f.type} onChange={(e) => update.mutate({ key: f.key, body: { type: e.target.value } })} aria-label={`Type for ${f.key}`}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></td>
                  <td><input defaultValue={f.unit ?? ''} onBlur={(e) => { if ((e.target.value || null) !== f.unit) update.mutate({ key: f.key, body: { unit: e.target.value || null } }); }} style={{ width: 50 }} aria-label={`Unit for ${f.key}`} /></td>
                  <td className="num">{f.use_count}</td>
                  <td><div className={s.enumChips}>{f.enum_values.slice(0, 8).map((v) => <span key={v.value} className={s.enumChip} title={`${v.count}×`}>{v.value}</span>)}{f.enum_values.length > 8 && <span className="faint small">+{f.enum_values.length - 8}</span>}</div></td>
                  <td className="small">{f.categories.map(catName).join(', ')}{schemas.length > 0 && <div className="faint">schema: {schemas.map((c) => c.code).join(', ')}</div>}</td>
                  <td>
                    <div className="row nowrap">
                      <CategoryPicker value={adoptTarget[f.key] ?? null} onChange={(id) => setAdoptTarget((m) => ({ ...m, [f.key]: id }))} placeholder="category…" allowNone={false} />
                      <button className="sm" disabled={!adoptTarget[f.key] || adopt.isPending} onClick={() => adopt.mutate({ f, cid: adoptTarget[f.key]! })}>Adopt</button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
