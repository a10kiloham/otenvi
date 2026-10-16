import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { useToast } from '../lib/toast';
import type { ImportResult } from '../types';
import { ErrorBox, Spinner } from '../components/Basics';
import { ContainerSelect } from '../components/ContainerPicker';

const SKIP = '__skip__';
const PARAM = '__param__';

/** Minimal RFC4180 CSV parser (quotes, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inQ = false; }
      else cell += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const esc = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const norm = (h: string) => h.trim().toLowerCase().replace(/[\s\-]+/g, '_');
const ALIASES: Record<string, string> = { qty: 'quantity', count: 'quantity', category: 'category_path', cat: 'category_code', location: 'container_path', container: 'container_path', bin: 'container_path', part_number: 'mpn', partnumber: 'mpn', mfr: 'manufacturer', mfg: 'manufacturer', brand: 'manufacturer', desc: 'description', pkg: 'package', footprint: 'package', url: 'supplier_url', link: 'supplier_url', price: 'unit_price', datasheet: 'datasheet_url', value: 'primary_value', note: 'notes', comment: 'notes', comments: 'notes' };

export default function ImportPage() {
  const cols = useQuery({ queryKey: ['import', 'columns'], queryFn: api.importColumns });
  const toast = useToast();
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [container, setContainer] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const rows = useMemo(() => parseCsv(text), [text]);
  const header = rows[0] ?? [];
  const known = cols.data?.columns ?? [];

  const autoMap = (h: string): string => {
    const n = norm(h);
    if (known.includes(n)) return n;
    if (ALIASES[n] && known.includes(ALIASES[n])) return ALIASES[n];
    return PARAM;
  };
  const target = (h: string) => mapping[h] ?? autoMap(h);
  const load = async (f: File) => { setText(await f.text()); setFileName(f.name); setMapping({}); setResult(null); };

  const buildCsv = (): string => {
    const keep = header.map((h, i) => ({ h, i, t: target(h) })).filter((c) => c.t !== SKIP);
    const out = [keep.map((c) => esc(c.t === PARAM ? norm(c.h) : c.t)).join(',')];
    for (const r of rows.slice(1)) out.push(keep.map((c) => esc(r[c.i] ?? '')).join(','));
    return out.join('\n');
  };
  const run = useMutation({
    mutationFn: (dry: boolean) => api.importCsv({ csv: buildCsv(), dry_run: dry, default_container_id: container }),
    onSuccess: (r, dry) => { setResult(r); if (!dry) toast.ok(`Imported ${r.created} item${r.created === 1 ? '' : 's'}`); },
    onError: (e) => toast.error(e, 'Import'),
  });

  return (
    <div className="page">
      <div className="page-head"><h1>Import &amp; export</h1><span className="spacer" />
        <a className="btn sm" href={api.exportCsvAllUrl} download="inventory.csv">Export CSV</a>
        <a className="btn sm" href={api.exportJsonAllUrl} download="inventory.json">Export JSON</a>
      </div>
      <div className="card col">
        <div className="row">
          <label className="btn">Choose CSV… <input type="file" accept=".csv,text/csv,text/plain" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) load(f); }} /></label>
          {fileName && <span className="muted small">{fileName} · {Math.max(0, rows.length - 1)} rows</span>}
          <span className="spacer" />
          <span className="small faint">Known columns: {known.join(', ')}. {cols.data?.note}</span>
        </div>
        <textarea placeholder="…or paste CSV here (first row = headers)" value={text} onChange={(e) => { setText(e.target.value); setResult(null); }} rows={5} style={{ fontFamily: 'var(--mono)', fontSize: 12 }} />
      </div>

      {header.length > 0 && (
        <div className="card" style={{ marginTop: 12 }}>
          <h2>Column mapping</h2>
          <p className="small muted">Unmapped columns are kept as item params (the header becomes the key). Missing containers along <code>container_path</code> are created.</p>
          <table className="grid">
            <thead><tr><th>CSV column</th><th>→ Import as</th><th>Sample values</th></tr></thead>
            <tbody>
              {header.map((h, i) => {
                const t = target(h);
                return (
                  <tr key={i}>
                    <td className="mono">{h}</td>
                    <td>
                      <select value={t} onChange={(e) => setMapping((m) => ({ ...m, [h]: e.target.value }))}>
                        <optgroup label="Fields">{known.map((k) => <option key={k} value={k}>{k}</option>)}</optgroup>
                        <optgroup label="Other"><option value={PARAM}>param “{norm(h)}”</option><option value={SKIP}>skip column</option></optgroup>
                      </select>
                      {t === PARAM && <span className="badge accent" style={{ marginLeft: 6 }}>param</span>}
                    </td>
                    <td className="small muted ellipsis" style={{ maxWidth: 360 }}>{rows.slice(1, 4).map((r) => r[i]).filter(Boolean).join(' · ')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="row" style={{ marginTop: 10 }}>
            <span className="small muted">Default container for rows without one:</span>
            <ContainerSelect value={container} onChange={setContainer} />
            <span className="spacer" />
            <button onClick={() => run.mutate(true)} disabled={run.isPending}>Dry run</button>
            <button className="primary" onClick={() => run.mutate(false)} disabled={run.isPending || !result?.dry_run}>Import {rows.length - 1} rows</button>
          </div>
          {!result?.dry_run && <div className="small faint" style={{ marginTop: 4 }}>Run a dry run first; the import button unlocks after the preview.</div>}
        </div>
      )}

      {run.isPending && <div style={{ marginTop: 12 }}><Spinner label="Working…" /></div>}
      {run.error ? <div style={{ marginTop: 12 }}><ErrorBox error={run.error} prefix="Import" /></div> : null}
      {result && (
        <div className="card" style={{ marginTop: 12 }}>
          <h2>{result.dry_run ? 'Dry-run preview' : 'Import result'}</h2>
          <div className="row small">
            <span className="badge">{result.rows} rows</span>
            {!result.dry_run && <span className="badge ok">{result.created} created</span>}
            <span className={`badge ${result.errors.length ? 'danger' : ''}`}>{result.errors.length} errors</span>
          </div>
          {result.errors.length > 0 && <pre className="code small" style={{ whiteSpace: 'pre-wrap', padding: 8, marginTop: 8 }}>{result.errors.map((e) => (typeof e === 'string' ? e : `row ${e.row}: ${e.error}`)).join('\n')}</pre>}
          {result.preview.length > 0 && (
            <div style={{ overflowX: 'auto', marginTop: 8 }}>
              <table className="grid">
                <thead><tr><th>#</th><th>Name</th><th>Category</th><th>Container</th><th className="num">Qty</th><th>Params</th><th>Flags</th></tr></thead>
                <tbody>
                  {result.preview.map((p) => (
                    <tr key={p.row}>
                      <td className="faint">{p.row}</td>
                      <td>{String(p.name ?? '')}</td>
                      <td>{String(p.category_path ?? p.category_code ?? '')}</td>
                      <td>{String(p.container_path ?? '')}</td>
                      <td className="num">{String(p.quantity ?? '')}</td>
                      <td className="small mono ellipsis" style={{ maxWidth: 260 }}>{p.params ? JSON.stringify(p.params) : ''}</td>
                      <td>
                        {p.category_resolved === false && <span className="badge warn" title="Category not found; item will have no category">no category</span>}{' '}
                        {p.category_resolved === true && <span className="badge ok">category ok</span>}{' '}
                        {p.container_resolved === null && (p.container_path || container) && <span className="badge warn">container will be created</span>}
                        {typeof p.container_resolved === 'string' && <span className="badge ok">container ok</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
