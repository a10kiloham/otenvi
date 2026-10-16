import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ParsedQuery, SearchResult } from '@inventory/shared';
import { formatSI } from '@inventory/shared';
import { api, thumbUrl } from '../api';
import { useDebounced } from '../lib/useDebounce';
import { useHotkey } from '../lib/hotkeys';
import { useToast } from '../lib/toast';
import { downloadText, toCsv } from '../lib/format';
import { Confirm, Crumbs, ErrorBox, Spinner, Thumb } from '../components/Basics';
import { ContainerPickerModal } from '../components/ContainerPicker';
import { PrintDialog } from '../components/PrintDialog';
import { QtyControl } from '../components/QtyControl';
import { kindIcon } from '../components/ContainerTree';
import s from './SearchPage.module.css';

const EXAMPLES = ['10k 0603', '100n', 'M3x10 socket cap', 'torx screws', '2n2 cap', 'LED red 5mm', 'ESP32', 'nut M4', 'heat shrink 6mm', 'bearing 608'];

export default function SearchPage() {
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') ?? '');
  const dq = useDebounced(q.trim(), 150);
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [hl, setHl] = useState(-1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [printTargets, setPrintTargets] = useState<string[] | null>(null);
  const [moveTargets, setMoveTargets] = useState<string[] | null>(null);
  const [deleteTargets, setDeleteTargets] = useState<string[] | null>(null);

  useEffect(() => { const cur = sp.get('q') ?? ''; if (cur !== dq) setSp(dq ? { q: dq } : {}, { replace: true }); }, [dq]); // eslint-disable-line react-hooks/exhaustive-deps

  const search = useQuery({
    queryKey: ['search', dq],
    queryFn: ({ signal }) => api.search(dq, { limit: 100 }, signal),
    enabled: dq.length > 0,
    placeholderData: (prev) => prev,
  });
  const stats = useQuery({ queryKey: ['stats'], queryFn: api.stats, enabled: dq.length === 0 });
  const results = search.data?.results ?? [];
  useEffect(() => { setHl(-1); }, [dq]);

  // keyboard
  const openHl = useCallback(() => { const r = results[hl]; if (r) nav(`/items/${r.id}`); }, [results, hl, nav]);
  const move = (d: number) => setHl((h) => { const n = Math.max(-1, Math.min(results.length - 1, h + d)); requestAnimationFrame(() => document.getElementById(`row-${results[n]?.id}`)?.scrollIntoView({ block: 'nearest' })); return n; });
  const targetsForAction = (): string[] => (selected.size ? [...selected] : hl >= 0 && results[hl] ? [results[hl].id] : []);
  useHotkey('ArrowDown', (e) => { e.preventDefault(); move(1); });
  useHotkey('ArrowUp', (e) => { e.preventDefault(); move(-1); });
  useHotkey('Enter', () => openHl());
  useHotkey('p', () => { const t = targetsForAction(); if (t.length) setPrintTargets(t); });
  useHotkey('m', () => { const t = targetsForAction(); if (t.length) setMoveTargets(t); });
  useHotkey('x', () => { const r = results[hl]; if (r) toggle(r.id); });
  useHotkey('Escape', () => { if (selected.size) setSelected(new Set()); else if (hl >= 0) setHl(-1); else { setQ(''); inputRef.current?.focus(); } }, { inInputs: true });

  const toggle = (id: string) => setSelected((set) => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allSelected = results.length > 0 && results.every((r) => selected.has(r.id));

  const removeToken = (raw: string) => {
    const re = new RegExp(`(^|\\s)${raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$)`, 'i');
    setQ((cur) => cur.replace(re, ' ').replace(/\s+/g, ' ').trim());
    inputRef.current?.focus();
  };
  const addToken = (t: string) => { setQ((cur) => (cur.toLowerCase().includes(t.toLowerCase()) ? cur : `${cur} ${t}`.trim())); inputRef.current?.focus(); };

  const bulkMove = useMutation({
    mutationFn: async ({ ids, to }: { ids: string[]; to: string | null }) => { const evs: string[] = []; for (const id of ids) { const r = await api.moveItem(id, to); if (r.event_id) evs.push(r.event_id); } return { n: ids.length, evs }; },
    onSuccess: ({ n, evs }) => {
      const refresh = () => { qc.invalidateQueries({ queryKey: ['search'] }); qc.invalidateQueries({ queryKey: ['containers'] }); qc.invalidateQueries({ queryKey: ['events'] }); };
      toast.ok(`Moved ${n} item${n === 1 ? '' : 's'}`, evs.length ? { label: 'Undo', onClick: async () => { for (const id of evs) await api.undo(id); refresh(); } } : undefined);
      refresh(); setSelected(new Set());
    },
    onError: (e) => toast.error(e, 'Move failed'),
  });
  const bulkDelete = useMutation({
    mutationFn: async (ids: string[]) => { for (const id of ids) await api.deleteItem(id); return ids.length; },
    onSuccess: (n) => { toast.ok(`Deleted ${n} item${n === 1 ? '' : 's'}`); qc.invalidateQueries({ queryKey: ['search'] }); qc.invalidateQueries({ queryKey: ['stats'] }); setSelected(new Set()); },
    onError: (e) => toast.error(e, 'Delete failed'),
  });

  const exportCsv = () => {
    const rows = results.filter((r) => !selected.size || selected.has(r.id)).map((r) => ({
      short_code: r.short_code, name: r.name, primary_value: r.primary_value, category: r.category_path, category_code: r.category_code, package: r.package, quantity: r.quantity, unit: r.quantity_unit,
      manufacturer: r.manufacturer, mpn: r.mpn, location: r.container?.path.map((c) => c.name).join(' / ') ?? '', container_code: r.container?.short_code ?? '', params: JSON.stringify(r.params),
    }));
    downloadText(`inventory-${dq || 'export'}.csv`, toCsv(rows, Object.keys(rows[0] ?? { short_code: '' })), 'text/csv');
  };

  return (
    <div className="page wide">
      <div className={s.searchWrap}>
        <div className="row nowrap">
          <input
            id="global-search" ref={inputRef} className={s.search} autoFocus type="search" placeholder="Search anything: 10k 0603, M3x10 torx, 100n, ESP32, drawer…" value={q}
            onChange={(e) => setQ(e.target.value)} aria-label="Search inventory" autoComplete="off"
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); move(1); if (results.length) { (e.target as HTMLInputElement).blur(); listRef.current?.focus(); } }
              else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
              else if (e.key === 'Enter') { if (hl >= 0) openHl(); else if (results.length === 1) nav(`/items/${results[0].id}`); }
            }}
          />
          <Link to="/items/new" className="btn primary" style={{ minHeight: 46 }}>+ Add item</Link>
        </div>
        <div className={s.meta}>
          {search.data && <ParsedChips parsed={search.data.parsed} onRemove={removeToken} />}
          {search.isFetching && <Spinner />}
          {search.data && <span className="faint small">{search.data.total} result{search.data.total === 1 ? '' : 's'} · {search.data.took_ms.toFixed(0)} ms</span>}
          <span className="spacer" />
          <span className="faint small"><kbd>↓</kbd> into results · <kbd>↑</kbd><kbd>↓</kbd> move · <kbd>Enter</kbd> open · <kbd>x</kbd> select · <kbd>P</kbd> print · <kbd>M</kbd> move · <kbd>Esc</kbd> back / clear</span>
        </div>
      </div>

      {search.error && <ErrorBox error={search.error} prefix="Search" />}

      {dq.length === 0 && (
        <div style={{ textAlign: 'center', marginTop: 32 }}>
          <h2 className="muted" style={{ fontWeight: 500 }}>Type a value, a part, a size or a place.</h2>
          <div className={s.examples}>{EXAMPLES.map((ex) => <button key={ex} className="chip" onClick={() => setQ(ex)}>{ex}</button>)}</div>
          {stats.data && (
            <div className={s.stats}>
              <Stat n={stats.data.items} label="items" to="/" />
              <Stat n={stats.data.containers} label="containers" to="/containers" />
              <Stat n={stats.data.unprinted_items + stats.data.unprinted_containers} label="labels to print" to="/labels" />
              <Stat n={stats.data.unplaced} label="unplaced items" to="/?q=unplaced" />
              <Stat n={stats.data.low_stock} label="low stock" />
              <Stat n={stats.data.depleted} label="depleted" />
            </div>
          )}
        </div>
      )}

      {search.data && dq.length > 0 && (
        <>
          {search.data.facets.length > 0 && (
            <div className="row" style={{ margin: '4px 0 8px' }}>
              <span className="small muted">Refine:</span>
              {search.data.facets.map((f) => f.values.slice(0, 8).map((v) => (
                <button key={`${f.key}:${v.value}`} className="chip" title={f.key} onClick={() => addToken(v.value)}>{facetLabel(f.key, v.value)} <span className="faint">{v.count}</span></button>
              )))}
            </div>
          )}

          {search.data.containers.length > 0 && (
            <div className="card" style={{ marginBottom: 10, padding: '8px 12px' }}>
              <span className="small muted">Containers: </span>
              {search.data.containers.map((c) => (
                <Link key={c.id} to={`/containers/${c.id}`} className="chip" style={{ marginRight: 6, display: 'inline-flex', gap: 4 }}>{kindIcon(c.kind)} {c.name} <span className="code">{c.short_code}</span> <span className="faint">{c.item_count}</span></Link>
              ))}
            </div>
          )}

          {selected.size > 0 && (
            <div className={s.bulk}>
              <b>{selected.size} selected</b>
              <button className="sm" onClick={() => setPrintTargets([...selected])}>Print labels</button>
              <button className="sm" onClick={() => setMoveTargets([...selected])}>Move…</button>
              <button className="sm" onClick={exportCsv}>Export CSV</button>
              <button className="sm danger" onClick={() => setDeleteTargets([...selected])}>Delete</button>
              <span className="spacer" />
              <button className="ghost sm" onClick={() => setSelected(new Set())}>Clear</button>
            </div>
          )}

          {results.length === 0 && !search.isFetching && (
            <div className="empty">No items match “{dq}”. <Link to={`/items/new?q=${encodeURIComponent(dq)}`}>Add it</Link> or <Link to={`/lookup?q=${encodeURIComponent(dq)}`}>look it up at suppliers</Link>.</div>
          )}

          {results.length > 0 && (
            <div className={`card pad0 ${s.tableWrap}`} ref={listRef} tabIndex={-1} aria-label="Results (arrow keys to move, x select, P print, M move)" style={{ outline: 'none' }}>
              <table className="grid">
                <thead>
                  <tr>
                    <th style={{ width: 28 }}><input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(results.map((r) => r.id)))} aria-label="Select all" /></th>
                    <th style={{ width: 44 }}></th>
                    <th>Value</th>
                    <th>Name</th>
                    <th>Cat</th>
                    <th>Pkg</th>
                    <th className="num">Qty</th>
                    <th>Location</th>
                    <th>Match</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((r, i) => (
                    <ResultRow key={r.id} r={r} hl={i === hl} selected={selected.has(r.id)} onToggle={() => toggle(r.id)} onHover={() => setHl(i)} onPrint={() => setPrintTargets([r.id])} onMove={() => setMoveTargets([r.id])} />
                  ))}
                </tbody>
              </table>
              {!selected.size && <div className="row small muted" style={{ padding: '6px 10px' }}><button className="ghost sm" onClick={exportCsv}>Export CSV ({results.length})</button></div>}
            </div>
          )}
        </>
      )}

      {printTargets && <PrintDialog targets={printTargets.map((id) => ({ kind: 'item' as const, id }))} onClose={() => setPrintTargets(null)} />}
      {moveTargets && (
        <ContainerPickerModal title={`Move ${moveTargets.length} item${moveTargets.length === 1 ? '' : 's'} to…`} allowNone onClose={() => setMoveTargets(null)}
          onPick={(to) => { bulkMove.mutate({ ids: moveTargets, to }); setMoveTargets(null); }} />
      )}
      <Confirm open={!!deleteTargets} title={`Delete ${deleteTargets?.length ?? 0} item${deleteTargets?.length === 1 ? '' : 's'}?`} body="This cannot be undone." confirmLabel="Delete" danger
        onCancel={() => setDeleteTargets(null)} onConfirm={() => { bulkDelete.mutate(deleteTargets!); setDeleteTargets(null); }} />
    </div>
  );
}

