import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { LabelSize, Printer, PrintJob } from '@inventory/shared';
import { api, isMediaMismatch, notAvailable, subscribe } from '../api';
import { useAllLabelSizes, useItemLabelsEnabled, useKinds, useLabelSizes, usePrinters, useSettings, useTaxonomy } from '../lib/queries';
import { useToast } from '../lib/toast';
import { fmtDate, groupBy, downloadUrl } from '../lib/format';
import type { LabelDesign, QueueEntry } from '../types';
import { ErrorBox, Modal, Spinner } from '../components/Basics';
import { CategoryPicker } from '../components/CategoryPicker';
import { ContainerSelect } from '../components/ContainerPicker';
import { mediaMatches, pickPrinter, sizeName } from '../components/PrintDialog';
import s from './LabelsPage.module.css';

type Tab = 'queue' | 'jobs' | 'gallery';
const entryKey = (e: QueueEntry) => `${e.kind}:${e.id}`;

export default function LabelsPage() {
  const [tab, setTab] = useState<Tab>('queue');
  return (
    <div className="page wide">
      <div className="page-head"><h1>Labels</h1><span className="muted">Print queue, bulk printing, job log and the design gallery.</span></div>
      <div className="tabs" role="tablist">
        {(['queue', 'jobs', 'gallery'] as Tab[]).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t === 'queue' ? 'Print queue' : t === 'jobs' ? 'Recent jobs' : 'Label gallery'}</button>)}
      </div>
      {tab === 'queue' && <Queue />}
      {tab === 'jobs' && <Jobs />}
      {tab === 'gallery' && <Gallery />}
    </div>
  );
}

