import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { LabelSize, Printer, PrintJob } from '@inventory/shared';
import { api, isMediaMismatch, notAvailable, subscribe } from '../api';
import { useAllLabelSizes, useItemLabelsEnabled, useLabelSizes, usePrinters, useTaxonomy } from '../lib/queries';
import { useToast } from '../lib/toast';
import { fmtAgo, fmtDate, groupBy, downloadUrl } from '../lib/format';
import type { QueueEntry } from '../types';
import { ErrorBox, Modal, Spinner } from '../components/Basics';
import { ContainerSelect } from '../components/ContainerPicker';
import { mediaMatches, pickPrinter, sizeName } from '../components/PrintDialog';
import s from './LabelsPage.module.css';

type Tab = 'queue' | 'jobs' | 'gallery';
const entryKey = (e: QueueEntry) => `${e.kind}:${e.id}`;

export default function LabelsPage() {
  const [tab, setTab] = useState<Tab>('queue');
  return (
    <div className="page wide">
      <div className="page-head"><h1>Labels</h1><span className="muted">Tick containers and print their labels together.</span></div>
      <div className="tabs" role="tablist">
        {(['queue', 'jobs', 'gallery'] as Tab[]).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t === 'queue' ? 'Print labels' : t === 'jobs' ? 'Recent jobs' : 'Label gallery'}</button>)}
      </div>
      {tab === 'queue' && <Queue />}
      {tab === 'jobs' && <Jobs />}
      {tab === 'gallery' && <Gallery />}
    </div>
  );
}

/** A run of labels of one size on one printer. */
interface Job { targets: Array<{ kind: 'item' | 'container'; id: string }>; printer_id: string; size_id: string }

/**
 * Every container that can carry a label, to tick and print in one go. "Size" is each container's own
 * size unless one size is chosen for all of them; containers of different sizes print as one run per size.
 */
