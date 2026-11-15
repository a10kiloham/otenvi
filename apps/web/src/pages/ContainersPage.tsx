import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Container } from '@inventory/shared';
import { api } from '../api';
import { keys, useAllLabelSizes, useContainerTree, useItemLabelsEnabled, useKinds, useLabelSizes } from '../lib/queries';
import { useHotkey } from '../lib/hotkeys';
import { useToast } from '../lib/toast';
import { fmtDate } from '../lib/format';
import type { ContainerInput, ContainerNode } from '../types';
import { Confirm, Crumbs, ErrorBox, Modal, Spinner } from '../components/Basics';
import { ItemsGrid } from '../components/ItemsGrid';
import { ContainerSelect } from '../components/ContainerPicker';
import { ContainerTree, kindIcon } from '../components/ContainerTree';
import { LabelPreview } from '../components/LabelPreview';
import { PrintDialog } from '../components/PrintDialog';
import s from './ContainersPage.module.css';

export default function ContainersPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const tree = useContainerTree();
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState<{ mode: 'create'; parentId: string | null } | { mode: 'edit'; container: Container } | null>(null);

  const invalidateTree = () => { qc.invalidateQueries({ queryKey: ['containers'] }); qc.invalidateQueries({ queryKey: ['container'] }); qc.invalidateQueries({ queryKey: ['search'] }); };
  const move = useMutation({
    mutationFn: ({ id: cid, parent }: { id: string; parent: string | null }) => api.moveContainer(cid, parent),
    onSuccess: async (c) => {
      invalidateTree();
      const evId = c.event_id ?? (await api.events(5)).find((e) => e.kind === 'container.moved' && e.target_id === c.id)?.id;
      toast.ok(`Moved ${c.name}`, evId ? { label: 'Undo', onClick: async () => { await api.undo(evId); invalidateTree(); } } : undefined);
    },
    onError: (e) => toast.error(e, 'Move failed'),
  });

  return (
    <div className="page wide">
      <div className="split">
        <aside className={`card ${s.side}`}>
          <div className="row" style={{ marginBottom: 8 }}>
            <input placeholder="Filter containers…" value={filter} onChange={(e) => setFilter(e.target.value)} className="grow" aria-label="Filter containers" />
            <button className="sm primary" onClick={() => setEditing({ mode: 'create', parentId: id ?? null })} title="New container">+</button>
          </div>
          {tree.isLoading && <Spinner />}
          {tree.error && <ErrorBox error={tree.error} />}
          {tree.data && (
            <ContainerTree nodes={tree.data} selectedId={id} onSelect={(n) => nav(`/containers/${n.id}`)} onMove={(cid, parent) => move.mutate({ id: cid, parent })} allowRoot filter={filter} defaultExpandDepth={2} />
          )}
          <div className="small faint" style={{ marginTop: 8 }}>Drag a container onto another to move it. Counts are items in the subtree.</div>
        </aside>
        <section>
          {id ? <ContainerDetail id={id} onEdit={(c) => setEditing({ mode: 'edit', container: c })} onCreateChild={() => setEditing({ mode: 'create', parentId: id })} />
            : <Overview onCreate={() => setEditing({ mode: 'create', parentId: null })} nodes={tree.data ?? []} />}
        </section>
      </div>
      {editing && <ContainerForm state={editing} onClose={() => setEditing(null)} onSaved={(c) => { setEditing(null); invalidateTree(); nav(`/containers/${c.id}`); }} />}
    </div>
  );
}

function Overview({ onCreate, nodes }: { onCreate: () => void; nodes: ContainerNode[] }) {
  const total = nodes.reduce((a, n) => a + n.subtree_item_count, 0);
  return (
    <div className="card">
      <h1>Containers</h1>
      <p className="muted">Pick a container in the tree to see what is inside, print its label, or add items to it. {nodes.length} top-level · {total} items placed.</p>
      <button className="primary" onClick={onCreate}>New container</button>
    </div>
  );
}

