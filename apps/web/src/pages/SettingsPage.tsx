import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AiModelInfo, AiProviderId, LabelSize, Printer, SupplierStatus } from '@inventory/shared';
import { AI_PROVIDERS, AI_PROVIDER_LABEL } from '@inventory/shared';
import { api, errorMessage, notAvailable } from '../api';
import { useAllLabelSizes, usePrinters, useSettings } from '../lib/queries';
import { useToast } from '../lib/toast';
import { fmtAgo, fmtDate, fmtUsd } from '../lib/format';
import type { SettingRow } from '../types';
import { Confirm, ErrorBox, Modal, Spinner } from '../components/Basics';
import { sizeName } from '../components/PrintDialog';
import s from './SettingsPage.module.css';
import { Icon } from '../components/Icon';

const TABS = [['printers', 'Printers'], ['labels', 'Labels'], ['keys', 'API keys'], ['suppliers', 'Suppliers'], ['ai', 'AI'], ['general', 'General']] as const;
type Tab = (typeof TABS)[number][0];

export default function SettingsPage() {
  const { tab = 'printers' } = useParams();
  const nav = useNavigate();
  const t = (tab === 'sizes' ? 'labels' : TABS.some(([k]) => k === tab) ? tab : 'printers') as Tab; // label sizes used to have a tab of their own
  return (
    <div className="page">
      <div className="page-head"><h1>Settings</h1><span className="small muted">There is no app login: this page is only as protected as your network or reverse proxy makes it.</span></div>
      <div className="tabs" role="tablist">{TABS.map(([k, label]) => <button key={k} role="tab" aria-selected={t === k} className={t === k ? 'active' : ''} onClick={() => nav(`/settings/${k}`)}>{label}</button>)}</div>
      {t === 'printers' && <Printers />}
      {t === 'keys' && <ApiKeys />}
      {t === 'suppliers' && <Suppliers />}
      {t === 'ai' && <Ai />}
      {t === 'labels' && <LabelSettings />}
      {t === 'general' && <General />}
    </div>
  );
}

/* ---------- shared: plain setting editors ---------- */
function useSetting() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (body: Record<string, string | boolean | number | null>) => api.patchSettings(body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['settings'] }); toast.ok('Saved'); },
    onError: (e) => toast.error(e, 'Save failed'),
  });
}
function rowFor(rows: SettingRow[] | undefined, key: string) { return rows?.find((r) => r.key === key); }

function TextSetting({ k, label, hint, placeholder, type = 'text', fixedLabel }: { k: string; label: string; hint?: string; placeholder?: string; type?: string; /** use `label` as given, not the server's wording */ fixedLabel?: boolean }) {
  const st = useSettings();
  const m = useSetting();
  const row = rowFor(st.data?.settings, k);
  const [v, setV] = useState('');
  useEffect(() => setV(row?.value ?? ''), [row?.value]);
  return (
    <>
      <label className="lbl" htmlFor={`st-${k}`}>{fixedLabel ? label : row?.label ?? label}</label>
      <div className="col" style={{ gap: 2 }}>
        <div className="row nowrap"><input id={`st-${k}`} type={type} value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} className="grow" onKeyDown={(e) => { if (e.key === 'Enter') m.mutate({ [k]: v || null }); }} />
          <button className="sm" disabled={v === (row?.value ?? '') || m.isPending} onClick={() => m.mutate({ [k]: v || null })}>Save</button></div>
        {hint && <span className="small faint">{hint}</span>}
      </div>
    </>
  );
}
function BoolSetting({ k, label, hint, fixedLabel }: { k: string; label: string; hint?: string; fixedLabel?: boolean }) {
  const st = useSettings();
  const m = useSetting();
  const row = rowFor(st.data?.settings, k);
  const on = row?.value === '1' || row?.value === 'true';
  return (
    <>
      <div className="lbl">{fixedLabel ? label : row?.label ?? label}</div>
      <label><input type="checkbox" checked={on} onChange={(e) => m.mutate({ [k]: e.target.checked ? '1' : '0' })} /> {on ? 'on' : 'off'}{hint && <span className="small faint"> — {hint}</span>}</label>
    </>
  );
}
function SelectSetting({ k, label, options, hint, fixedLabel }: { k: string; label: string; options: Array<[string, string]>; hint?: string; fixedLabel?: boolean }) {
  const st = useSettings();
  const m = useSetting();
  const row = rowFor(st.data?.settings, k);
  return (
    <>
      <label className="lbl" htmlFor={`st-${k}`}>{fixedLabel ? label : row?.label ?? label}</label>
      <div className="row"><select id={`st-${k}`} value={row?.value ?? ''} onChange={(e) => m.mutate({ [k]: e.target.value || null })}><option value="">—</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>{hint && <span className="small faint">{hint}</span>}</div>
    </>
  );
}