function Queue() {
  const [text, setText] = useState('');
  const [container, setContainer] = useState<string | null>(null);
  const [onlyNew, setOnlyNew] = useState(false);
  const [withItems, setWithItems] = useState(false);
  const [sizeForAll, setSizeForAll] = useState('');
  const [printerId, setPrinterId] = useState('');
  const sizes = useAllLabelSizes(); // a container may still have a size that is no longer offered
  const offered = useLabelSizes();
  const printers = usePrinters();
  const itemLabels = useItemLabelsEnabled();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['print', 'queue', 'all', container, withItems], queryFn: () => api.printQueue({ all: '1', container: container ?? undefined, items: withItems ? '1' : undefined }) });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [jobs, setJobs] = useState<Job[]>([]);

  const entries: QueueEntry[] = useMemo(() => (q.data?.groups ?? []).flatMap((g) => g.entries.map((e) => ({ ...e, size_id: e.size_id ?? g.size_id }))).sort((a, b) => (a.container_path ?? a.name).localeCompare(b.container_path ?? b.name, undefined, { numeric: true })), [q.data]);
  const needle = text.trim().toLowerCase();
  const shown = entries.filter((e) => (!onlyNew || !e.label_printed_at) && (!needle || `${e.name} ${e.short_code} ${e.container_path ?? ''}`.toLowerCase().includes(needle)));
  useEffect(() => { setSelected((sel) => { const n = new Set([...sel].filter((k) => entries.some((e) => entryKey(e) === k))); return n.size === sel.size ? sel : n; }); }, [entries]);

  const toggle = (k: string) => setSelected((sel) => { const n = new Set(sel); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const setMany = (ks: string[], on: boolean) => setSelected((sel) => { const n = new Set(sel); ks.forEach((k) => (on ? n.add(k) : n.delete(k))); return n; });
  const shownKeys = shown.map(entryKey);
  const nShownSel = shownKeys.filter((k) => selected.has(k)).length;
  const neverPrinted = entries.filter((e) => !e.label_printed_at);
  const selectedEntries = entries.filter((e) => selected.has(entryKey(e)));
  const selTargets = selectedEntries.map((e) => ({ kind: e.kind, id: e.id }));

  // one run per label size: the chosen size for everything, or each container's own
  const sizeOf = (e: QueueEntry) => (sizeForAll && e.kind === 'container' ? sizeForAll : e.size_id ?? '');
  const runs = Object.entries(groupBy(selectedEntries, sizeOf)).map(([sizeId, list]) => ({ sizeId, list, printer: printers.data?.find((p) => p.id === printerId) ?? pickPrinter(printers.data, sizeId, sizes.data) }));
  const canPrint = runs.length > 0 && runs.every((r) => r.printer);
  const print = () => { if (canPrint) setJobs(runs.map((r) => ({ targets: r.list.map((e) => ({ kind: e.kind, id: e.id })), printer_id: r.printer!.id, size_id: r.sizeId }))); };
  const containerSizes = (offered.data ?? []).filter((z) => z.variant !== 'item' && z.variant !== 'compartment');

  return (
    <div className="col" style={{ gap: 12 }}>
      <div className={`card ${s.bar}`}>
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Find by name, code or place" aria-label="Find a container" className={s.find} />
        <ContainerSelect value={container} onChange={setContainer} noneLabel="in every place" style={{ maxWidth: '100%', minWidth: 0, flex: '0 1 260px' }} />
        <label className="small"><input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} /> only those never printed</label>
        {!itemLabels && <label className="small" title="Labels normally go on containers only"><input type="checkbox" checked={withItems} onChange={(e) => setWithItems(e.target.checked)} /> also items without a label</label>}
        <span className="spacer" />
        {q.data && <span className="small muted">{entries.length} label{entries.length === 1 ? '' : 's'} · {neverPrinted.length} never printed</span>}
      </div>
      {q.isLoading && <Spinner label="Loading…" />}
      {q.error && <ErrorBox error={q.error} prefix="Labels" />}
      {q.data && (
        <div className={`card ${s.list}`}>
          <div className={s.actions}>
            <label className="row nowrap" style={{ gap: 6 }}><input type="checkbox" checked={shown.length > 0 && nShownSel === shown.length} ref={(el) => { if (el) el.indeterminate = nShownSel > 0 && nShownSel < shown.length; }} onChange={(e) => setMany(shownKeys, e.target.checked)} aria-label="Tick every row shown" /> <b>{selected.size ? `${selected.size} ticked` : 'Tick all'}</b></label>
            {neverPrinted.length > 0 && <button className="ghost sm" onClick={() => setSelected(new Set(neverPrinted.map(entryKey)))}>Tick the {neverPrinted.length} never printed</button>}
            {selected.size > 0 && <button className="ghost sm" onClick={() => setSelected(new Set())}>Clear</button>}
            <span className="spacer" />
            <label className="small">Size <select value={sizeForAll} onChange={(e) => setSizeForAll(e.target.value)} className="sm">
              <option value="">each container&apos;s own size</option>
              {containerSizes.map((z) => <option key={z.id} value={z.id}>all at {z.name}</option>)}
            </select></label>
            <label className="small">Printer <select value={printerId} onChange={(e) => setPrinterId(e.target.value)} className="sm">
              <option value="">the one with the right roll</option>
              {printers.data?.map((p) => <option key={p.id} value={p.id}>{p.name}{p.loaded_label_size_id ? ` (${sizeName(sizes.data, p.loaded_label_size_id)} loaded)` : ''}</option>)}
            </select></label>
            <button className="primary sm" disabled={!canPrint} onClick={print}>Print {selected.size || ''} label{selected.size === 1 ? '' : 's'}</button>
          </div>
          {runs.length > 0 && (
            <div className={s.plan}>
              {runs.map((r) => <span key={r.sizeId}><b>{r.list.length}</b> × {sizeName(sizes.data, r.sizeId)} → {r.printer ? <>{r.printer.name}{mediaMatches(r.printer, r.sizeId, sizes.data) ? '' : <span className="warn"> ({r.printer.loaded_label_size_id ? `${sizeName(sizes.data, r.printer.loaded_label_size_id)} is loaded` : 'loaded roll not known'})</span>}</> : <span className="warn">no printer</span>}</span>)}
              <span className="spacer" />
              <button className="ghost sm" onClick={() => downloadUrl(api.exportZplUrl(selTargets, sizeForAll || undefined), 'labels.zpl')} title="One .zpl file for the ticked labels, to send to a printer by hand">Download .zpl</button>
              <button className="ghost sm" onClick={() => downloadUrl(api.exportCsvUrl(selTargets), 'labels.csv')} title="One row per label with every field on it">Download CSV</button>
            </div>
          )}
          {shown.length === 0 && <div className="empty">{entries.length === 0 ? 'No containers that take a label yet.' : 'Nothing matches.'}</div>}
          {shown.map((e) => {
            const k = entryKey(e);
            const sizeId = sizeOf(e);
            return (
              <label key={k} className={`${s.row} ${selected.has(k) ? s.on : ''}`}>
                <input type="checkbox" checked={selected.has(k)} onChange={() => toggle(k)} aria-label={`Tick ${e.name}`} />
                <MiniPreview kind={e.kind} id={e.id} size={sizeId} />
                <div className="ellipsis">
                  <Link to={e.kind === 'item' ? `/items/${e.id}` : `/containers/${e.id}`} onClick={(ev) => ev.stopPropagation()}>{e.primary_value ? <b>{e.primary_value} </b> : null}{e.name}</Link>
                  <div className="small faint ellipsis">{e.short_code}<span className={s.narrow}> · {sizeName(sizes.data, sizeId)} · {e.label_printed_at ? `printed ${fmtDate(e.label_printed_at, false)}` : 'never printed'}</span>{placeOf(e) ? ` · ${placeOf(e)}` : ''}</div>
                </div>
                <span className={`small ${s.wide}`}>{sizeName(sizes.data, sizeId)}</span>
                <span className={`small ${s.wide} ${e.label_printed_at ? 'faint' : ''}`}>{e.label_printed_at ? `printed ${fmtDate(e.label_printed_at, false)}` : 'never printed'}</span>
              </label>
            );
          })}
        </div>
      )}
      {jobs.length > 0 && <BulkProgress key={`${jobs.length}-${jobs[0].size_id}`} {...jobs[0]} more={jobs.length - 1} sizes={sizes.data} onClose={(printed) => {
        qc.invalidateQueries({ queryKey: ['print'] });
        if (printed && jobs.length > 1) return setJobs(jobs.slice(1)); // the next size
        setJobs([]);
        if (printed) setSelected(new Set());
      }} />}
    </div>
  );
}

