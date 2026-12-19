import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ItemStatus } from '@inventory/shared';
import { api, errorMessage, notAvailable, thumbUrl } from '../api';
import { keys, useItemLabelsEnabled, useSettings } from '../lib/queries';
import { useHotkey } from '../lib/hotkeys';
import { useToast } from '../lib/toast';
import { fmtDate, fmtMoney } from '../lib/format';
import type { ItemInput } from '../types';
import { Confirm, Crumbs, ErrorBox, Spinner } from '../components/Basics';
import { CategoryPicker } from '../components/CategoryPicker';
import { ContainerPickerModal } from '../components/ContainerPicker';
import { LabelPreview } from '../components/LabelPreview';
import { ParamsForm, ParamsRead } from '../components/ParamsForm';
import { Icon } from '../components/Icon';
import { PrintDialog } from '../components/PrintDialog';
import { QtyControl } from '../components/QtyControl';
import s from './ItemPage.module.css';

type Draft = Pick<ItemInput, 'name' | 'params' | 'notes' | 'description' | 'datasheet_url' | 'mpn' | 'manufacturer' | 'package' | 'tags' | 'min_quantity' | 'pack_quantity' | 'quantity_unit'>;

export default function ItemPage() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const settings = useSettings();
  const itemLabels = useItemLabelsEnabled(); // labels go on containers unless Settings → Labels says otherwise
  const q = useQuery({ queryKey: keys.item(id), queryFn: () => api.item(id) });
  const item = q.data;
  const [draft, setDraft] = useState<Draft>({});
  const [printing, setPrinting] = useState(false);
  const [moving, setMoving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [over, setOver] = useState(false);
  const [version, setVersion] = useState(0);
  const [editParams, setEditParams] = useState(false); // parameters are read until one is to be changed
  const nameRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setDraft({}); }, [item?.id, item?.updated_at]);
  useEffect(() => { setEditParams(false); }, [item?.id]);
  const dirty = Object.keys(draft).length > 0;
  const val = <K extends keyof Draft>(k: K): Draft[K] => (k in draft ? draft[k] : (item?.[k as keyof typeof item] as Draft[K]));
  const setD = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const invalidate = () => { qc.invalidateQueries({ queryKey: keys.item(id) }); qc.invalidateQueries({ queryKey: ['search'] }); qc.invalidateQueries({ queryKey: ['events'] }); setVersion((v) => v + 1); };
  const patch = useMutation({
    mutationFn: (body: ItemInput) => api.updateItem(id, body),
    onSuccess: () => { invalidate(); setDraft({}); setEditParams(false); },
    onError: (e) => toast.error(e, 'Save failed'),
  });
  const save = useCallback(() => {
    if (!dirty) return;
    const body: ItemInput = { ...draft };
    if ('name' in draft) { if (!draft.name?.trim()) { body.name = null; body.name_auto = true; } else body.name_auto = false; }
    patch.mutate(body);
  }, [dirty, draft, patch]);
  useHotkey('mod+s', (e) => { e.preventDefault(); save(); }, { inInputs: true });

  const quick = (body: ItemInput, msg?: string) => patch.mutate(body, { onSuccess: () => { if (msg) toast.ok(msg); } });
  const move = useMutation({
    mutationFn: (to: string | null) => api.moveItem(id, to),
    onSuccess: async (res) => {
      invalidate(); qc.invalidateQueries({ queryKey: ['containers'] });
      const evId = res.event_id ?? (await api.events(5)).find((e) => e.kind === 'item.moved' && e.target_id === id)?.id;
      toast.ok('Moved', evId ? { label: 'Undo', onClick: async () => { await api.undo(evId); invalidate(); } } : undefined);
    },
    onError: (e) => toast.error(e, 'Move failed'),
  });
  const del = useMutation({ mutationFn: () => api.deleteItem(id), onSuccess: () => { toast.ok('Item deleted'); qc.invalidateQueries({ queryKey: ['search'] }); nav('/'); }, onError: (e) => toast.error(e, 'Delete failed') });
  const dup = useMutation({ mutationFn: () => api.duplicateItem(id, { clear_primary: true }), onSuccess: (it) => { toast.ok('Duplicated'); nav(`/items/${it.id}`); }, onError: (e) => toast.error(e, 'Duplicate failed') });
  const upload = useMutation({
    mutationFn: (file: File) => api.uploadItemImage(id, file),
    onSuccess: () => { toast.ok('Image updated'); invalidate(); },
    onError: (e) => toast.error(e, 'Upload failed'),
  });
  const refresh = useMutation({
    mutationFn: () => api.refreshSuppliers(id),
    onSuccess: () => { toast.ok('Supplier data refreshed'); invalidate(); },
    onError: (e) => (notAvailable(e) ? toast.warn('Supplier refresh is not available yet (lookup milestone)') : toast.error(e, 'Refresh failed')),
  });
  const delSupplier = useMutation({ mutationFn: (sid: string) => api.deleteItemSupplier(id, sid), onSuccess: invalidate, onError: (e) => toast.error(e) });

  useHotkey('p', () => { if (itemLabels) setPrinting(true); });
  useHotkey('m', () => setMoving(true));
  useHotkey('e', (e) => { e.preventDefault(); nameRef.current?.focus(); nameRef.current?.select(); });

  const defaultSize = settings.data?.settings.find((x) => x.key === 'default_item_label_size_id')?.value ?? null;
  const schema = item?.schema ?? [];
  const params = (val('params') as Record<string, unknown> | undefined) ?? {};
  const tags = (val('tags') as string[] | undefined) ?? [];
  const [tagText, setTagText] = useState('');
  const img = useMemo(() => (item ? thumbUrl(item, 480) : null), [item]);

  // the details form stays folded while it has nothing in it
  const shownName = val('name') ?? '';
  useEffect(() => { const el = nameRef.current; if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; } }, [shownName, item?.id]);
  const hasDetails = !!(item && (item.mpn || item.manufacturer || item.package || item.datasheet_url || item.description || item.notes || item.tags?.length || item.pack_quantity != null));

  if (q.isLoading) return <div className="page"><Spinner label="Loading item…" /></div>;
  if (q.error || !item) return <div className="page"><ErrorBox error={q.error ?? new Error('Not found')} prefix="Item" /></div>;

  return (
    <div className="page">
      <div className="row small muted" style={{ marginBottom: 8 }}>
        <Link to="/">Search</Link><span className="faint">›</span>
        {item.container_crumbs?.length ? <Crumbs crumbs={item.container_crumbs} code="none" /> : <span className="faint">unplaced</span>}
        <span className="spacer" />
        <span className="code" title="short code">{item.short_code}</span>
      </div>

      <div className={itemLabels ? 'split right' : s.single}>
        <div className="col" style={{ gap: 14 }}>
          <div className={s.head}>
            <div
              className={`${s.image} ${img ? '' : s.noImage} ${over ? s.over : ''}`} title={img ? 'Click or drop a picture to replace it' : 'Click or drop a picture to add one'} role="button" tabIndex={0}
              onClick={() => fileRef.current?.click()} onKeyDown={(e) => { if (e.key === 'Enter') fileRef.current?.click(); }}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) upload.mutate(f); }}
            >
              {upload.isPending ? <Spinner /> : img ? <img src={`${img}&v=${version}`} alt={item.name} /> : <span><Icon name="image-outline" size={20} /><br />Add a picture</span>}
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = ''; }} />
            </div>
            <div className="col grow" style={{ gap: 8 }}>
              {/* a box that grows with the name: a long one wraps instead of running off the edge */}
              <textarea ref={nameRef} rows={1} className={s.name} value={val('name') ?? ''} onChange={(e) => setD('name', e.target.value.replace(/\n/g, ' '))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } }} aria-label="Name" />
              <div className="row small muted">
                <span title={item.name_auto ? 'Composed from the category and the parameters; it follows them when they change' : 'Typed by hand'}>{item.name_auto ? 'Named from its parameters' : 'Name typed by hand'}</span>
                {!item.name_auto && <button className="ghost sm" onClick={() => quick({ name: null, name_auto: true }, 'Name regenerated')}>name it from its parameters</button>}
                {itemLabels && item.primary_value && <span>· on its label: <b>{item.primary_value}</b></span>}
                <span className="spacer" />
                <select value={item.status} onChange={(e) => quick({ status: e.target.value as ItemStatus })} aria-label="Status" className={item.status === 'active' ? s.quiet : ''}>
                  {(['active', 'depleted', 'archived'] as const).map((st) => <option key={st} value={st}>{st === 'active' ? 'In use' : st === 'depleted' ? 'Used up' : 'Archived'}</option>)}
                </select>
              </div>
              <div className="row">
                <span className="muted small">Category</span>
                <div className="grow"><CategoryPicker value={item.category_id} onChange={(cid) => quick({ category_id: cid }, 'Category changed')} /></div>
              </div>
              <div className="row">
                <span className="muted small">Quantity</span>
                <QtyControl id={id} quantity={item.quantity} size="lg" onChanged={() => setVersion((v) => v + 1)} />
                <input value={val('quantity_unit') ?? ''} onChange={(e) => setD('quantity_unit', e.target.value)} style={{ width: 70 }} aria-label="Unit" />
                <span className="row nowrap"><span className="muted small" title="Tell me when there are fewer than this">at least</span>
                  <input type="number" value={val('min_quantity') ?? ''} onChange={(e) => setD('min_quantity', e.target.value === '' ? null : Number(e.target.value))} style={{ width: 70 }} aria-label="Minimum quantity" /></span>
              </div>
              <div className="row">
                <span className="muted small">Location</span>
                {item.container_crumbs?.length ? <Crumbs crumbs={item.container_crumbs} code="last" /> : <span className="faint">unplaced</span>}
                <button className="sm" onClick={() => setMoving(true)}>Move… <kbd>M</kbd></button>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="row" style={{ marginBottom: 6 }}>
              <h3 style={{ margin: 0 }}>Parameters</h3>
              <span className="spacer" />
              <button className="sm" onClick={() => setEditParams((v) => !v)}>{editParams ? 'Done' : 'Change'}</button>
            </div>
            {editParams
              ? <ParamsForm schema={schema} fields={item.form?.fields} params={params} onChange={(p) => setD('params', p)} categoryId={item.category_id} extraKeys={item.form?.extraKeys} chipLimit={8} />
              : <ParamsRead schema={schema} params={params} onEdit={() => setEditParams(true)} />}
          </div>

          <details className={`card ${s.fold}`} open={hasDetails || undefined}>
            <summary><h3>Details</h3>{!hasDetails && <span className="small faint"> part number, package, datasheet, notes, tags: none yet</span>}</summary>
            <div className="form-grid">
              <label className="lbl" htmlFor="f-mpn">MPN</label>
              <div className="row"><input id="f-mpn" value={val('mpn') ?? ''} onChange={(e) => setD('mpn', e.target.value)} /><input value={val('manufacturer') ?? ''} onChange={(e) => setD('manufacturer', e.target.value)} placeholder="manufacturer" aria-label="Manufacturer" /></div>
              <label className="lbl" htmlFor="f-pkg">Package</label>
              <input id="f-pkg" value={val('package') ?? ''} onChange={(e) => setD('package', e.target.value)} style={{ maxWidth: 200 }} />
              <label className="lbl" htmlFor="f-ds">Datasheet</label>
              <div className="row"><input id="f-ds" type="url" value={val('datasheet_url') ?? ''} onChange={(e) => setD('datasheet_url', e.target.value)} className="grow" />{item.datasheet_url && <a href={item.datasheet_url} target="_blank" rel="noreferrer" className="btn sm">Open</a>}</div>
              <label className="lbl" htmlFor="f-desc">Description</label>
              <input id="f-desc" value={val('description') ?? ''} onChange={(e) => setD('description', e.target.value)} />
              <label className="lbl" htmlFor="f-notes">Notes</label>
              <textarea id="f-notes" value={val('notes') ?? ''} onChange={(e) => setD('notes', e.target.value)} />
              <div className="lbl">Tags</div>
              <div className={s.tags}>
                {tags.map((t) => <span key={t} className={s.tag}>{t}<button onClick={() => setD('tags', tags.filter((x) => x !== t))} aria-label={`Remove tag ${t}`}><Icon name="close" size={12} /></button></span>)}
                <input value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="add tag…" style={{ width: 120, minHeight: 26 }}
                  onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ',') && tagText.trim()) { e.preventDefault(); if (!tags.includes(tagText.trim())) setD('tags', [...tags, tagText.trim()]); setTagText(''); } }} />
              </div>
              <label className="lbl" htmlFor="f-pack">Pack qty</label>
              <input id="f-pack" type="number" value={val('pack_quantity') ?? ''} onChange={(e) => setD('pack_quantity', e.target.value === '' ? null : Number(e.target.value))} style={{ width: 100 }} />
            </div>
          </details>

          <div className="card">
            <div className="row" style={{ marginBottom: 6 }}>
              <h3 style={{ margin: 0 }}>Suppliers</h3>
              <span className="spacer" />
              <button className="sm" onClick={() => refresh.mutate()} disabled={refresh.isPending || (!item.mpn && !item.suppliers?.length)}>{refresh.isPending ? 'Refreshing…' : 'Refresh'}</button>
              <Link to={`/lookup?q=${encodeURIComponent(item.mpn ?? item.name)}`} className="btn sm">Lookup</Link>
            </div>
            {!item.suppliers?.length && <div className="small faint">No supplier links yet.</div>}
            {!!item.suppliers?.length && (
              <table className="grid">
                <thead><tr><th>Supplier</th><th>Part no.</th><th className="num">Price</th><th>Stock</th><th>Seen</th><th></th></tr></thead>
                <tbody>
                  {item.suppliers.map((sp) => (
                    <tr key={sp.id}>
                      <td>{sp.supplier}</td>
                      <td>{sp.url ? <a href={sp.url} target="_blank" rel="noreferrer">{sp.supplier_part_number ?? 'link'}</a> : sp.supplier_part_number}</td>
                      <td className="num">{fmtMoney(sp.unit_price, sp.currency)}{sp.price_qty ? <span className="faint small"> @{sp.price_qty}</span> : null}</td>
                      <td>{sp.stock_hint ?? ''}</td>
                      <td className="small faint">{fmtDate(sp.last_seen_at, false)}</td>
                      <td className="actions"><button className="ghost sm" onClick={() => delSupplier.mutate(sp.id)} aria-label="Remove supplier"><Icon name="close" /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="row">
            <button className="sm" onClick={() => dup.mutate()} title="Duplicate with the primary value cleared">Duplicate</button>
            <Link to={`/items/new?category=${item.category_id ?? ''}&container=${item.container_id ?? ''}`} className="btn sm">Add similar</Link>
            <span className="spacer" />
            <button className="ghost sm danger" onClick={() => setDeleting(true)}><Icon name="trash-outline" /> Delete…</button>
          </div>
          <div className="row small faint">
            <span>Added {fmtDate(item.created_at, false)} ({item.source}) · changed {fmtDate(item.updated_at)}</span>
            <span className="spacer" />
            <a href={`/q/${item.short_code}`} target="_blank" rel="noreferrer" className="muted">/q/{item.short_code}</a>
            <a href={`/api/items/${item.id}`} target="_blank" rel="noreferrer" className="muted">Raw data</a>
          </div>

          {dirty && (
            <div className={s.savebar}>
              <span>Unsaved changes</span>
              <span className="spacer" />
              <button onClick={() => setDraft({})}>Discard</button>
              <button className="primary" onClick={save} disabled={patch.isPending}>{patch.isPending ? 'Saving…' : 'Save'} <kbd>⌘S</kbd></button>
            </div>
          )}
        </div>

        {itemLabels && (
          <aside className="card">
            <h3>Label</h3>
            <LabelPreview kind="item" id={id} defaultSizeId={defaultSize} version={`${item.updated_at}-${version}`} />
            <div className="small faint" style={{ marginTop: 6 }}>{item.label_printed_at ? `Last printed ${fmtDate(item.label_printed_at)}` : 'Never printed'} · <kbd>P</kbd> print</div>
          </aside>
        )}
      </div>

      {printing && itemLabels && <PrintDialog targets={[{ kind: 'item', id }]} sizeId={defaultSize} onClose={() => setPrinting(false)} />}
      {moving && <ContainerPickerModal allowNone currentId={item.container_id} onClose={() => setMoving(false)} onPick={(to) => { setMoving(false); move.mutate(to); }} />}
      <Confirm open={deleting} title={`Delete “${item.name}”?`} body="This removes the item and its supplier links." confirmLabel="Delete" danger onCancel={() => setDeleting(false)} onConfirm={() => { setDeleting(false); del.mutate(); }} />
      {patch.error && <div className="error-box" style={{ marginTop: 8 }}>{errorMessage(patch.error)}</div>}
    </div>
  );
}