/* ---------- Printers ---------- */
function Printers() {
  const q = usePrinters();
  const sizes = useAllLabelSizes();
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<Partial<Printer> | null>(null);
  const [testing, setTesting] = useState<Printer | null>(null);
  const [status, setStatus] = useState<Record<string, string>>({});
  const invalidate = () => qc.invalidateQueries({ queryKey: ['printers'] });
  const del = useMutation({ mutationFn: (id: string) => api.deletePrinter(id), onSuccess: () => { toast.ok('Printer removed'); invalidate(); }, onError: (e) => toast.error(e) });
  const test = useMutation({
    mutationFn: (id: string) => api.testPrinter(id),
    onSuccess: (r) => { toast.ok(r.error ? `Test sent with warning: ${r.error}` : 'Test sheet sent'); invalidate(); },
    onError: (e) => (notAvailable(e) ? toast.warn('Test print is not available yet (label milestone)') : toast.error(e, 'Test print')),
  });
  const ping = async (p: Printer) => {
    setStatus((m) => ({ ...m, [p.id]: '…' }));
    try { const r = await api.printerStatus(p.id); setStatus((m) => ({ ...m, [p.id]: r.ok || r.reachable ? `reachable${r.status ? ` · ${typeof r.status === 'string' ? r.status : JSON.stringify(r.status)}` : ''}` : `unreachable${r.error ? `: ${r.error}` : ''}` })); invalidate(); }
    catch (e) { setStatus((m) => ({ ...m, [p.id]: notAvailable(e) ? 'status route not available yet' : errorMessage(e) })); }
  };
  return (
    <div className="col">
      <div className="row"><span className="muted small">Zebra printers on the LAN (raw ZPL over TCP 9100). The printer whose loaded media matches a label is picked automatically.</span><span className="spacer" /><button className="primary sm" onClick={() => setEditing({ port: 9100, dpi: 300, darkness: 20, print_speed_ips: 3 })}>+ Printer</button></div>
      {q.isLoading && <Spinner />}
      {q.error && <ErrorBox error={q.error} />}
      {q.data?.length === 0 && <div className="empty">No printers yet.</div>}
      {q.data?.map((p) => (
        <div key={p.id} className="card row" style={{ alignItems: 'flex-start' }}>
          <div className="col grow" style={{ gap: 2 }}>
            <div className="row"><b>{p.name}</b>{p.is_default ? <span className="badge accent">default</span> : null}{p.ascii_safe ? <span className="badge" title="Ω → R, µ → u on this printer">ascii-safe</span> : null}</div>
            <div className="small muted">{p.host}:{p.port} · {p.dpi} dpi · loaded: <b>{sizeName(sizes.data, p.loaded_label_size_id)}</b> · darkness {p.darkness} · {p.print_speed_ips} ips</div>
            <div className="small faint">{p.last_ok_at ? `last OK ${fmtAgo(p.last_ok_at)}` : 'never confirmed'}{p.last_error ? ` · last error: ${p.last_error}` : ''}{status[p.id] ? ` · ${status[p.id]}` : ''}</div>
          </div>
          <div className="row nowrap">
            <button className="sm" onClick={() => ping(p)}>Status</button>
            <button className="sm" onClick={() => setTesting(p)}>Test print</button>
            <button className="sm" onClick={() => setEditing(p)}>Edit</button>
            <button className="ghost sm" onClick={() => del.mutate(p.id)} aria-label="Delete printer"><Icon name="close" /></button>
          </div>
        </div>
      ))}
      {editing && <PrinterForm p={editing} sizes={sizes.data ?? []} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); invalidate(); }} />}
      <Confirm open={!!testing} title={`Send a test sheet to ${testing?.name}?`} body={`Prints one calibration label on the loaded ${sizeName(sizes.data, testing?.loaded_label_size_id)} media.`} confirmLabel="Print test" onCancel={() => setTesting(null)} onConfirm={() => { test.mutate(testing!.id); setTesting(null); }} />
    </div>
  );
}