/** Where a container is: its path without its own name at the end. Items: the container they are in. */
function placeOf(e: QueueEntry): string {
  const p = e.container_path ?? '';
  if (e.kind === 'item') return p;
  const parts = p.split(/\s*[>/›]\s*/).filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).join(' › ') : '';
}

function MiniPreview({ kind, id, size }: { kind: 'item' | 'container'; id: string; size: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <div className={s.mini} style={{ display: 'grid', placeItems: 'center', color: 'var(--fg-faint)', fontSize: 10 }}>n/a</div>;
  return <img className={s.mini} src={api.labelSvgUrl(kind, id, size || undefined)} alt="" loading="lazy" onError={() => setFailed(true)} />;
}

function BulkProgress({ targets, printer_id, size_id, sizes, more = 0, onClose }: { targets: Array<{ kind: 'item' | 'container'; id: string }>; printer_id: string; size_id: string; sizes?: LabelSize[]; /** runs of other sizes still to come */ more?: number; onClose: (printed: boolean) => void }) {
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
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 10 }}>{more > 0 && state === 'done' && <span className="small muted grow">{more} more size{more === 1 ? '' : 's'} to print. Change the roll first if the next printer needs it.</span>}{more > 0 && state !== 'running' && <button onClick={() => onClose(false)}>Stop here</button>}<button className={more > 0 && state === 'done' ? 'primary' : ''} onClick={() => onClose(state === 'done')}>{state === 'running' ? 'Hide' : more > 0 && state === 'done' ? 'Print the next size' : 'Close'}</button></div>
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
  // copies and status are only worth a column when some job differs from the usual (one copy, sent)
  const anyCopies = jobs.some((j) => j.copies !== 1);
  return (
    <div className="card pad0" style={{ overflowX: 'auto' }}>
      <table className="grid">
        <thead><tr><th>When</th><th>Label for</th><th>Size</th><th className="wide-only">Printer</th>{anyCopies && <th className="num">Copies</th>}<th></th><th className="wide-only"></th></tr></thead>
        <tbody>
          {jobs.map((j) => {
            const linked = j.target_id && (j.target_kind === 'item' || j.target_kind === 'container');
            const name = j.target_name ?? (j.target_id ? `${j.target_kind} (deleted since)` : j.target_kind);
            return (
              <tr key={j.id}>
                <td className="nowrap muted" title={fmtDate(j.created_at)}>{fmtAgo(j.created_at)}</td>
                <td>{j.target_code && <><span className="code">{j.target_code}</span> </>}{linked && j.target_name ? <Link to={`/${j.target_kind}s/${j.target_id}`} style={{ color: 'inherit' }}>{name}</Link> : <span className="muted">{name}</span>}</td>
                <td className="nowrap">{sizeName(sizes.data, j.label_size_id)}</td>
                <td className="wide-only">{printers.data?.find((p) => p.id === j.printer_id)?.name ?? j.printer_id ?? ''}</td>
                {anyCopies && <td className="num">{j.copies !== 1 ? j.copies : ''}</td>}
                <td>{j.status !== 'sent' && <span className={`badge ${j.status === 'failed' ? 'danger' : ''}`} title={j.error ?? ''}>{j.status}</span>}{j.error && <div className="small faint">{j.error}</div>}</td>
                <td className="actions wide-only"><button className="ghost sm" onClick={() => navigator.clipboard?.writeText(j.zpl)} title="Copy the start of the ZPL that was sent">ZPL</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Gallery() {
  const q = useQuery({ queryKey: ['labels', 'designs'], queryFn: api.labelDesigns, retry: false });
  const allSizes = useAllLabelSizes();
  const itemLabels = useItemLabelsEnabled();
  const tax = useTaxonomy();
  const [picto, setPicto] = useState('');
  const [pictoFailed, setPictoFailed] = useState(false);
  const pictograms = useMemo(() => Array.from(new Set((tax.data?.flat ?? []).map((c) => c.pictogram).filter((p): p is string => !!p))).sort(), [tax.data]);
  // one picture per offered size: the design that size prints with, filled with made-up contents
  const samples = (q.data?.samples ?? []).filter((x) => itemLabels || x.kind === 'container');
  const designName = (id: string) => q.data?.designs.find((d) => d.id === id)?.label ?? id;
  return (
    <div className="col" style={{ gap: 16 }}>
      <section>
        <h2>What each size prints</h2>
        <p className="small muted" style={{ marginTop: 0 }}>Each offered label size with its layout, filled with made-up contents. Sizes are switched on and off under Settings → Labels.</p>
        {q.isLoading && <Spinner />}
        {q.error && <ErrorBox error={q.error} prefix="Design list" />}
        {samples.length === 0 && !q.isLoading && !q.error && <div className="empty">No label sizes are offered.</div>}
        <div className={s.gallery}>
          {samples.map((x) => (
            <figure key={x.size_id} className={`card ${s.gItem}`}>
              <img src={api.designPreviewUrl(x.design, x.size_id)} alt={`Sample ${sizeName(allSizes.data, x.size_id)} label`} loading="lazy" />
              <figcaption className="small"><b>{sizeName(allSizes.data, x.size_id)}</b> <span className="faint">· {designName(x.design)}</span></figcaption>
            </figure>
          ))}
        </div>
      </section>
      <section>
        <h2>Pictograms</h2>
        <div className="row">
          <select value={picto} onChange={(e) => { setPicto(e.target.value); setPictoFailed(false); }} aria-label="Pictogram">
            <option value="">choose one</option>
            {pictograms.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <input value={picto} onChange={(e) => { setPicto(e.target.value); setPictoFailed(false); }} placeholder="or type a pictogram id (e.g. screw:pan:torx)" style={{ width: 300, maxWidth: '100%' }} />
        </div>
        {!picto ? <p className="small muted">The small drawing printed on an item label for a category (a screw head, a resistor…). Pick one to see it.</p>
          : pictoFailed ? <div className="notice" style={{ marginTop: 8 }}>No drawing with that id.</div>
          : <div className="label-frame" style={{ marginTop: 8 }}><img src={api.galleryUrl(picto)} alt={`Pictogram ${picto}`} style={{ width: 240 }} onError={() => setPictoFailed(true)} /></div>}
      </section>
    </div>
  );
}