function Queue() {
  const [category, setCategory] = useState<string | null>(null);
  const [container, setContainer] = useState<string | null>(null);
  const [after, setAfter] = useState('');
  const sizes = useAllLabelSizes(); // queue groups may be hidden sizes still set on containers
  const printers = usePrinters();
  const kinds = useKinds();
  const settings = useSettings();
  const itemLabels = useItemLabelsEnabled();
  const [withItems, setWithItems] = useState(false);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['print', 'queue', category, container, after, withItems], queryFn: () => api.printQueue({ category: category ?? undefined, container: container ?? undefined, created_after: after || undefined, items: withItems ? '1' : undefined }) });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [printerBySize, setPrinterBySize] = useState<Record<string, string>>({});
  const [job, setJob] = useState<{ targets: Array<{ kind: 'item' | 'container'; id: string }>; printer_id: string; size_id: string } | null>(null);
  const defaultItemSize = settings.data?.settings.find((x) => x.key === 'default_item_label_size_id')?.value ?? sizes.data?.find((z) => z.variant === 'item')?.id ?? '';

  const entries: QueueEntry[] = useMemo(() => {
    if (!q.data) return [];
    const kindDefault = (k: string | undefined) => kinds.data?.find((x) => x.id === k)?.default_label_size_id ?? '';
    const fromGroups = q.data.groups?.flatMap((g) => g.entries.map((e) => ({ ...e, size_id: e.size_id ?? e.label_size_id ?? g.size_id }))) ?? [];
    const list = fromGroups.length ? fromGroups : [...(q.data.items ?? []).map((e) => ({ ...e, kind: 'item' as const })), ...(q.data.containers ?? []).map((e) => ({ ...e, kind: 'container' as const }))];
    return list.map((e) => ({ ...e, size_id: e.size_id ?? e.label_size_id ?? (e.kind === 'item' ? defaultItemSize : kindDefault((e as QueueEntry & { container_kind?: string }).container_kind) || 'ls_3x3') ?? '' }));
  }, [q.data, kinds.data, defaultItemSize]);
  const bySize = groupBy(entries, (e) => e.size_id ?? '');
  const sizeOrder = Object.keys(bySize).sort((a, b) => (sizes.data?.findIndex((z) => z.id === a) ?? 0) - (sizes.data?.findIndex((z) => z.id === b) ?? 0));
  useEffect(() => { setSelected((sel) => new Set([...sel].filter((k) => entries.some((e) => entryKey(e) === k)))); }, [entries]);

  const printerFor = (sizeId: string): Printer | undefined => printers.data?.find((p) => p.id === printerBySize[sizeId]) ?? pickPrinter(printers.data, sizeId, sizes.data);
  const toggle = (k: string) => setSelected((sel) => { const n = new Set(sel); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const setMany = (ks: string[], on: boolean) => setSelected((sel) => { const n = new Set(sel); ks.forEach((k) => (on ? n.add(k) : n.delete(k))); return n; });
  const selectedEntries = entries.filter((e) => selected.has(entryKey(e)));
  const selTargets = selectedEntries.map((e) => ({ kind: e.kind, id: e.id }));

  const printSize = (sizeId: string) => {
    const list = bySize[sizeId].filter((e) => selected.has(entryKey(e)));
    const pr = printerFor(sizeId);
    if (!list.length || !pr) return;
    setJob({ targets: list.map((e) => ({ kind: e.kind, id: e.id })), printer_id: pr.id, size_id: sizeId });
  };

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row card" style={{ padding: '8px 12px' }}>
        <span className="muted small">Filter:</span>
        <CategoryPicker value={category} onChange={(id) => setCategory(id)} placeholder="any category" />
        <ContainerSelect value={container} onChange={setContainer} />
        <label className="small">added after <input type="date" value={after} onChange={(e) => setAfter(e.target.value)} /></label>
        {!itemLabels && <label className="small" title="Labels go on containers; tick to also list unprinted items"><input type="checkbox" checked={withItems} onChange={(e) => setWithItems(e.target.checked)} /> include items</label>}
        <span className="spacer" />
        <button className="sm" onClick={() => setMany(entries.map(entryKey), true)}>Select all</button>
        <button className="sm" onClick={() => setSelected(new Set())}>None</button>
        <button className="sm" disabled={!selTargets.length} onClick={() => downloadUrl(api.exportZplUrl(selTargets), 'labels.zpl')} title="One .zpl file for the selection (nc <ip> 9100 < labels.zpl)">Download .zpl</button>
        <button className="sm" disabled={!selTargets.length} onClick={() => downloadUrl(api.exportCsvUrl(selTargets), 'labels.csv')} title="One row per label with every label field (ZebraDesigner)">Download CSV</button>
      </div>
      {q.isLoading && <Spinner label="Loading queue…" />}
      {q.error && <ErrorBox error={q.error} prefix="Print queue" />}
      {q.data?.note && entries.length === 0 && <div className="notice">{q.data.note}</div>}
      {q.data && entries.length === 0 && !q.data.note && <div className="empty">Nothing waiting to be printed.</div>}
      {sizeOrder.map((sizeId) => {
        const list = bySize[sizeId];
        const keysHere = list.map(entryKey);
        const nSel = keysHere.filter((k) => selected.has(k)).length;
        const pr = printerFor(sizeId);
        const byCat = groupBy(list, (e) => e.category_path ?? e.category_code ?? (e.kind === 'container' ? 'Containers' : 'Uncategorised'));
        return (
          <div key={sizeId} className={`card pad0 ${s.group}`}>
            <div className={s.groupHead}>
              <b>{sizeName(sizes.data, sizeId)}</b>
              <span className="muted small">{list.length} label{list.length === 1 ? '' : 's'}</span>
              <button className="ghost sm" onClick={() => setMany(keysHere, nSel !== keysHere.length)}>{nSel === keysHere.length ? 'none' : 'all'}</button>
              <span className="spacer" />
              <label className="small">printer
                <select value={pr?.id ?? ''} onChange={(e) => setPrinterBySize((m) => ({ ...m, [sizeId]: e.target.value }))} className="sm">
                  {printers.data?.map((p) => <option key={p.id} value={p.id}>{p.name}{mediaMatches(p, sizeId, sizes.data) ? ' ✓ loaded' : p.loaded_label_size_id ? ` (${sizeName(sizes.data, p.loaded_label_size_id)} loaded)` : ''}</option>)}
                </select>
              </label>
              <button className="primary sm" disabled={!nSel || !pr} onClick={() => printSize(sizeId)}>Print selected ({nSel})</button>
            </div>
            {Object.entries(byCat).map(([cat, rows]) => (
              <div key={cat}>
                <div className={s.catHead}>{cat} <span className="faint">· {rows.length}</span></div>
                {rows.map((e) => {
                  const k = entryKey(e);
                  return (
                    <div key={k} className={s.row}>
                      <input type="checkbox" checked={selected.has(k)} onChange={() => toggle(k)} aria-label={`Select ${e.name}`} />
                      <MiniPreview kind={e.kind} id={e.id} size={sizeId} />
                      <div className="ellipsis">
                        <Link to={e.kind === 'item' ? `/items/${e.id}` : `/containers/${e.id}`}>{e.primary_value ? <b>{e.primary_value} </b> : null}{e.name}</Link>
                        <div className="small faint">{e.short_code}{e.container_path ? ` · ${e.container_path}` : ''}{e.created_at ? ` · ${fmtDate(e.created_at, false)}` : ''}</div>
                      </div>
                      <span className="badge">{e.kind}</span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        );
      })}
      {job && <BulkProgress {...job} sizes={sizes.data} onClose={(printed) => { setJob(null); if (printed) { qc.invalidateQueries({ queryKey: ['print'] }); setSelected(new Set()); } }} />}
    </div>
  );
}

function MiniPreview({ kind, id, size }: { kind: 'item' | 'container'; id: string; size: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <div className={s.mini} style={{ display: 'grid', placeItems: 'center', color: 'var(--fg-faint)', fontSize: 10 }}>n/a</div>;
  return <img className={s.mini} src={api.labelSvgUrl(kind, id, size || undefined)} alt="" loading="lazy" onError={() => setFailed(true)} />;
}

function BulkProgress({ targets, printer_id, size_id, sizes, onClose }: { targets: Array<{ kind: 'item' | 'container'; id: string }>; printer_id: string; size_id: string; sizes?: LabelSize[]; onClose: (printed: boolean) => void }) {
  const [done, setDone] = useState(0);
  const [log, setLog] = useState<string[]>([]);
  const [state, setState] = useState<'running' | 'done' | 'error' | 'mismatch'>('running');
  const [confirmed, setConfirmed] = useState(false);
  const toast = useToast();
  const started = useRef(false);
  const labelOf = (v: LabelSize | string | null) => (!v ? 'unknown' : typeof v === 'string' ? sizeName(sizes, v) : v.name);
  useEffect(() => {
    if (started.current) return; started.current = true;
    const h = subscribe(api.printStreamUrl(targets, printer_id, size_id), (name, data) => {
      const d = (data ?? {}) as Record<string, unknown>;
      if (name === 'mismatch' || d.code === 'media_mismatch') { setState('mismatch'); setLog((l) => [...l, `Printer has ${labelOf((d.loaded as any) ?? null)} loaded, labels want ${labelOf((d.requested as any) ?? null)}`]); h.close(); return; }
      if (name === 'result') { if (typeof d.sent === 'number') setDone(d.sent); if (d.error) { setLog((l) => [...l, String(d.error)]); setState('error'); } else setState('done'); h.close(); return; }
      if (name === 'done' || d.done === true) { if (typeof d.sent === 'number') setDone(d.sent); else setDone(targets.length); setState((st) => (st === 'running' ? 'done' : st)); return; }
      if (name === 'error' || (d.error && name !== 'batch')) { setLog((l) => [...l, String(d.error ?? d.message ?? 'error')]); setState('error'); return; }
      if (name === 'start' && typeof d.batches === 'number') setLog((l) => [...l, `Sending ${d.total} label(s) to ${d.printer} in ${d.batches} batch(es)`]);
      if (name === 'batch' && typeof d.batch === 'number') setLog((l) => [...l, `Batch ${d.batch} sent (${d.bytes} bytes, ${d.ms} ms)`]);
      const n = typeof d.sent === 'number' ? d.sent : typeof d.done === 'number' ? d.done : typeof d.index === 'number' ? d.index + 1 : null;
      if (n !== null) setDone(n);
      if (typeof d.message === 'string') setLog((l) => [...l, d.message as string]);
    }, async (err, fatal) => {
      if (!fatal) return;
      if (notAvailable(err)) {
        // no stream route yet: fall back to a single POST
        try { const r = await api.print({ targets, printer_id, size_id, confirm_mismatch: confirmed || undefined }); setDone(r.sent ?? targets.length); setState('done'); if (r.error) setLog((l) => [...l, r.error!]); }
        catch (e) { if (isMediaMismatch(e)) { setState('mismatch'); setLog((l) => [...l, `Printer has ${labelOf(e.body.loaded)} loaded, labels want ${labelOf(e.body.requested)}`]); } else { setState('error'); setLog((l) => [...l, (e as Error).message]); } }
      } else setState((st) => (st === 'running' ? 'done' : st));
    }, ['start', 'batch', 'progress', 'sent', 'job', 'done', 'error', 'result', 'mismatch']);
    return () => h.close();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const override = async () => {
    setConfirmed(true); setState('running'); setLog([]);
    try { const r = await api.print({ targets, printer_id, size_id, confirm_mismatch: true }); setDone(r.sent ?? targets.length); setState('done'); } catch (e) { setState('error'); setLog((l) => [...l, (e as Error).message]); toast.error(e, 'Print'); }
  };
  const pct = Math.round((done / Math.max(1, targets.length)) * 100);
  return (
    <Modal title={`Printing ${targets.length} label${targets.length === 1 ? '' : 's'} (${sizeName(sizes, size_id)})`} onClose={() => onClose(state === 'done')}>
      <div className={s.progress}><div style={{ width: `${pct}%` }} /></div>
      <div className="row small muted" style={{ marginTop: 6 }}><span>{done} / {targets.length}</span>{state === 'running' && <Spinner />}{state === 'done' && <span className="badge ok">done</span>}{state === 'error' && <span className="badge danger">failed</span>}</div>
      {log.length > 0 && <pre className="code small" style={{ whiteSpace: 'pre-wrap', marginTop: 8, padding: 8 }}>{log.join('\n')}</pre>}
      {state === 'mismatch' && <div className="row" style={{ marginTop: 8 }}><span className="notice grow small">Media mismatch — print anyway?</span><button className="primary sm" onClick={override}>Print anyway</button></div>}
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 10 }}><button onClick={() => onClose(state === 'done')}>{state === 'running' ? 'Hide' : 'Close'}</button></div>
    </Modal>
  );
}

function Jobs() {
  const q = useQuery({ queryKey: ['print', 'jobs'], queryFn: () => api.printJobs(100), refetchInterval: 10_000 });
  const printers = usePrinters();
  const sizes = useAllLabelSizes();
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBox error={q.error} prefix="Print jobs" />;
  const jobs: PrintJob[] = q.data ?? [];
  if (!jobs.length) return <div className="empty">No print jobs yet.</div>;
  return (
    <div className="card pad0">
      <table className="grid">
        <thead><tr><th>When</th><th>Target</th><th>Size</th><th>Printer</th><th className="num">Copies</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {jobs.map((j) => (
            <tr key={j.id}>
              <td className="nowrap">{fmtDate(j.created_at)}</td>
              <td>{j.target_id && (j.target_kind === 'item' || j.target_kind === 'container') ? <Link to={`/${j.target_kind}s/${j.target_id}`}>{j.target_kind} {j.target_id}</Link> : j.target_kind}</td>
              <td>{sizeName(sizes.data, j.label_size_id)}</td>
              <td>{printers.data?.find((p) => p.id === j.printer_id)?.name ?? j.printer_id ?? '—'}</td>
              <td className="num">{j.copies}</td>
              <td><span className={`badge ${j.status === 'sent' ? 'ok' : j.status === 'failed' ? 'danger' : ''}`} title={j.error ?? ''}>{j.status}</span>{j.error && <div className="small faint">{j.error}</div>}</td>
              <td className="actions"><button className="ghost sm" onClick={() => navigator.clipboard?.writeText(j.zpl)} title="Copy ZPL">ZPL</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Gallery() {
  const q = useQuery({ queryKey: ['labels', 'designs'], queryFn: api.labelDesigns, retry: false });
  const sizes = useLabelSizes();
  const allSizes = useAllLabelSizes();
  const itemLabels = useItemLabelsEnabled();
  const tax = useTaxonomy();
  const [picto, setPicto] = useState('');
  const [pictoFailed, setPictoFailed] = useState(false);
  const pictograms = useMemo(() => Array.from(new Set((tax.data?.flat ?? []).map((c) => c.pictogram).filter((p): p is string => !!p))).sort(), [tax.data]);
  const designs: LabelDesign[] = useMemo(() => {
    const d = q.data;
    if (!d) return [];
    const list = Array.isArray(d) ? d : d.designs ?? [];
    return itemLabels ? list : list.filter((x) => x.kind !== 'item');
  }, [q.data, itemLabels]);
  return (
    <div className="col" style={{ gap: 16 }}>
      <section>
        <h2>Designs × sizes</h2>
        {q.isLoading && <Spinner />}
        {q.error && <ErrorBox error={q.error} prefix="Design list" />}
        {designs.length === 0 && !q.isLoading && !q.error && <div className="empty">No designs reported.</div>}
        <div className={s.gallery}>
          {designs.flatMap((d) => {
            const pool = d.kind === 'container' ? sizes.data ?? [] : (allSizes.data ?? []).filter((z) => z.variant === 'item' || z.variant === 'compartment');
            const sizeIds = d.sizes?.length ? d.sizes : pool.map((z) => z.id);
            const fixtures = d.fixtures?.length ? d.fixtures : [undefined];
            return sizeIds.flatMap((sz) => fixtures.map((fx) => (
              <div key={`${d.id}-${sz}-${fx ?? ''}`} className={`card ${s.gItem}`}>
                <div className="small"><b>{d.name ?? d.id}</b> · {sizeName(allSizes.data, sz)}{fx ? ` · ${fx}` : ''}</div>
                {d.description && <div className="small faint">{d.description}</div>}
                <img src={api.designPreviewUrl(d.id, sz, fx)} alt={`${d.id} ${sz}`} loading="lazy" onError={(e) => { (e.target as HTMLImageElement).style.opacity = '0.2'; }} />
              </div>
            )));
          })}
        </div>
      </section>
      <section>
        <h2>Pictograms</h2>
        <div className="row">
          <select value={picto} onChange={(e) => { setPicto(e.target.value); setPictoFailed(false); }} aria-label="Pictogram">
            <option value="">all</option>
            {pictograms.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <input value={picto} onChange={(e) => { setPicto(e.target.value); setPictoFailed(false); }} placeholder="or type a pictogram id (e.g. screw:pan:torx)" style={{ width: 300 }} />
        </div>
        {pictoFailed ? <div className="notice" style={{ marginTop: 8 }}>Pictogram gallery not available yet.</div>
          : <div className="label-frame" style={{ marginTop: 8, width: '100%' }}><img src={api.galleryUrl(picto || undefined)} alt="pictogram gallery" onError={() => setPictoFailed(true)} /></div>}
      </section>
    </div>
  );
}
