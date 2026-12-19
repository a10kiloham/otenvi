import { useEffect, useMemo, useState } from 'react';
import { api, notAvailable } from '../api';
import { useAllLabelSizes, useLabelSizes } from '../lib/queries';
import { PrintDialog, sizeName } from './PrintDialog';
import { Spinner } from './Basics';

export interface LabelPreviewProps {
  kind: 'item' | 'container';
  id: string;
  /** entity default size (item default from settings, container kind default) */
  defaultSizeId?: string | null;
  /** bump to force a reload after the entity changed */
  version?: number | string;
  compact?: boolean;
}

/**
 * Label preview panel: SVG (local renderer) with a PNG (Labelary) toggle, size switcher, raw ZPL in a
 * collapsible and a Print button. Every call degrades to "not available yet" when the label routes 404.
 */
export function LabelPreview({ kind, id, defaultSizeId, version, compact }: LabelPreviewProps) {
  const sizes = useLabelSizes();
  const allSizes = useAllLabelSizes();
  const [sizeId, setSizeId] = useState<string>(defaultSizeId ?? '');
  const [mode, setMode] = useState<'svg' | 'png'>('svg');
  const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading');
  const [zpl, setZpl] = useState<string | null>(null);
  const [zplErr, setZplErr] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [refreshed, setRefreshed] = useState(0); // manual Refresh: contents change without the container's updated_at moving
  useEffect(() => { if (defaultSizeId && !sizeId) setSizeId(defaultSizeId); }, [defaultSizeId, sizeId]);
  useEffect(() => { setState('loading'); setZpl(null); }, [kind, id, sizeId, mode, version, refreshed]);

  // offered sizes (containers: 4x6 / 4x6 landscape / 3x3 / Quarter 3x3); items get the offered item sizes, else every item size
  const relevantSizes = useMemo(() => {
    const offered = sizes.data ?? [];
    if (kind === 'container') { const extra = defaultSizeId && !offered.some((s) => s.id === defaultSizeId) ? (allSizes.data ?? []).filter((s) => s.id === defaultSizeId) : []; return [...offered, ...extra]; }
    const itemish = (s: { variant: string }) => s.variant === 'item' || s.variant === 'compartment' || s.variant === 'auto';
    const o = offered.filter(itemish);
    return o.length ? o : (allSizes.data ?? []).filter(itemish);
  }, [sizes.data, allSizes.data, kind, defaultSizeId]);

  const url = (mode === 'svg' ? api.labelSvgUrl(kind, id, sizeId || undefined) : api.labelPngUrl(kind, id, sizeId || undefined)) + `${sizeId ? '&' : '?'}v=${version ?? 0}-${refreshed}`;
  const size = (allSizes.data ?? sizes.data)?.find((s) => s.id === (sizeId || defaultSizeId));
  // the SVG/PNG are always the physical label (landscape content is rotated inside), so the box keeps the media aspect
  const aspect = size ? size.width_in / size.height_in : kind === 'container' ? 1 : 1;

  const loadZpl = async () => {
    try { setZpl(await api.labelZpl(kind, id, sizeId || undefined)); setZplErr(null); } catch (e) { setZplErr(notAvailable(e) ? 'ZPL not available yet' : (e as Error).message); }
  };

  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="row">
        <select value={sizeId} onChange={(e) => setSizeId(e.target.value)} aria-label="Label size">
          <option value="">Default size{defaultSizeId ? ` (${sizeName(allSizes.data ?? sizes.data, defaultSizeId)})` : ''}</option>
          {relevantSizes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <div className="tabs" style={{ margin: 0, boxShadow: 'none' }}>
          <button className={mode === 'svg' ? 'active' : ''} onClick={() => setMode('svg')} title="Local vector renderer">SVG</button>
          <button className={mode === 'png' ? 'active' : ''} onClick={() => setMode('png')} title="Labelary (actual printer rendering)">PNG</button>
        </div>
        <span className="spacer" />
        <button className="sm" onClick={() => setRefreshed((n) => n + 1)} title="Re-render the label with the current contents">Refresh</button>
        <button className="primary sm" onClick={() => setPrinting(true)}>Print</button>
      </div>
      <div className="label-frame" style={{ width: '100%', minHeight: compact ? 80 : 120, position: 'relative' }}>
        {state === 'loading' && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}><Spinner /></div>}
        {state === 'missing' ? (
          <div className="empty small" style={{ color: 'var(--fg-muted)' }}>Label preview not available yet — the label engine routes are still being built.</div>
        ) : state === 'error' ? (
          <div className="empty small" style={{ color: 'var(--danger)' }}>{mode === 'png' ? 'Labelary preview failed (offline or disabled in Settings → Labels). Try SVG.' : 'Preview failed to render.'}</div>
        ) : (
          <img
            key={url} src={url} alt={`${kind} label preview`}
            style={{ width: '100%', aspectRatio: String(aspect), objectFit: 'contain', visibility: state === 'ok' ? 'visible' : 'hidden', maxHeight: compact ? 160 : 360 }}
            onLoad={() => setState('ok')}
            onError={() => { fetch(url, { method: 'GET' }).then((r) => setState(r.status === 404 || r.status === 501 ? 'missing' : 'error')).catch(() => setState('error')); }}
          />
        )}
      </div>
      <details onToggle={(e) => { if ((e.target as HTMLDetailsElement).open && zpl === null) loadZpl(); }}>
        <summary className="small">Raw ZPL</summary>
        {zplErr ? <div className="small muted">{zplErr}</div> : zpl === null ? <Spinner /> : (
          <div className="col" style={{ gap: 4 }}>
            <pre className="code" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', maxHeight: 220, overflow: 'auto', padding: 8, margin: 0, fontSize: 11 }}>{zpl}</pre>
            <div className="row"><button className="sm" onClick={() => navigator.clipboard?.writeText(zpl)}>Copy</button><a className="btn sm" href={`/api/labels/${kind}/${id}.zpl${sizeId ? `?size=${sizeId}` : ''}`} download={`${kind}-${id}.zpl`}>Download .zpl</a></div>
          </div>
        )}
      </details>
      {printing && <PrintDialog targets={[{ kind, id }]} sizeId={sizeId || defaultSizeId} onClose={() => setPrinting(false)} />}
    </div>
  );
}
