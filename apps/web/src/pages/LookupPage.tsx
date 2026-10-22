import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { IdentifyCandidate, IdentifyResponse, LookupCard, NormalizedPart, SupplierStatus } from '@inventory/shared';
import { api, errorMessage, notAvailable, subscribe } from '../api';
import { useSettings } from '../lib/queries';
import { useToast } from '../lib/toast';
import { fmtAgo, fmtMoney, fmtUsd } from '../lib/format';
import { showParam } from '../lib/params';
import { ErrorBox, NotAvailable, Spinner } from '../components/Basics';
import type { Prefill } from './ItemNewPage';
import s from './LookupPage.module.css';

type Status = 'idle' | 'streaming' | 'done' | 'unavailable' | 'error';

export default function LookupPage() {
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') ?? '');
  const [cards, setCards] = useState<LookupCard[]>([]);
  const [detected, setDetected] = useState<{ kind: string; supplier?: string; value: string } | null>(null);
  const [errors, setErrors] = useState<Array<{ supplier: string; error: string }>>([]);
  const [status, setStatus] = useState<Status>('idle');
  const [googleUrl, setGoogleUrl] = useState<string | null>(null);
  const [supplierUrl, setSupplierUrl] = useState<string | null>(null);
  const handle = useRef<{ close(): void } | null>(null);
  const nav = useNavigate();
  const toast = useToast();
  const health = useQuery({ queryKey: ['suppliers', 'status'], queryFn: api.supplierStatus, refetchInterval: 30_000, retry: false });

  const run = useCallback((text: string) => {
    const query = text.trim();
    if (!query) return;
    handle.current?.close();
    setCards([]); setErrors([]); setDetected(null); setStatus('streaming'); setGoogleUrl(`https://www.google.com/search?q=${encodeURIComponent(query)}`);
    setSp({ q: query }, { replace: true });
    handle.current = subscribe(api.lookupStreamUrl(query), (name, data) => {
      const d = data as Record<string, unknown>;
      if (name === 'detected') setDetected(d as { kind: string; supplier?: string; value: string });
      else if (name === 'card') setCards((cs) => { const c = data as LookupCard; const i = cs.findIndex((x) => x.key === c.key); if (i < 0) return [...cs, c].sort((a, b) => b.bestScore - a.bestScore); const n = [...cs]; n[i] = c; return n; });
      else if (name === 'error') setErrors((es) => [...es, { supplier: String(d.supplier ?? '?'), error: String(d.error ?? d.message ?? 'error') }]);
      else if (name === 'done') { if (typeof d.googleUrl === 'string') setGoogleUrl(d.googleUrl); setSupplierUrl(typeof d.supplierUrl === 'string' ? d.supplierUrl : null); if (Array.isArray(d.cards) && d.cards.length) setCards(d.cards as LookupCard[]); setStatus('done'); handle.current?.close(); }
    }, async (err, fatal) => {
      if (!fatal) return;
      handle.current?.close();
      if (notAvailable(err)) {
        // fall back to the non-streaming route
        try {
          const res = await api.lookup(query);
          setCards(res.cards); setErrors(res.errors); setDetected(res.detected); setGoogleUrl(res.googleUrl); setSupplierUrl(res.supplierUrl ?? null); setStatus('done');
        } catch (e) { setStatus(notAvailable(e) ? 'unavailable' : 'error'); if (!notAvailable(e)) toast.error(e, 'Lookup'); }
      } else setStatus((st) => (st === 'streaming' ? 'done' : st));
    }, ['detected', 'card', 'error', 'done']);
  }, [setSp, toast]);

  useEffect(() => { const initial = sp.get('q'); if (initial) run(initial); return () => handle.current?.close(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const addToInventory = (card: LookupCard, part?: NormalizedPart) => {
    const best = part ?? card.parts[0];
    const cl = card.classified;
    const prefill: Prefill = {
      category_code: cl?.categoryCode ?? undefined, category_id: cl?.categoryId ?? undefined, params: { ...(cl?.params ?? {}) },
      package: cl?.package ?? best?.packaging ?? undefined, mpn: card.mpn ?? undefined, manufacturer: card.manufacturer ?? undefined,
      description: card.description, datasheet_url: card.datasheetUrl ?? undefined, quantity: best?.qtyPerPack ?? 1, source: 'lookup',
      suppliers: card.parts.map((p) => ({ supplier: p.supplier, supplier_part_number: p.supplierPartNumber, url: p.productUrl, unit_price: p.unitPrice, currency: p.currency, price_qty: p.priceBreaks?.[0]?.qty ?? null, stock_hint: p.stock !== null ? String(p.stock) : null })),
    };
    nav('/items/new', { state: { prefill } });
  };

  return (
    <div className="page">
      <div className="page-head"><h1>Lookup</h1><span className="muted">Part numbers, keywords, pasted barcode text — or a photo.</span></div>
      <form className="row nowrap" onSubmit={(e) => { e.preventDefault(); run(q); }}>
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. RC0603FR-0710KL, 2N7002, C98220, or scan a bag label…" style={{ flex: 1, fontSize: 16, minHeight: 42 }} aria-label="Lookup query" />
        <button type="submit" className="primary" style={{ minHeight: 42 }} disabled={status === 'streaming'}>{status === 'streaming' ? <Spinner /> : 'Lookup'}</button>
      </form>
      <HealthStrip statuses={health.data} error={health.error} />

      {detected && <div className="small muted" style={{ marginTop: 8 }}>Detected: <b>{detected.kind}</b>{detected.supplier ? ` (${detected.supplier})` : ''} → <span className="code">{detected.value}</span></div>}
      {status === 'unavailable' && <div style={{ marginTop: 12 }}><NotAvailable what="Supplier lookup" /></div>}
      {status === 'error' && <div style={{ marginTop: 12 }} className="error-box">Lookup failed.</div>}
      {errors.length > 0 && <div className="notice small" style={{ marginTop: 8 }}>{errors.map((e, i) => <div key={i}><b>{e.supplier}</b>: {e.error}</div>)}</div>}

      {(cards.length > 0 || status === 'done' || status === 'streaming') && (
        <div style={{ marginTop: 14 }}>
          <div className="row" style={{ marginBottom: 8 }}>
            <h2 style={{ margin: 0 }}>{cards.length} result{cards.length === 1 ? '' : 's'}</h2>
            {status === 'streaming' && <Spinner label="suppliers responding…" />}
            <span className="spacer" />
            {supplierUrl && <a href={supplierUrl} target="_blank" rel="noreferrer" className="btn sm">Open on {detected?.supplier === 'rs' ? 'RS' : detected?.supplier === 'digikey' ? 'Digi-Key' : detected?.supplier === 'mouser' ? 'Mouser' : detected?.supplier === 'lcsc' ? 'LCSC' : 'supplier'} ↗</a>}
            {googleUrl && <a href={googleUrl} target="_blank" rel="noreferrer" className="btn sm">Search Google ↗</a>}
          </div>
          {cards.length === 0 && status === 'done' && <div className="empty">Nothing found. <Link to={`/items/new?q=${encodeURIComponent(q)}`}>Add it manually</Link>.</div>}
          <div className={s.cards}>{cards.map((c) => <Card key={c.key} card={c} onAdd={addToInventory} />)}</div>
        </div>
      )}

      <hr />
      <Identify onLookup={(t) => { setQ(t); run(t); }} />
    </div>
  );
}

function HealthStrip({ statuses, error }: { statuses?: SupplierStatus[]; error: unknown }) {
  if (error) return <div className="small faint" style={{ marginTop: 6 }}>{notAvailable(error) ? 'Supplier status not available yet.' : errorMessage(error)}</div>;
  if (!statuses?.length) return null;
  return (
    <div className={s.health} style={{ marginTop: 8 }}>
      {statuses.map((st) => {
        const cooling = st.cooldown_until && new Date(st.cooldown_until) > new Date();
        const cls = !st.enabled || st.mode === 'disabled' ? '' : cooling ? s.cool : st.last_error && (!st.last_success_at || new Date(st.last_error_at!) > new Date(st.last_success_at)) ? s.err : st.last_success_at ? s.ok : '';
        return (
          <span key={st.id} className="badge" title={`${st.mode}${st.last_error ? ` · last error: ${st.last_error}` : ''}${st.last_success_at ? ` · ok ${fmtAgo(st.last_success_at)}` : ''}`}>
            <span className={`${s.dot} ${cls}`} />{st.id} <span className="faint">{st.mode}</span>
          </span>
        );
      })}
      <Link to="/settings/suppliers" className="small">configure</Link>
    </div>
  );
}

function Card({ card, onAdd }: { card: LookupCard; onAdd: (c: LookupCard, p?: NormalizedPart) => void }) {
  const cl = card.classified;
  return (
    <div className={`card ${s.card}`}>
      {card.imageUrl ? <img className={s.img} src={card.imageUrl} alt="" loading="lazy" /> : <div className={s.imgPh}>no image</div>}
      <div className="col" style={{ gap: 4, minWidth: 0 }}>
        <div><b>{card.mpn ?? card.description}</b>{card.manufacturer && <span className="muted"> · {card.manufacturer}</span>}</div>
        {card.mpn && <div className="small muted">{card.description}</div>}
        {cl && cl.categoryCode && (
          <div className="small">
            <span className="badge accent" title={`classified via ${cl.via}, confidence ${(cl.confidence * 100).toFixed(0)}%`}>{cl.categoryPath ?? cl.categoryCode}</span>
            {cl.package && <span className="badge"> {cl.package}</span>}
            {Object.entries(cl.params).slice(0, 6).map(([k, v]) => <span key={k} className="badge" style={{ marginLeft: 4 }}>{k}: {showParam(k, v)}</span>)}
          </div>
        )}
        <table className={s.parts}>
          <tbody>
            {card.parts.map((p) => (
              <tr key={`${p.supplier}-${p.supplierPartNumber}`}>
                <td><b>{p.supplier}</b></td>
                <td>{p.productUrl ? <a href={p.productUrl} target="_blank" rel="noreferrer">{p.supplierPartNumber}</a> : p.supplierPartNumber}</td>
                <td className="num">{p.unitPrice !== null ? fmtMoney(p.unitPrice, p.currency) : ''}</td>
                <td className="muted">{p.stock !== null ? `${p.stock} in stock` : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row">
          <button className="primary sm" onClick={() => onAdd(card)}>Add to inventory</button>
          {card.datasheetUrl && <a href={card.datasheetUrl} target="_blank" rel="noreferrer" className="btn sm">Datasheet</a>}
          <span className="faint small">score {card.bestScore.toFixed(0)}</span>
        </div>
      </div>
    </div>
  );
}

function Identify({ onLookup }: { onLookup: (text: string) => void }) {
  const settings = useSettings();
  const nav = useNavigate();
  const [provider, setProvider] = useState('');
  const [hint, setHint] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<IdentifyResponse | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!provider) setProvider(settings.data?.settings.find((x) => x.key === 'ai_default_provider')?.value ?? 'anthropic'); }, [settings.data, provider]);
  useEffect(() => { if (!file) { setPreview(null); return; } const u = URL.createObjectURL(file); setPreview(u); return () => URL.revokeObjectURL(u); }, [file]);

  const go = async () => {
    if (!file) return;
    setBusy(true); setErr(null); setRes(null);
    try { setRes(await api.identify(file, provider, hint || undefined)); } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const addManual = (c: IdentifyCandidate) => {
    const prefill: Prefill = { name: c.name, category_path_guess: c.category_path_guess, params: c.params_guess, manufacturer: c.mpn_guess ? c.manufacturer_guess ?? undefined : undefined, mpn: c.mpn_guess ?? undefined, notes: c.notes || undefined, image_token: res?.image_token, source: 'photo' };
    nav('/items/new', { state: { prefill } });
  };
  const keyConfigured = (p: string) => settings.data?.settings.find((x) => x.key === (p === 'google' ? 'google_ai_api_key' : 'anthropic_api_key'))?.configured;

  return (
    <div>
      <h2>Identify from a photo</h2>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="col" style={{ flex: 1, minWidth: 260 }}>
          <div className={`dropzone ${over ? 'over' : ''}`} onClick={() => fileRef.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) setFile(f); }} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') fileRef.current?.click(); }}>
            {preview ? <img className={s.preview} src={preview} alt="to identify" /> : <>Drop a photo here, or click to choose</>}
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </div>
          <div className="row">
            <button className="sm" onClick={() => camRef.current?.click()}>Take photo</button>
            <select value={provider} onChange={(e) => setProvider(e.target.value)} aria-label="AI provider" className="sm">
              <option value="anthropic">Anthropic{keyConfigured('anthropic') === false ? ' (no key)' : ''}</option>
              <option value="google">Google{keyConfigured('google') === false ? ' (no key)' : ''}</option>
            </select>
            <input value={hint} onChange={(e) => setHint(e.target.value)} placeholder="hint (optional), e.g. “SMD from a Digi-Key bag”" className="grow" />
            <button className="primary" onClick={go} disabled={!file || busy}>{busy ? <Spinner /> : 'Identify'}</button>
          </div>
          {err ? <ErrorBox error={err} prefix="Identify" /> : null}
        </div>
        {res && (
          <div className="col" style={{ flex: 2, minWidth: 280 }}>
            <div className="small muted">{res.provider} · {res.model} · {fmtUsd(res.usage.cost_usd)} ({res.usage.input_tokens}+{res.usage.output_tokens} tokens)</div>
            {res.candidates.length === 0 && <div className="empty">No idea what this is.</div>}
            {res.candidates.map((c, i) => (
              <div key={i} className="card col" style={{ gap: 4 }}>
                <div className="row"><b>{c.name}</b><span className="badge">{(c.confidence * 100).toFixed(0)}%</span><span className="spacer" /><span className="faint small">{c.category_path_guess}</span></div>
                {(c.manufacturer_guess || c.mpn_guess) && <div className="small">{c.manufacturer_guess} {c.mpn_guess && <span className="code">{c.mpn_guess}</span>}</div>}
                <div className="small">{Object.entries(c.params_guess).map(([k, v]) => <span key={k} className="badge" style={{ marginRight: 4 }}>{k}: {showParam(k, v)}</span>)}</div>
                {c.notes && <div className="small muted">{c.notes}</div>}
                <div className="row">
                  {(c.mpn_guess || c.search_terms[0]) && <button className="sm" onClick={() => onLookup(c.mpn_guess ?? c.search_terms[0])}>Lookup “{c.mpn_guess ?? c.search_terms[0]}”</button>}
                  <button className="sm primary" onClick={() => addManual(c)}>Add as manual item</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