function PrinterForm({ p, sizes, onClose, onSaved }: { p: Partial<Printer>; sizes: LabelSize[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Partial<Printer>>({ ...p });
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => (p.id ? api.updatePrinter(p.id, f) : api.createPrinter(f as Partial<Printer> & { name: string; host: string })),
    onSuccess: () => { toast.ok('Printer saved'); onSaved(); },
    onError: (e) => toast.error(e, 'Save failed'),
  });
  const set = <K extends keyof Printer>(k: K, v: Printer[K]) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Modal title={p.id ? `Edit ${p.name}` : 'New printer'} onClose={onClose}>
      <form className="form-grid" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <label className="lbl" htmlFor="p-name">Name</label><input id="p-name" autoFocus value={f.name ?? ''} onChange={(e) => set('name', e.target.value)} required />
        <label className="lbl" htmlFor="p-host">Host</label><div className="row"><input id="p-host" value={f.host ?? ''} onChange={(e) => set('host', e.target.value)} placeholder="192.168.1.51" required /><input type="number" value={f.port ?? 9100} onChange={(e) => set('port', Number(e.target.value))} style={{ width: 90 }} aria-label="Port" /></div>
        <label className="lbl" htmlFor="p-dpi">DPI</label><select id="p-dpi" value={f.dpi ?? 300} onChange={(e) => set('dpi', Number(e.target.value))}><option value={203}>203</option><option value={300}>300</option><option value={600}>600</option></select>
        <label className="lbl" htmlFor="p-media">Loaded media</label><select id="p-media" value={f.loaded_label_size_id ?? ''} onChange={(e) => set('loaded_label_size_id', e.target.value || null)}><option value="">unknown</option>{sizes.filter((z) => z.orientation !== 'landscape').map((z) => <option key={z.id} value={z.id}>{z.name}{z.hidden ? ' (hidden)' : ''}</option>)}</select>
        <label className="lbl" htmlFor="p-dark">Darkness</label><div className="row"><input id="p-dark" type="range" min={0} max={30} value={f.darkness ?? 20} onChange={(e) => set('darkness', Number(e.target.value))} className="grow" /><b style={{ width: 24 }}>{f.darkness ?? 20}</b></div>
        <label className="lbl" htmlFor="p-speed">Speed (ips)</label><input id="p-speed" type="number" min={1} max={14} value={f.print_speed_ips ?? 3} onChange={(e) => set('print_speed_ips', Number(e.target.value))} style={{ width: 80 }} />
        <div className="lbl">Flags</div>
        <div className="row"><label><input type="checkbox" checked={!!f.is_default} onChange={(e) => set('is_default', e.target.checked ? 1 : 0)} /> default printer</label><label><input type="checkbox" checked={!!f.ascii_safe} onChange={(e) => set('ascii_safe', e.target.checked ? 1 : 0)} /> ascii-safe (no Ω/µ glyphs)</label></div>
        <div /><div className="row" style={{ justifyContent: 'flex-end' }}><button type="button" onClick={onClose}>Cancel</button><button type="submit" className="primary" disabled={m.isPending}>Save</button></div>
      </form>
    </Modal>
  );
}