function ContainerDetail({ id, onEdit, onCreateChild }: { id: string; onEdit: (c: Container) => void; onCreateChild: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const nav = useNavigate();
  const kinds = useKinds();
  const itemLabels = useItemLabelsEnabled();
  const [subtree, setSubtree] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [moving, setMoving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [moveTo, setMoveTo] = useState<string | null>(null);
  const [delMode, setDelMode] = useState<'move' | 'force'>('move');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [printItems, setPrintItems] = useState(false);
  const detail = useQuery({ queryKey: keys.container(id), queryFn: () => api.container(id) });
  const contents = useQuery({ queryKey: keys.contents(id, subtree), queryFn: () => api.contents(id, { subtree }) });
  useEffect(() => { setSelected(new Set()); }, [id]);
  useHotkey('p', () => setPrinting(true));
  useHotkey('m', () => setMoving(true));
  const c = detail.data;
  const kind = kinds.data?.find((k) => k.id === c?.kind);
  // explicit size on the container → kind default → 3x3 (the server resolves the same way)
  const defaultSize = c?.label_size_id ?? kind?.default_label_size_id ?? 'ls_3x3';
  const invalidate = () => { qc.invalidateQueries({ queryKey: ['containers'] }); qc.invalidateQueries({ queryKey: ['container'] }); qc.invalidateQueries({ queryKey: ['search'] }); qc.invalidateQueries({ queryKey: ['stats'] }); };
  const del = useMutation({
    mutationFn: () => api.deleteContainer(id, delMode === 'force' ? { force: true } : { move_to: moveTo ?? c?.parent_id ?? null }),
    onSuccess: () => { toast.ok('Container deleted'); invalidate(); nav(c?.parent_id ? `/containers/${c.parent_id}` : '/containers'); },
    onError: (e) => toast.error(e, 'Delete failed'),
  });
  const moveC = useMutation({
    mutationFn: (parent: string | null) => api.moveContainer(id, parent),
    onSuccess: () => { toast.ok('Container moved'); invalidate(); setMoving(false); },
    onError: (e) => toast.error(e, 'Move failed'),
  });
  const descendants = useMemo(() => { const set = new Set<string>([id]); const walk = (n: ContainerNode) => { set.add(n.id); n.children.forEach(walk); }; const node = findIn(qc.getQueryData<ContainerNode[]>(keys.containerTree) ?? [], id); if (node) walk(node); return set; }, [id, qc, contents.data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (detail.isLoading) return <Spinner label="Loading container…" />;
  if (detail.error || !c) return <ErrorBox error={detail.error ?? new Error('Not found')} prefix="Container" />;
  const items = contents.data?.items ?? [];

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row small muted"><Crumbs crumbs={c.crumbs.slice(0, -1)} /> {c.crumbs.length > 1 && <span className="faint">›</span>} <span className="code">{c.short_code}</span></div>
      <div className="split right" style={{ gap: 12 }}>
        <div className="col" style={{ gap: 12 }}>
          <div className="row">
            <h1 style={{ margin: 0 }}>{kindIcon(c.kind)} {c.name}</h1>
            <span className="badge">{c.kind}</span>
            {c.zone_code && c.has_label !== false && <span className="badge accent">{c.zone_code}</span>}
            <span className="spacer" />
            <Link to={`/items/new?container=${c.id}`} className="btn primary sm">+ Add item here</Link>
            <button className="sm" onClick={onCreateChild}>+ Sub-container</button>
            <button className="sm" onClick={() => onEdit(c)}>Edit</button>
            <button className="sm" onClick={() => setMoving(true)}>Move… <kbd>M</kbd></button>
            <button className="sm danger" onClick={() => setDeleting(true)}>Delete</button>
          </div>
          {(c.content_hint || c.description) && <p className="muted" style={{ margin: 0 }}>{c.content_hint}{c.description ? ` — ${c.description}` : ''}</p>}
          {c.summary?.groups?.length > 0 && (
            <div className={s.groups}>
              {c.summary.groups.map((g, i) => <span key={i} className="badge" title={g.packages?.join(', ')}>{g.label} · {g.count} ({g.qty})</span>)}
            </div>
          )}

          {contents.data && contents.data.children.length > 0 && (
            <div>
              <h3 className="muted small" style={{ textTransform: 'uppercase' }}>Containers inside</h3>
              <div className={s.kids}>
                {contents.data.children.map((k) => (
                  <Link key={k.id} to={`/containers/${k.id}`} className={`card ${s.kid}`}>
                    <b>{kindIcon(k.kind)} {k.name} <span className="code">{k.short_code}</span></b>
                    <span className="small muted">{k.content_hint ?? k.kind}</span>
                    <span className="small faint">{k.item_count ?? 0} items{k.child_count ? ` · ${k.child_count} containers` : ''}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          <div className="card pad0">
            <div className="row" style={{ padding: '8px 10px' }}>
              <h3 style={{ margin: 0 }}>Items <span className="faint">({contents.data?.total ?? '…'})</span></h3>
              <label className="small"><input type="checkbox" checked={subtree} onChange={(e) => setSubtree(e.target.checked)} /> include sub-containers</label>
              <span className="spacer" />
              {selected.size > 0 && <><span className="small">{selected.size} selected</span>{itemLabels && <button className="sm" onClick={() => setPrintItems(true)}>Print labels</button>}<button className="ghost sm" onClick={() => setSelected(new Set())}>Clear</button></>}
            </div>
            {contents.isLoading && <div style={{ padding: 10 }}><Spinner /></div>}
            {contents.error && <ErrorBox error={contents.error} />}
            {items.length === 0 && !contents.isLoading && <div className="empty">Nothing here yet. <Link to={`/items/new?container=${c.id}`}>Add the first item</Link>.</div>}
            {items.length > 0 && <ItemsGrid items={items} selected={selected} onSelectedChange={setSelected} showWhere={subtree} />}
          </div>
        </div>
        <aside className="col" style={{ gap: 12 }}>
          {c.has_label === false ? <div className="card small faint">A {c.kind} is a place, so no label is made for it. Labels go on the containers inside.</div> : (
          <div className="card">
            <h3>Label</h3>
            <LabelPreview kind="container" id={id} defaultSizeId={defaultSize} version={`${c.updated_at}-${contents.data?.total ?? ""}`} />
            <div className="small faint" style={{ marginTop: 6 }}>{c.label_printed_at ? `Last printed ${fmtDate(c.label_printed_at)}` : 'Never printed'}</div>
          </div>
          )}
          <div className="card small">
            <div className="col" style={{ gap: 4 }}>
              <span><span className="muted">Items here:</span> {c.summary?.item_count ?? c.item_count ?? 0} · <span className="muted">in subtree:</span> {c.summary?.subtree_item_count ?? '—'}</span>
              <a href={`/q/${c.short_code}`} target="_blank" rel="noreferrer">QR link /q/{c.short_code}</a>
              <span className="faint">created {fmtDate(c.created_at, false)}</span>
            </div>
          </div>
        </aside>
      </div>

      {printing && <PrintDialog targets={[{ kind: 'container', id }]} sizeId={defaultSize} onClose={() => setPrinting(false)} />}
      {printItems && itemLabels && <PrintDialog targets={[...selected].map((i) => ({ kind: 'item' as const, id: i }))} onClose={() => setPrintItems(false)} onPrinted={() => setSelected(new Set())} />}
      {moving && (
        <Modal title={`Move “${c.name}” to…`} onClose={() => setMoving(false)}>
          <ContainerSelect value={c.parent_id} onChange={(p) => moveC.mutate(p)} excludeIds={descendants} style={{ width: '100%' }} />
          <p className="small faint" style={{ marginTop: 8 }}>Choose "none" to make it a top-level container. You can also drag it in the tree.</p>
        </Modal>
      )}
      <Confirm open={deleting} title={`Delete “${c.name}”?`} confirmLabel="Delete" danger onCancel={() => setDeleting(false)} onConfirm={() => { setDeleting(false); del.mutate(); }}>
        <div className="col">
          <label><input type="radio" checked={delMode === 'move'} onChange={() => setDelMode('move')} /> Move its contents (items and sub-containers) to:</label>
          <ContainerSelect value={moveTo ?? c.parent_id} onChange={setMoveTo} excludeIds={descendants} />
          <label><input type="radio" checked={delMode === 'force'} onChange={() => setDelMode('force')} /> <span style={{ color: 'var(--danger)' }}>Delete everything inside too</span></label>
        </div>
      </Confirm>
    </div>
  );
}

function findIn(nodes: ContainerNode[], id: string): ContainerNode | null {
  for (const n of nodes) { if (n.id === id) return n; const c = findIn(n.children, id); if (c) return c; }
  return null;
}

function ContainerForm({ state, onClose, onSaved }: { state: { mode: 'create'; parentId: string | null } | { mode: 'edit'; container: Container }; onClose: () => void; onSaved: (c: Container) => void }) {
  const kinds = useKinds();
  const sizes = useLabelSizes();
  const allSizes = useAllLabelSizes();
  const toast = useToast();
  const existing = state.mode === 'edit' ? state.container : null;
  const [f, setF] = useState<ContainerInput & { name: string }>({
    name: existing?.name ?? '', kind: existing?.kind ?? 'box', parent_id: existing ? existing.parent_id : state.mode === 'create' ? state.parentId : null,
    zone_code: existing?.zone_code ?? '', content_hint: existing?.content_hint ?? '', description: existing?.description ?? '', label_size_id: existing?.label_size_id ?? null, tags: existing?.tags ?? [],
  });
  const m = useMutation({
    mutationFn: () => {
      const body = { ...f, zone_code: f.zone_code || null, content_hint: f.content_hint || null, description: f.description || null, label_size_id: f.label_size_id || null };
      return existing ? api.updateContainer(existing.id, body) : api.createContainer(body);
    },
    onSuccess: (c) => { toast.ok(existing ? 'Container updated' : `Created ${c.name}`); onSaved(c); },
    onError: (e) => toast.error(e, 'Save failed'),
  });
  const kindDefault = kinds.data?.find((k) => k.id === f.kind)?.default_label_size_id ?? 'ls_3x3';
  // offered sizes, plus a hidden size when this container still has it set
  const sizeOptions = [...(sizes.data ?? []), ...((f.label_size_id && !sizes.data?.some((z) => z.id === f.label_size_id)) ? (allSizes.data ?? []).filter((z) => z.id === f.label_size_id) : [])];
  return (
    <Modal title={existing ? `Edit ${existing.name}` : 'New container'} onClose={onClose}>
      <form className="form-grid" onSubmit={(e) => { e.preventDefault(); if (f.name.trim()) m.mutate(); }}>
        <label className="lbl" htmlFor="c-name">Name</label>
        <input id="c-name" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
        <label className="lbl" htmlFor="c-kind">Kind</label>
        <select id="c-kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
          {kinds.data?.map((k) => <option key={k.id} value={k.id}>{kindIcon(k.id)} {k.name}</option>)}
        </select>
        <label className="lbl" htmlFor="c-parent">Parent</label>
        <ContainerSelect id="c-parent" value={f.parent_id} onChange={(p) => setF({ ...f, parent_id: p })} excludeIds={existing ? new Set([existing.id]) : undefined} />
        <label className="lbl" htmlFor="c-zone">Zone code</label>
        <input id="c-zone" value={f.zone_code ?? ''} onChange={(e) => setF({ ...f, zone_code: e.target.value })} placeholder="e.g. S1, C5 (the big number on the label)" style={{ maxWidth: 260 }} />
        <label className="lbl" htmlFor="c-hint">Content hint</label>
        <input id="c-hint" value={f.content_hint ?? ''} onChange={(e) => setF({ ...f, content_hint: e.target.value })} placeholder="one or two lines on the label, e.g. “SMD passives 0402-1206”; blank = top categories / sub-containers" />
        <label className="lbl" htmlFor="c-desc">Description</label>
        <input id="c-desc" value={f.description ?? ''} onChange={(e) => setF({ ...f, description: e.target.value })} />
        <label className="lbl" htmlFor="c-size">Label size</label>
        <select id="c-size" value={f.label_size_id ?? ''} onChange={(e) => setF({ ...f, label_size_id: e.target.value || null })}>
          <option value="">Kind default ({(allSizes.data ?? sizes.data)?.find((sz) => sz.id === kindDefault)?.name ?? kindDefault})</option>
          {sizeOptions.map((sz) => <option key={sz.id} value={sz.id}>{sz.name}</option>)}
        </select>
        <div />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={m.isPending || !f.name.trim()}>{existing ? 'Save' : 'Create'}</button>
        </div>
      </form>
    </Modal>
  );
}
