import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ParsedQuery, SearchResult } from '@inventory/shared';
import { formatSI } from '@inventory/shared';
import { api, thumbUrl } from '../api';
import { useContainerTree, useItemLabelsEnabled } from '../lib/queries';
import type { ContainerNode } from '../types';
import { useDebounced } from '../lib/useDebounce';
import { useHotkey } from '../lib/hotkeys';
import { useToast } from '../lib/toast';
import { downloadText, fmtAgo, toCsv } from '../lib/format';
import { Confirm, Crumbs, ErrorBox, Spinner, Thumb } from '../components/Basics';
import { ContainerPickerModal } from '../components/ContainerPicker';
import { PrintDialog } from '../components/PrintDialog';
import { QtyCell } from '../components/QtyControl';
import { Icon, KindIcon } from '../components/Icon';
import s from './SearchPage.module.css';

/** The searches made on this computer lately, newest first: the start page offers them again. */
const RECENT_KEY = 'inv.recentSearches';
const recentSearches = (): string[] => { try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 8) : []; } catch { return []; } };
const rememberSearch = (q: string) => { const t = q.trim(); if (t.length < 2) return; try { localStorage.setItem(RECENT_KEY, JSON.stringify([t, ...recentSearches().filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, 8))); } catch { /* private mode */ } };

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
  const itemLabels = useItemLabelsEnabled(); // labels go on containers unless Settings → Labels says otherwise
  const results = search.data?.results ?? [];
  useEffect(() => { setHl(-1); }, [dq]);
  // a search that found something and was left standing is one worth offering again
  useEffect(() => { if (!dq || !search.data?.total || search.data.query !== dq) return; const t = setTimeout(() => rememberSearch(dq), 1500); return () => clearTimeout(t); }, [dq, search.data]);
  // only the columns that have something in them
  const cols = useMemo(() => ({
    thumb: results.some((r) => !!thumbUrl(r, 64)),
    value: results.some((r) => r.primary_value && !r.name.toLowerCase().includes(r.primary_value.toLowerCase())),
    pkg: results.some((r) => !!r.package),
  }), [results]);

  // keyboard
  const openHl = useCallback(() => { const r = results[hl]; if (r) nav(`/items/${r.id}`); }, [results, hl, nav]);
  const move = (d: number) => setHl((h) => { const n = Math.max(-1, Math.min(results.length - 1, h + d)); requestAnimationFrame(() => document.getElementById(`row-${results[n]?.id}`)?.scrollIntoView({ block: 'nearest' })); return n; });
  const targetsForAction = (): string[] => (selected.size ? [...selected] : hl >= 0 && results[hl] ? [results[hl].id] : []);
  useHotkey('ArrowDown', (e) => { e.preventDefault(); move(1); });
  useHotkey('ArrowUp', (e) => { e.preventDefault(); move(-1); });
  useHotkey('Enter', () => openHl());
  useHotkey('p', () => { const t = targetsForAction(); if (t.length && itemLabels) setPrintTargets(t); });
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
            id="global-search" ref={inputRef} className={s.search} autoFocus type="search" placeholder="Search items and containers: a name, a value, a size, a part number, a place" value={q}
            onChange={(e) => setQ(e.target.value)} aria-label="Search inventory" autoComplete="off"
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); move(1); if (results.length) { (e.target as HTMLInputElement).blur(); listRef.current?.focus(); } }
              else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
              else if (e.key === 'Enter') { if (hl >= 0) openHl(); else if (results.length === 1) nav(`/items/${results[0].id}`); }
            }}
          />
          <Link to="/items/new" className="btn primary" style={{ minHeight: 46 }}><Icon name="add" /> <span className={s.wide}>Add item</span></Link>
        </div>
        {dq.length > 0 && (
          <div className={s.meta}>
            {search.data && <ParsedChips parsed={search.data.parsed} onRemove={removeToken} />}
            {search.isFetching && <Spinner />}
            {search.data && <span className="faint small">{search.data.total} item{search.data.total === 1 ? '' : 's'}{search.data.containers.length ? `, ${search.data.containers.length} container${search.data.containers.length === 1 ? '' : 's'}` : ''}</span>}
            <span className="spacer" />
            {results.length > 0 && <span className="faint small kbd-only"><kbd>↑</kbd><kbd>↓</kbd> move · <kbd>Enter</kbd> open · <kbd>x</kbd> select · <kbd>M</kbd> move{itemLabels && <> · <kbd>P</kbd> print</>} · <kbd>Esc</kbd> clear</span>}
          </div>
        )}
      </div>

      {search.error && <ErrorBox error={search.error} prefix="Search" />}

      {dq.length === 0 && <Home onSearch={(t) => { setQ(t); inputRef.current?.focus(); }} />}

      {search.data && dq.length > 0 && (
        <>
          {search.data.facets.length > 0 && (
            <div className={s.facets}>
              <span className="small muted">Refine:</span>
              {search.data.facets.map((f) => f.values.slice(0, 8).map((v) => (
                <button key={`${f.key}:${v.value}`} className="chip" title={f.key} onClick={() => addToken(v.value)}>{facetLabel(f.key, v.value)} <span className="faint">{v.count}</span></button>
              )))}
            </div>
          )}

          {selected.size > 0 && (
            <div className={s.bulk}>
              <b>{selected.size} selected</b>
              {itemLabels && <button className="sm" onClick={() => setPrintTargets([...selected])}>Print labels</button>}
              <button className="sm" onClick={() => setMoveTargets([...selected])}>Move…</button>
              <button className="sm" onClick={exportCsv}>Export CSV</button>
              <button className="sm danger" onClick={() => setDeleteTargets([...selected])}>Delete</button>
              <span className="spacer" />
              <button className="ghost sm" onClick={() => setSelected(new Set())}>Clear</button>
            </div>
          )}

          {results.length === 0 && search.data.containers.length === 0 && !search.isFetching && (
            <div className="empty">No items match “{dq}”. <Link to={`/items/new?q=${encodeURIComponent(dq)}`}>Add it</Link> or <Link to={`/lookup?q=${encodeURIComponent(dq)}`}>look it up at suppliers</Link>.</div>
          )}

          {results.length > 0 && (
            <div className={`card pad0 ${s.tableWrap}`} ref={listRef} tabIndex={-1} aria-label="Results (arrow keys to move, x select, M move)" style={{ outline: 'none' }}>
              <table className="grid">
                <thead>
                  <tr>
                    <th style={{ width: 28 }}><input type="checkbox" checked={allSelected} onChange={() => setSelected(allSelected ? new Set() : new Set(results.map((r) => r.id)))} aria-label="Select all" /></th>
                    {cols.thumb && <th style={{ width: 44 }}></th>}
                    {cols.value && <th className={s.wide}>Value</th>}
                    <th>Name</th>
                    <th className={s.wide}>Category</th>
                    {cols.pkg && <th className={s.wide}>Package</th>}
                    <th className="num">Qty</th>
                    <th className={s.wide}>Where</th>
                    <th className={s.wide}></th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((r, i) => (
                    <ResultRow key={r.id} r={r} cols={cols} hl={i === hl} selected={selected.has(r.id)} onToggle={() => toggle(r.id)} onHover={() => setHl(i)} onOpen={() => rememberSearch(dq)} onPrint={itemLabels ? () => setPrintTargets([r.id]) : undefined} onMove={() => setMoveTargets([r.id])} />
                  ))}
                </tbody>
              </table>
              {!selected.size && <div className="row small muted" style={{ padding: '6px 10px' }}><button className="ghost sm" onClick={exportCsv}>Export CSV ({results.length})</button></div>}
            </div>
          )}

          {search.data.containers.length > 0 && (
            <>
              <h3 className={s.heading}>Containers · {search.data.containers.length}</h3>
              <div className={`card pad0 ${s.tableWrap}`}>
                <table className="grid">
                  <tbody>
                    {search.data.containers.map((c) => {
                      const above = c.path.split(' / ').slice(0, -1);
                      return (
                        <tr key={c.id} onClick={() => { rememberSearch(dq); nav(`/containers/${c.id}`); }} style={{ cursor: 'pointer' }}>
                          <td style={{ width: 28 }}><KindIcon kind={c.kind} /></td>
                          <td className="nowrap" style={{ width: 1 }}><span className="code">{c.short_code}</span></td>
                          <td><Link to={`/containers/${c.id}`} onClick={(e) => e.stopPropagation()} style={{ color: 'inherit' }} className="bold">{c.name}</Link><div className={`small muted ${s.narrow}`}>{above.slice(-2).join(' › ')}</div></td>
                          <td className={`muted ${s.wide}`} title={above.join(' › ')}>{above.length > 2 ? '… › ' : ''}{above.slice(-2).join(' › ')}</td>
                          <td className="num nowrap">{c.item_count ? <>{c.item_count} <span className="faint small">item{c.item_count === 1 ? '' : 's'}</span></> : <span className="faint small">empty</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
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

/**
 * The start page, before anything is typed: what is in the catalogue. One line of counts (only the
 * ones that are not zero), the searches made here lately, what was added last, and where the items
 * are: each place with its share of them as a bar.
 */
function Home({ onSearch }: { onSearch: (q: string) => void }) {
  const stats = useQuery({ queryKey: ['stats'], queryFn: api.stats });
  const recent = useQuery({ queryKey: ['items', 'recent'], queryFn: () => api.items({ sort: 'created', limit: 12 }) });
  const tree = useContainerTree();
  const searches = useMemo(recentSearches, []);
  const st = stats.data;
  const toPrint = st ? st.unprinted_items + st.unprinted_containers : 0;
  const notes: Array<{ n: number; text: string; to?: string }> = st ? [
    { n: toPrint, text: `label${toPrint === 1 ? '' : 's'} to print`, to: '/labels' },
    { n: st.unplaced, text: 'not in any container', to: '/?q=unplaced' },
    { n: st.low_stock, text: 'low on stock' },
    { n: st.depleted, text: 'used up' },
  ].filter((x) => x.n > 0) : [];
  return (
    <div className={s.home}>
      {st && (
        <p className={s.summary}>
          <b>{st.items.toLocaleString()}</b> items in <Link to="/containers"><b>{st.containers.toLocaleString()}</b> containers</Link>
          {notes.map((x) => <span key={x.text}> · {x.to ? <Link to={x.to}><b>{x.n}</b> {x.text}</Link> : <><b>{x.n}</b> {x.text}</>}</span>)}
        </p>
      )}
      {searches.length > 0 && (
        <div className="row" style={{ marginBottom: 16 }}>
          <span className="small muted">Searched lately</span>
          {searches.map((t) => <button key={t} className="chip" onClick={() => onSearch(t)}>{t}</button>)}
        </div>
      )}
      <div className={s.homeGrid}>
        <section>
          <h3 className={s.heading}>Added last</h3>
          {recent.isLoading && <Spinner />}
          {recent.error && <ErrorBox error={recent.error} />}
          {recent.data && (recent.data.items.length === 0 ? <p className="muted">Nothing yet. <Link to="/items/new">Add the first item</Link>.</p> : (
            <div className="card pad0">
              <table className="grid">
                <tbody>
                  {recent.data.items.map((it) => (
                    <tr key={it.id}>
                      <td><Link to={`/items/${it.id}`} style={{ color: 'inherit' }}>{it.name}</Link><div className={`small ${s.narrow}`}><Crumbs crumbs={it.container_crumbs} tail={1} code="none" /></div></td>
                      <td className={`nowrap ${s.wide}`}><Crumbs crumbs={it.container_crumbs} tail={1} code="last" /></td>
                      <td className="num nowrap">{it.quantity !== 1 ? `×${it.quantity}` : ''}</td>
                      <td className="small faint nowrap right">{fmtAgo(it.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </section>
        <section>
          <h3 className={s.heading}>Where the items are</h3>
          {tree.isLoading && <Spinner />}
          {tree.data && <Places nodes={tree.data} />}
        </section>
      </div>
    </div>
  );
}

/** The top two levels of the tree, each with the number of items in it and under it, drawn as a bar against the largest. */
function Places({ nodes }: { nodes: ContainerNode[] }) {
  const rows: Array<{ n: ContainerNode; depth: number }> = [];
  for (const n of nodes) { rows.push({ n, depth: 0 }); for (const c of n.children) rows.push({ n: c, depth: 1 }); }
  const max = Math.max(1, ...rows.map((r) => r.n.subtree_item_count));
  if (!rows.length) return <p className="muted">No containers yet. <Link to="/containers">Make the first one</Link>.</p>;
  return (
    <div className={s.places}>
      {rows.map(({ n, depth }) => (
        <Link key={n.id} to={`/containers/${n.id}`} className={`${s.place} ${depth ? s.sub : ''}`} title={n.path}>
          <span className={s.placeName}>{n.name}</span>
          <span className={s.bar} aria-hidden><span style={{ width: `${(n.subtree_item_count / max) * 100}%` }} /></span>
          <span className={s.placeN}>{n.subtree_item_count || ''}</span>
        </Link>
      ))}
    </div>
  );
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
        <span key={i} className={`${s.chip} ${c.cls}`} title={c.title}>{c.label}<button onClick={() => onRemove(c.raw)} aria-label={`Remove ${c.label}`}><Icon name="close" size={12} /></button></span>
      ))}
    </>
  );
}

interface Cols { thumb: boolean; value: boolean; pkg: boolean }

function ResultRow({ r, cols, hl, selected, onToggle, onHover, onOpen, onPrint, onMove }: { r: SearchResult; cols: Cols; hl: boolean; selected: boolean; onToggle: () => void; onHover: () => void; onOpen: () => void; onPrint?: () => void; onMove: () => void }) {
  const nav = useNavigate();
  const img = thumbUrl(r, 64);
  const leaf = r.category_path?.split(' / ').pop() ?? '';
  const where = r.container ? <Crumbs crumbs={r.container.path} tail={2} code="last" /> : <span className="faint">unplaced</span>;
  return (
    <tr id={`row-${r.id}`} className={`${hl ? 'hl' : ''} ${selected ? 'selected' : ''}`} onMouseEnter={onHover} onClick={() => { onOpen(); nav(`/items/${r.id}`); }} style={{ cursor: 'pointer' }}>
      <td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={selected} onChange={onToggle} aria-label={`Select ${r.name}`} /></td>
      {cols.thumb && <td>{img ? <Thumb src={img} alt="" /> : null}</td>}
      {cols.value && <td className={`bold nowrap ${s.wide}`}>{r.primary_value ?? ''}</td>}
      <td>
        <Link to={`/items/${r.id}`} onClick={(e) => { e.stopPropagation(); onOpen(); }} style={{ color: 'inherit' }}>{r.name}</Link>
        {r.match !== 'text' && <> <span className={`badge ${r.match}`} title={r.why}>{r.match}</span></>}
        {r.mpn && <div className="small faint mono">{r.mpn}</div>}
        <div className={`small ${s.narrow}`} onClick={(e) => e.stopPropagation()}>{r.container ? <Crumbs crumbs={r.container.path} tail={1} code="last" /> : <span className="faint">unplaced</span>}</div>
      </td>
      <td className={`muted ${s.wide}`} title={r.category_path ?? ''}>{leaf}</td>
      {cols.pkg && <td className={`nowrap ${s.wide}`}>{r.package ?? ''}</td>}
      <td className="num nowrap"><QtyCell id={r.id} quantity={r.quantity} unit={r.quantity_unit !== 'pcs' ? r.quantity_unit : undefined} /></td>
      <td className={s.wide} onClick={(e) => e.stopPropagation()}>{where}</td>
      <td className={`actions ${s.wide}`} onClick={(e) => e.stopPropagation()}>
        {onPrint && <button className="ghost sm" onClick={onPrint} title="Print label (P)" aria-label="Print label"><Icon name="print-outline" /></button>}
        <button className="ghost sm" onClick={onMove} title="Move (M)" aria-label="Move"><Icon name="swap-horizontal-outline" /></button>
      </td>
    </tr>
  );
}