/* ---------- Label sizes ---------- */
function Sizes() {
  const q = useAllLabelSizes();
  const printers = usePrinters();
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<Partial<LabelSize> | null>(null);
  const invalidate = () => qc.invalidateQueries({ queryKey: ['label-sizes'] });
  const del = useMutation({ mutationFn: (id: string) => api.deleteLabelSize(id), onSuccess: () => { toast.ok('Size removed'); invalidate(); }, onError: (e) => toast.error(e) });
  const save = useMutation({
    mutationFn: (f: Partial<LabelSize>) => (f.id ? api.updateLabelSize(f.id, f) : api.createLabelSize(f as Partial<LabelSize> & { name: string; width_in: number; height_in: number })),
    onSuccess: () => { toast.ok('Saved'); setEditing(null); invalidate(); }, onError: (e) => toast.error(e, 'Save failed'),
  });
  const toggleHidden = useMutation({ mutationFn: (z: LabelSize) => api.updateLabelSize(z.id, { hidden: z.hidden ? 0 : 1 }), onSuccess: invalidate, onError: (e) => toast.error(e) });
  const paper = (z: LabelSize) => `${z.width_in} × ${z.height_in} in${z.orientation === 'landscape' ? ', printed sideways' : ''}`;
  return (
    <section className="col" style={{ gap: 8 }}>
      <div className="row"><h2 style={{ margin: 0 }}>Label sizes</h2><span className="spacer" /><button className="sm" onClick={() => setEditing({ variant: 'container-small', orientation: 'portrait', hidden: 0 })}>+ Size</button></div>
      <p className={s.help}>A ticked size can be chosen wherever a label is printed. An unticked size is only hidden: containers that already use it keep it.</p>
      {q.isLoading && <Spinner />}
      {q.data && (
        <div className="card pad0" style={{ overflowX: 'auto' }}><table className="grid">
          <thead><tr><th>Offer</th><th>Size</th><th>Roll</th><th>Layout</th><th>Printer</th><th></th></tr></thead>
          <tbody>{q.data.map((z) => (
            <tr key={z.id} style={z.hidden ? { color: 'var(--fg-faint)' } : undefined}><td><input type="checkbox" checked={!z.hidden} onChange={() => toggleHidden.mutate(z)} aria-label={`Offer ${z.name}`} /></td><td><b>{z.name}</b></td><td title={`${z.width_dots} × ${z.height_dots} dots at 300 dpi`}>{paper(z)}</td><td>{LAYOUT[z.variant] ?? z.variant}</td>
              <td>{printers.data?.find((p) => p.id === z.default_printer_id)?.name ?? <span className="faint">the one with this roll</span>}</td>
              <td className="actions"><button className="sm" onClick={() => setEditing(z)}>Edit</button>{z.is_builtin ? null : <> <button className="ghost sm" onClick={() => del.mutate(z.id)} aria-label={`Delete ${z.name}`}><Icon name="close" /></button></>}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {editing && (
        <Modal title={editing.id ? `Edit ${editing.name}` : 'New label size'} onClose={() => setEditing(null)}>
          <form className="form-grid" onSubmit={(e) => { e.preventDefault(); save.mutate(editing); }}>
            <label className="lbl" htmlFor="z-name">Name</label><input id="z-name" autoFocus value={editing.name ?? ''} onChange={(e) => setEditing({ ...editing, name: e.target.value })} required />
            <label className="lbl">Roll, width × height (inches)</label><div className="row"><input type="number" step="0.05" min={0.25} value={editing.width_in ?? ''} onChange={(e) => setEditing({ ...editing, width_in: Number(e.target.value) })} style={{ width: 90 }} required aria-label="Width" /> × <input type="number" step="0.05" min={0.25} value={editing.height_in ?? ''} onChange={(e) => setEditing({ ...editing, height_in: Number(e.target.value) })} style={{ width: 90 }} required aria-label="Height" /></div>
            <label className="lbl" htmlFor="z-or">Printed</label><select id="z-or" value={editing.orientation ?? 'portrait'} onChange={(e) => setEditing({ ...editing, orientation: e.target.value as LabelSize['orientation'] })}><option value="portrait">upright</option><option value="landscape">sideways (turned a quarter on the same roll)</option></select>
            <label className="lbl" htmlFor="z-var">Layout</label><select id="z-var" value={editing.variant ?? 'container-small'} onChange={(e) => setEditing({ ...editing, variant: e.target.value as LabelSize['variant'] })}>{Object.entries(LAYOUT).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <div className="lbl">Offer</div><label><input type="checkbox" checked={!editing.hidden} onChange={(e) => setEditing({ ...editing, hidden: e.target.checked ? 0 : 1 })} /> can be chosen when printing</label>
            <label className="lbl" htmlFor="z-pr">Printer</label><select id="z-pr" value={editing.default_printer_id ?? ''} onChange={(e) => setEditing({ ...editing, default_printer_id: e.target.value || null })}><option value="">the one with this roll loaded</option>{printers.data?.map((p) => <option key={p.id} value={p.id}>always {p.name}</option>)}</select>
            <div /><div className="row" style={{ justifyContent: 'flex-end' }}><button type="button" onClick={() => setEditing(null)}>Cancel</button><button type="submit" className="primary" disabled={save.isPending}>Save</button></div>
          </form>
        </Modal>
      )}
    </section>
  );
}

/** What a size's layout is for, in words (the stored value is the key). */
const LAYOUT: Record<string, string> = {
  'container-large': 'Container, large: number, name, contents list',
  'container-small': 'Container, small: number, name, a few lines',
  'container-quarter': 'Container, a quarter of the label (cut out by hand)',
  shelf: 'Shelf strip',
  item: 'Single item',
  compartment: 'Single item, compartment strip',
  auto: 'Chosen from the shape',
};

/* ---------- API keys ---------- */
const PROVIDER_FOR: Record<string, string> = { anthropic_api_key: 'anthropic', google_ai_api_key: 'google', openrouter_api_key: 'openrouter', digikey_client_id: 'digikey', digikey_client_secret: 'digikey', mouser_api_key: 'mouser', nexar_client_id: 'octopart', nexar_client_secret: 'octopart', lcsc_api_key: 'lcsc', lcsc_api_secret: 'lcsc', rs_api_key: 'rs' };

function ApiKeys() {
  const st = useSettings();
  if (st.isLoading) return <Spinner />;
  if (st.error) return <ErrorBox error={st.error} />;
  const secrets = st.data!.settings.filter((r) => r.is_secret);
  const anyReentry = secrets.some((r) => r.needs_reentry);
  return (
    <div className="col">
      <p className="small muted">Keys are encrypted at rest (AES-256-GCM, key derived from <code>INVENTORY_SECRET</code>) and never sent back to the browser. {anyReentry && <b style={{ color: 'var(--warn)' }}>Some keys could not be decrypted — INVENTORY_SECRET changed; re-enter them.</b>}</p>
      <div className="card">{secrets.map((r) => <SecretRow key={r.key} row={r} />)}</div>
    </div>
  );
}

function SecretRow({ row }: { row: SettingRow }) {
  const [v, setV] = useState('');
  const [show, setShow] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const m = useSetting();
  const provider = PROVIDER_FOR[row.key] ?? row.key.split('_')[0];
  const test = useMutation({
    mutationFn: () => api.testProvider(provider),
    onSuccess: (r) => setTestResult(r.ok === false ? `✗ ${r.error ?? r.message ?? 'failed'}` : `✓ ${r.message ?? 'OK'}`),
    onError: (e) => setTestResult(`✗ ${notAvailable(e) ? 'test route not available yet' : errorMessage(e)}`),
  });
  return (
    <div className={s.keyRow}>
      <div><b>{row.label ?? row.key}</b><div className="small faint mono">{row.key}</div></div>
      <div className="col" style={{ gap: 4 }}>
        <div className="row nowrap">
          <input type={show ? 'text' : 'password'} value={v} onChange={(e) => setV(e.target.value)} placeholder={row.configured ? 'enter a new value to replace' : 'paste key…'} className="grow" autoComplete="off" />
          <button className="ghost sm" onClick={() => setShow((x) => !x)} aria-label={show ? 'Hide' : 'Show'}>{show ? 'Hide' : 'Show'}</button>
          <button className="sm primary" disabled={!v || m.isPending} onClick={() => { m.mutate({ [row.key]: v }); setV(''); }}>Save</button>
        </div>
        <div className={s.status}>
          {row.configured ? <>Configured{row.last4 ? <> · ends in <span className="mono">••••{row.last4}</span></> : null}{row.updated_at ? ` · updated ${fmtDate(row.updated_at, false)}` : ''}</> : <span className="faint">Not configured</span>}
          {row.needs_reentry && <span className="badge warn" style={{ marginLeft: 6 }}>needs re-entry</span>}
          {testResult && <span style={{ marginLeft: 8 }}>{testResult}</span>}
        </div>
      </div>
      <div className="row nowrap">
        <button className="sm" disabled={!row.configured || test.isPending} onClick={() => { setTestResult(null); test.mutate(); }}>{test.isPending ? '…' : 'Test'}</button>
        <button className="ghost sm" disabled={!row.configured} onClick={() => m.mutate({ [row.key]: null })}>Remove</button>
      </div>
    </div>
  );
}

/* ---------- Suppliers ---------- */
function Suppliers() {
  const st = useSettings();
  const m = useSetting();
  const qc = useQueryClient();
  const toast = useToast();
  const health = useQuery({ queryKey: ['suppliers', 'status'], queryFn: api.supplierStatus, retry: false });
  const reset = useMutation({ mutationFn: (id: string) => api.resetSupplier(id), onSuccess: () => { toast.ok('Cooldown reset'); qc.invalidateQueries({ queryKey: ['suppliers'] }); }, onError: (e) => toast.error(e) });
  const ids = ['rs', 'digikey', 'mouser', 'octopart', 'lcsc'];
  const statusOf = (id: string): SupplierStatus | undefined => health.data?.find((h) => h.id === id);
  return (
    <div className="col">
      {health.error ? <ErrorBox error={health.error} prefix="Supplier status" /> : null}
      <div className="card pad0"><table className="grid">
        <thead><tr><th>Supplier</th><th>Enabled</th><th>Mode</th><th>Health</th><th></th></tr></thead>
        <tbody>{ids.map((id) => {
          const row = rowFor(st.data?.settings, `supplier_enabled_${id}`);
          const on = row ? row.value !== '0' && row.value !== 'false' : true;
          const h = statusOf(id);
          const cooling = h?.cooldown_until && new Date(h.cooldown_until) > new Date();
          return (
            <tr key={id}>
              <td><b>{id}</b></td>
              <td><label><input type="checkbox" checked={on} onChange={(e) => m.mutate({ [`supplier_enabled_${id}`]: e.target.checked ? '1' : '0' })} /> {on ? 'on' : 'off'}</label></td>
              <td>{h ? <span className={`badge ${h.mode === 'api' ? 'ok' : h.mode === 'scrape' ? 'warn' : ''}`}>{h.mode}</span> : <span className="faint">—</span>}</td>
              <td className="small">{h ? <>{h.last_success_at ? <span className="ok">ok {fmtAgo(h.last_success_at)}</span> : <span className="faint">no successful call yet</span>}{h.last_error && <div style={{ color: 'var(--danger)' }}>{h.last_error} <span className="faint">({fmtAgo(h.last_error_at)})</span></div>}{cooling && <div className="warn">cooling down until {fmtDate(h.cooldown_until)}</div>}</> : ''}</td>
              <td className="actions">{(cooling || h?.last_error) && <button className="sm" onClick={() => reset.mutate(id)}>Reset cooldown</button>}</td>
            </tr>
          );
        })}</tbody>
      </table></div>
      <div className="card form-grid">
        <TextSetting k="supplier_country" label="Country" placeholder="GB" hint="ISO country for pricing/stock" />
        <TextSetting k="supplier_currency" label="Currency" placeholder="GBP" />
      </div>
      <ScrapeSettings />
      <p className="small muted">API credentials live under <b>API keys</b>. Suppliers without keys fall back to scrape mode where available.</p>
    </div>
  );
}

/* ---------- scraping (HTTP layer) ---------- */
function ScrapeSettings() {
  const info = useQuery({ queryKey: ['scrape', 'status'], queryFn: api.scrapeStatus, retry: false });
  const st = useSettings();
  const m = useSetting();
  const d = info.data;
  return (
    <div className="card form-grid">
      <TextSetting k="scrape_user_agent" label="Browser user agent" placeholder={d?.defaultUserAgent ?? 'Mozilla/5.0 …'} hint={`sent on supplier page requests; blank = default (${d?.defaultUserAgent ?? 'current Chrome on Windows 11'})`} />
      <div />
      <div className="row"><button className="sm" disabled={m.isPending || !rowFor(st.data?.settings, 'scrape_user_agent')?.value} onClick={() => m.mutate({ scrape_user_agent: null })}>Reset to default</button></div>
      {d?.curl.available && d.curl.impersonate && d.curl.profiles.length > 0
        ? <SelectSetting k="scrape_tls_profile" label="TLS profile" options={d.curl.profiles.map((p) => [p, p])} hint={`curl-impersonate target; blank = newest Chrome (${d.curl.profile})`} />
        : <TextSetting k="scrape_tls_profile" label="TLS profile" placeholder="chrome150" hint="curl-impersonate target; blank = newest Chrome" />}
      <div className="lbl">HTTP layer</div>
      <div className="small muted">{info.isLoading ? '…' : d?.curl.available ? <>curl-impersonate <span className="mono">{d.curl.binary}</span>{d.curl.impersonate ? <> · profile <b>{d.curl.profile}</b></> : ' · legacy Chrome 116 build'}</> : <span className="warn">no curl-impersonate binary found — plain Node fetch (bot-protected sites will refuse); the Docker image ships one</span>}</div>
    </div>
  );
}

/* ---------- AI ---------- */
function Ai() {
  const st = useSettings();
  const spend = st.data?.spend;
  return (
    <div className="col">
      {spend && (
        <div className={s.spend}>
          {(['today', 'week', 'month', 'all_time'] as const).map((k) => <div key={k} className="card"><span className="small muted">{k.replace('_', ' ')}</span><b>{fmtUsd(spend[k].cost_usd)}</b><span className="small faint">{spend[k].calls} calls · {spend[k].input_tokens + spend[k].output_tokens} tokens</span></div>)}
        </div>
      )}
      <div className="card form-grid">
        <SelectSetting k="ai_default_provider" label="Default provider" options={AI_PROVIDERS.map((p) => [p, AI_PROVIDER_LABEL[p]])} />
        <ModelSetting k="ai_anthropic_model" provider="anthropic" label="Anthropic model" placeholder="claude-sonnet-5-5" />
        <ModelSetting k="ai_google_model" provider="google" label="Google model" placeholder="gemini-2.5-flash" />
        <ModelSetting k="ai_openrouter_model" provider="openrouter" label="OpenRouter model" placeholder="anthropic/claude-sonnet-5.5" />
        <BoolSetting k="ai_classify_fallback" label="Classify fallback" hint="ask the model to classify supplier results the rules cannot" />
      </div>
      <p className="small muted">Keys are entered under <b>API keys</b>. Model boxes autocomplete from each provider's live catalogue (OpenRouter needs no key; Anthropic and Google list once a key is saved) with USD per million tokens and the context window. Photo identification and classification record their cost per call; totals above come from that log.</p>
    </div>
  );
}

/** Model id box with a datalist from `/api/ai/models/:provider`; the chosen (or typed) model's price and context show under it. */
function ModelSetting({ k, provider, label, placeholder }: { k: string; provider: AiProviderId; label: string; placeholder: string }) {
  const st = useSettings();
  const m = useSetting();
  const row = rowFor(st.data?.settings, k);
  const [v, setV] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => setV(row?.value ?? ''), [row?.value]);
  const cat = useQuery({ queryKey: ['ai', 'models', provider], queryFn: () => api.aiModels(provider), staleTime: 3600_000, retry: false });
  const models = cat.data?.models ?? [];
  const current = models.find((x) => x.id === (v || placeholder)) ?? null;
  // the datalist takes up to 60 entries: those matching what is typed first, newest first after that
  const needle = (q || v).toLowerCase();
  const shown = (needle ? [...models.filter((x) => x.id.toLowerCase().includes(needle) || x.name.toLowerCase().includes(needle)), ...models.filter((x) => !(x.id.toLowerCase().includes(needle) || x.name.toLowerCase().includes(needle)))] : models).slice(0, 60);
  const listId = `ml-${k}`;
  return (
    <>
      <label className="lbl" htmlFor={`st-${k}`}>{row?.label ?? label}</label>
      <div className="col" style={{ gap: 2 }}>
        <div className="row nowrap">
          <input id={`st-${k}`} list={listId} value={v} onChange={(e) => { setV(e.target.value); setQ(e.target.value); }} placeholder={placeholder} className="grow mono" autoComplete="off" spellCheck={false}
            onKeyDown={(e) => { if (e.key === 'Enter') m.mutate({ [k]: v || null }); }} />
          <datalist id={listId}>{shown.map((x) => <option key={x.id} value={x.id}>{modelOptionLabel(x)}</option>)}</datalist>
          <button className="sm" disabled={v === (row?.value ?? '') || m.isPending} onClick={() => m.mutate({ [k]: v || null })}>Save</button>
        </div>
        <span className="small faint">
          {current ? <>{current.name !== current.id ? <>{current.name} · </> : null}{modelCostLine(current)}</>
            : cat.isLoading ? 'loading model list…'
            : v && models.length ? <span className="warn">not in the {cat.data?.source === 'provider' ? 'provider\'s list' : 'pricing table'} — saved as typed; cost will be recorded as 0 unless priced via ai_pricing</span>
            : cat.data?.error ? cat.data.error
            : `${models.length} models${cat.data?.source === 'provider' ? '' : ' with known prices'} · type to search`}
        </span>
      </div>
    </>
  );
}
const fmtPerM = (n: number | null) => (n === null ? '?' : n === 0 ? 'free' : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
const fmtCtx = (n: number | null) => (n === null ? null : n >= 1_000_000 ? `${(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}M ctx` : `${Math.round(n / 1000)}k ctx`);
function modelCostLine(x: AiModelInfo): string {
  const parts = [x.input_per_m === 0 && x.output_per_m === 0 ? 'free' : `${fmtPerM(x.input_per_m)} in / ${fmtPerM(x.output_per_m)} out per 1M tokens`];
  const ctx = fmtCtx(x.context_length); if (ctx) parts.push(ctx);
  if (x.image_per_k) parts.push(`$${x.image_per_k.toFixed(2)} per 1k images`);
  if (!x.vision) parts.push('no vision');
  return parts.join(' · ');
}
function modelOptionLabel(x: AiModelInfo): string {
  const price = x.input_per_m === null ? '' : x.input_per_m === 0 && x.output_per_m === 0 ? 'free' : `${fmtPerM(x.input_per_m)}/${fmtPerM(x.output_per_m)} per 1M`;
  return [x.name !== x.id ? x.name : '', price, fmtCtx(x.context_length) ?? ''].filter(Boolean).join(' · ');
}

/* ---------- Labels ---------- */
/** One switch with what it does written under it; `children` show only while it is on. */
function Switch({ k, title, text, children }: { k: string; title: string; text: React.ReactNode; children?: React.ReactNode }) {
  const st = useSettings();
  const m = useSetting();
  const v = rowFor(st.data?.settings, k)?.value;
  const on = v === '1' || v === 'true';
  return (
    <div className={s.switch}>
      <label><input type="checkbox" checked={on} disabled={m.isPending} onChange={(e) => m.mutate({ [k]: e.target.checked ? '1' : '0' })} /> <b>{title}</b></label>
      <div className={s.help}>{text}</div>
      {on && children ? <div className={`form-grid ${s.under}`}>{children}</div> : null}
    </div>
  );
}

function LabelSettings() {
  const sizes = useAllLabelSizes();
  return (
    <div className="col" style={{ gap: 20 }}>
      <Sizes />
      <section className="col" style={{ gap: 8 }}>
        <h2 style={{ margin: 0 }}>What is printed</h2>
        <p className={s.help}>A container&apos;s label always has its number in a black square, its name, a short list of what is inside, and a QR code that opens it. Buildings and rooms get no label.</p>
        <div className="card col" style={{ gap: 14 }}>
          <Switch k="label_show_header" title="Add a header line and initials" text="A line of your own at the top of large labels, and initials in the corner. Off gives a cleaner label.">
            <TextSetting k="label_header_text" label="Header line" placeholder="WORKSHOP" fixedLabel />
            <TextSetting k="label_owner_initials" label="Initials" placeholder="RK" fixedLabel />
          </Switch>
          <Switch k="item_labels_enabled" title="Labels for single items too" text="Shows a label and a print button on every item as well. Off: only containers are labelled, which is the usual way.">
            <SelectSetting k="default_item_label_size_id" label="Size for an item label" fixedLabel options={(sizes.data ?? []).filter((z) => z.variant === 'item' || z.variant === 'compartment').map((z) => [z.id, `${z.name}${z.hidden ? ' (not offered)' : ''}`])} />
            <BoolSetting k="auto_print_on_save" label="Print when a new item is saved" fixedLabel />
          </Switch>
        </div>
      </section>
      <section className="col" style={{ gap: 8 }}>
        <h2 style={{ margin: 0 }}>Previews</h2>
        <div className="card">
          <Switch k="labelary_enabled" title="Exact previews from labelary.com" text="The label is sent to labelary.com, which returns a picture of exactly what the printer will produce. Off: the picture is drawn on this server, nothing is sent out, and the lettering is only approximate." />
        </div>
      </section>
    </div>
  );
}

/* ---------- General ---------- */
function General() {
  const health = useQuery({ queryKey: ['health'], queryFn: api.health });
  return (
    <div className="col">
      <div className="card form-grid">
        <TextSetting k="public_url" label="Public URL" placeholder={health.data?.publicUrl ?? 'https://inventory.example.com'} hint="used in QR codes; overrides PUBLIC_URL from the environment" type="url" />
      </div>
      <Backups />
      {health.data && <div className="small faint">server {health.data.version} · {health.data.counts.items} items · {health.data.counts.containers} containers · {health.data.counts.categories} categories · time {fmtDate(health.data.time)}</div>}
    </div>
  );
}

function fmtSize(n: number): string { return n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} kB`; }

/** Daily backup: on/off, back up now, what is kept (the database snapshots and the copy of the photos). */
function Backups() {
  const qc = useQueryClient();
  const toast = useToast();
  const st = useQuery({ queryKey: ['backups'], queryFn: api.backups });
  const run = useMutation({
    mutationFn: api.backupNow,
    onSuccess: (r) => { const f = r.files; toast.ok(`Backup written${f && (f.added || f.removed) ? ` · photos: ${f.added} added, ${f.removed} removed` : ''}`); qc.invalidateQueries({ queryKey: ['backups'] }); },
    onError: (e) => toast.error(e, 'Backup failed'),
  });
  const b = st.data;
  return (
    <div className="card col" style={{ gap: 10 }}>
      <div className="row"><h3 style={{ margin: 0 }}>Backups</h3><span className="spacer" /><button className="primary sm" disabled={run.isPending} onClick={() => run.mutate()}>{run.isPending ? 'Backing up…' : 'Back up now'}</button></div>
      <Switch k="backup_enabled" title="Back up by itself" text="A snapshot of the database every 24 hours, and the photos kept in step with it every 10 minutes." />
      {b && (
        <>
          <table className="grid">
            <thead><tr><th></th><th>Last</th><th className="num">Size</th><th>Kept</th></tr></thead>
            <tbody>
              <tr><td><b>Database</b></td><td>{b.last ? fmtAgo(b.last) : 'never'}{b.enabled && b.next ? <span className="faint"> · next {fmtDate(b.next)}</span> : null}</td><td className="num">{fmtSize(b.total_size)}</td><td>{b.backups.length} snapshot{b.backups.length === 1 ? '' : 's'}: {b.retention}</td></tr>
              <tr><td><b>Photos</b></td><td>{b.files ? fmtAgo(b.files.at) : 'never'}</td><td className="num">{b.files ? fmtSize(b.files.size) : ''}</td><td>{b.files ? `${b.files.files} photo${b.files.files === 1 ? '' : 's'}: ` : ''}one copy, the same as on the server. Each check copies only new or changed photos and removes deleted ones.</td></tr>
            </tbody>
          </table>
          <div className={s.help}>Stored in <code>{b.dir}</code> on the server{b.enabled ? '' : '. Backing up by itself is off'}.</div>
          {b.backups.length > 0 && (
            <details>
              <summary className="small">Download a database snapshot</summary>
              <div className="col" style={{ gap: 2, maxHeight: 220, overflow: 'auto', marginTop: 6 }}>
                {b.backups.map((x) => <div key={x.name} className="row small"><span>{fmtDate(x.at)}</span><span className="faint">{fmtSize(x.size)}</span><span className="spacer" /><a href={`/api/backups/${x.name}`} download>Download</a></div>)}
              </div>
            </details>
          )}
        </>
      )}
    </div>
  );
}
