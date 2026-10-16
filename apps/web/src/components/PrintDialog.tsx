import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { LabelSize, Printer } from '@inventory/shared';
import { api, isMediaMismatch, notAvailable } from '../api';
import { useLabelSizes, usePrinters } from '../lib/queries';
import { useToast } from '../lib/toast';
import type { MediaMismatch, PrintTarget } from '../types';
import { Modal } from './Basics';

export function sizeName(sizes: LabelSize[] | undefined, id: string | null | undefined): string {
  if (!id) return '—';
  return sizes?.find((s) => s.id === id)?.name ?? id;
}

/** Pick the best printer for a label size: loaded media matches → default → first. */
export function pickPrinter(printers: Printer[] | undefined, sizeId: string | null | undefined): Printer | undefined {
  if (!printers?.length) return undefined;
  return printers.find((p) => sizeId && p.loaded_label_size_id === sizeId) ?? printers.find((p) => p.is_default) ?? printers[0];
}

export interface PrintDialogProps {
  targets: PrintTarget[];
  /** preferred label size (item default / container kind default) */
  sizeId?: string | null;
  onClose: () => void;
  onPrinted?: () => void;
  title?: string;
}

/**
 * Printer + size + copies chooser. Sends `POST /api/print`; a 409 `media_mismatch` shows the loaded vs requested
 * media and lets the user override with `confirm_mismatch: true`.
 */
export function PrintDialog({ targets, sizeId: initialSize, onClose, onPrinted, title }: PrintDialogProps) {
  const printers = usePrinters();
  const sizes = useLabelSizes();
  const toast = useToast();
  const qc = useQueryClient();
  const [sizeId, setSizeId] = useState<string>(initialSize ?? '');
  const [printerId, setPrinterId] = useState<string>('');
  const [copies, setCopies] = useState(1);
  const [busy, setBusy] = useState(false);
  const [mismatch, setMismatch] = useState<MediaMismatch | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (!printerId) { const p = pickPrinter(printers.data, sizeId || initialSize); if (p) setPrinterId(p.id); } }, [printers.data, sizeId, initialSize, printerId]);
  // when the size changes, re-pick a matching printer if the current one does not have that media loaded
  useEffect(() => {
    if (!sizeId || !printers.data) return;
    const cur = printers.data.find((p) => p.id === printerId);
    if (cur && cur.loaded_label_size_id !== sizeId) { const m = printers.data.find((p) => p.loaded_label_size_id === sizeId); if (m) setPrinterId(m.id); }
  }, [sizeId, printers.data, printerId]);

  const printer = printers.data?.find((p) => p.id === printerId);
  const effectiveSize = sizeId || printer?.loaded_label_size_id || null;
  const willMismatch = useMemo(() => !!(printer && effectiveSize && printer.loaded_label_size_id && printer.loaded_label_size_id !== effectiveSize), [printer, effectiveSize]);

  const send = async (confirm = false) => {
    setBusy(true); setError(null);
    try {
      const res = await api.print({ targets, printer_id: printerId || undefined, size_id: sizeId || undefined, copies, confirm_mismatch: confirm || undefined });
      if (res.error) toast.warn(`Printed with warning: ${res.error}`);
      else toast.ok(`Sent ${res.sent ?? targets.length} label${targets.length === 1 ? '' : 's'} to ${res.printer?.name ?? 'printer'}`);
      qc.invalidateQueries({ queryKey: ['print'] }); qc.invalidateQueries({ queryKey: ['item'] }); qc.invalidateQueries({ queryKey: ['container'] }); qc.invalidateQueries({ queryKey: ['stats'] });
      onPrinted?.(); onClose();
    } catch (e) {
      if (isMediaMismatch(e)) setMismatch(e.body);
      else if (notAvailable(e)) setError('Printing is not available yet — the label engine is still being built on the server.');
      else setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };

  const n = targets.length;
  return (
    <Modal title={title ?? `Print ${n} label${n === 1 ? '' : 's'}`} onClose={onClose} width={460}>
      {mismatch ? (
        <div className="col">
          <div className="notice">
            <b>Media mismatch.</b> Printer <b>{mismatch.printer?.name}</b> has <b>{labelOf(mismatch.loaded, sizes.data)}</b> loaded but these labels want <b>{labelOf(mismatch.requested, sizes.data)}</b>.
          </div>
          <p className="muted small">Print anyway if you have swapped the roll, or pick another printer / size.</p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button onClick={() => setMismatch(null)}>Back</button>
            <button className="primary" onClick={() => send(true)} disabled={busy}>Print anyway</button>
          </div>
        </div>
      ) : (
        <form className="col" onSubmit={(e) => { e.preventDefault(); send(false); }}>
          <div className="form-grid">
            <label className="lbl" htmlFor="pd-printer">Printer</label>
            <select id="pd-printer" value={printerId} onChange={(e) => setPrinterId(e.target.value)} autoFocus>
              {!printers.data?.length && <option value="">No printers configured</option>}
              {printers.data?.map((p) => <option key={p.id} value={p.id}>{p.name}{p.loaded_label_size_id ? ` · ${sizeName(sizes.data, p.loaded_label_size_id)} loaded` : ''}{p.is_default ? ' · default' : ''}</option>)}
            </select>
            <label className="lbl" htmlFor="pd-size">Label size</label>
            <select id="pd-size" value={sizeId} onChange={(e) => setSizeId(e.target.value)}>
              <option value="">Auto (printer's loaded media / entity default)</option>
              {sizes.data?.map((sz) => <option key={sz.id} value={sz.id}>{sz.name} ({sz.variant})</option>)}
            </select>
            <label className="lbl" htmlFor="pd-copies">Copies</label>
            <input id="pd-copies" type="number" min={1} max={99} value={copies} onChange={(e) => setCopies(Math.max(1, parseInt(e.target.value || '1', 10)))} style={{ width: 80 }} />
          </div>
          {willMismatch && <div className="notice small">Heads-up: {printer?.name} has {sizeName(sizes.data, printer?.loaded_label_size_id)} loaded; you chose {sizeName(sizes.data, effectiveSize)}. You will be asked to confirm.</div>}
          {error && <div className="error-box">{error}</div>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" onClick={onClose}>Cancel</button>
            <button type="submit" className="primary" disabled={busy || !printers.data?.length}>{busy ? 'Sending…' : `Print${n > 1 ? ` ${n}` : ''}`}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function labelOf(v: LabelSize | string | null | undefined, sizes?: LabelSize[]): string {
  if (!v) return 'unknown';
  if (typeof v === 'string') return sizeName(sizes, v);
  return v.name ?? v.id;
}