function Stat({ n, label, to }: { n: number; label: string; to?: string }) {
  const body = <div className={`card ${s.stat}`}><b>{n}</b><span className="muted small">{label}</span></div>;
  return to ? <Link to={to} style={{ color: 'inherit' }}>{body}</Link> : body;
}

function facetLabel(key: string, value: string): string {
  if (key === 'package' || key === 'category') return value;
  const n = Number(value);
  if (Number.isFinite(n) && value.trim() !== '') {
    const unit: Record<string, string> = { resistance: 'Ω', capacitance: 'F', inductance: 'H', voltage: 'V', current: 'A', power: 'W', length: 'm', diameter: 'm', frequency: 'Hz' };
    if (unit[key]) return formatSI(n, unit[key], { key });
  }
  return value;
}

function ParsedChips({ parsed, onRemove }: { parsed: ParsedQuery; onRemove: (raw: string) => void }) {
  const chips: Array<{ label: string; raw: string; cls: string; title: string }> = [];
  for (const [k, v] of Object.entries(parsed.params)) chips.push({ label: `${k}: ${formatSI(v.value, v.unit, { key: k })}`, raw: v.raw, cls: '', title: `parameter ${k} (typed "${v.raw}")` });
  for (const [k, v] of Object.entries(parsed.textParams)) chips.push({ label: `${k}: ${v}`, raw: v, cls: '', title: `parameter ${k}` });
  for (const p of parsed.packages) chips.push({ label: `pkg ${p}`, raw: p, cls: s.pkg, title: 'package' });
  parsed.categoryCodes.forEach((c, i) => chips.push({ label: `cat ${c}`, raw: parsed.categoryWords[i] ?? parsed.categoryWords.join(' '), cls: s.cat, title: `category ${c} (from "${parsed.categoryWords.join(' ')}")` }));
  if (parsed.quantity !== null) chips.push({ label: `qty ${parsed.quantity}`, raw: `x${parsed.quantity}`, cls: '', title: 'quantity' });
  if (chips.length === 0) return null;
  return (
    <>
      {chips.map((c, i) => (
        <span key={i} className={`${s.chip} ${c.cls}`} title={c.title}>{c.label}<button onClick={() => onRemove(c.raw)} aria-label={`Remove ${c.label}`}>✕</button></span>
      ))}
    </>
  );
}

function ResultRow({ r, hl, selected, onToggle, onHover, onPrint, onMove }: { r: SearchResult; hl: boolean; selected: boolean; onToggle: () => void; onHover: () => void; onPrint: () => void; onMove: () => void }) {
  const nav = useNavigate();
  const [qty, setQty] = useState(r.quantity);
  useEffect(() => setQty(r.quantity), [r.quantity]);
  return (
    <tr id={`row-${r.id}`} className={`${hl ? 'hl' : ''} ${selected ? 'selected' : ''}`} onMouseEnter={onHover} onClick={() => nav(`/items/${r.id}`)} style={{ cursor: 'pointer' }}>
      <td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={selected} onChange={onToggle} aria-label={`Select ${r.name}`} /></td>
      <td><Thumb src={thumbUrl(r, 64)} alt="" /></td>
      <td className="bold nowrap">{r.primary_value ?? <span className="faint">—</span>}</td>
      <td><Link to={`/items/${r.id}`} onClick={(e) => e.stopPropagation()} style={{ color: 'inherit' }}>{r.name}</Link>{r.mpn && <div className="small faint mono">{r.mpn}</div>}</td>
      <td><span className="code" title={r.category_path ?? ''}>{r.category_code ?? '—'}</span></td>
      <td className="nowrap">{r.package ?? ''}</td>
      <td className="num nowrap"><QtyControl id={r.id} quantity={qty} unit={r.quantity_unit !== 'pcs' ? r.quantity_unit : undefined} onChanged={setQty} /></td>
      <td onClick={(e) => e.stopPropagation()}>{r.container ? <Crumbs crumbs={r.container.path} /> : <span className="faint">unplaced</span>}</td>
      <td><span className={`badge ${r.match}`} title={r.why}>{r.match}</span></td>
      <td className="actions" onClick={(e) => e.stopPropagation()}>
        <button className="ghost sm" onClick={onPrint} title="Print label (P)">⎙</button>
        <button className="ghost sm" onClick={onMove} title="Move (M)">⇄</button>
      </td>
    </tr>
  );
}
