import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useToast } from '../lib/toast';

/** ± buttons plus a direct "set" input; posts to /api/items/:id/quantity and offers undo via the activity drawer. */
export function QtyControl({ id, quantity, unit, onChanged, size = 'sm', autoFocus }: { id: string; quantity: number; unit?: string; onChanged?: (q: number) => void; size?: 'sm' | 'lg'; autoFocus?: boolean }) {
  const [val, setVal] = useState(String(quantity));
  const qc = useQueryClient();
  const toast = useToast();
  useEffect(() => setVal(String(quantity)), [quantity]);
  const m = useMutation({
    mutationFn: (body: { delta?: number; set?: number }) => api.quantity(id, body),
    onSuccess: (item) => { setVal(String(item.quantity)); onChanged?.(item.quantity); qc.invalidateQueries({ queryKey: ['item', id] }); qc.invalidateQueries({ queryKey: ['events'] }); },
    onError: (e) => { toast.error(e, 'Quantity'); setVal(String(quantity)); },
  });
  const commit = () => { const n = Number(val); if (!Number.isFinite(n) || n === quantity) { setVal(String(quantity)); return; } m.mutate({ set: n }); };
  const big = size === 'lg';
  return (
    <span className="row nowrap" style={{ gap: 2, display: 'inline-flex' }} onClick={(e) => e.stopPropagation()}>
      <button className={big ? '' : 'sm'} style={big ? { width: 36 } : { width: 24, minHeight: 24, padding: 0 }} onClick={() => m.mutate({ delta: -1 })} aria-label="Decrease quantity" disabled={m.isPending}>−</button>
      <input value={val} onChange={(e) => setVal(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); (e.target as HTMLInputElement).blur(); } if (e.key === 'Escape') setVal(String(quantity)); }}
        inputMode="decimal" aria-label="Quantity" autoFocus={autoFocus} onFocus={autoFocus ? (e) => e.target.select() : undefined} style={{ width: big ? 90 : 64, textAlign: 'right', padding: big ? undefined : '2px 4px', minHeight: big ? undefined : 24 }} />
      <button className={big ? '' : 'sm'} style={big ? { width: 36 } : { width: 24, minHeight: 24, padding: 0 }} onClick={() => m.mutate({ delta: 1 })} aria-label="Increase quantity" disabled={m.isPending}>+</button>
      {unit && <span className="muted small" style={{ marginLeft: 4 }}>{unit}</span>}
    </span>
  );
}

/**
 * A quantity in a table: a plain right-aligned number, so a column of them reads as a column of
 * numbers. Clicking it turns that one into the − / box / + control; it goes back to a number when the
 * focus leaves it.
 */
export function QtyCell({ id, quantity, unit, onChanged }: { id: string; quantity: number; unit?: string; onChanged?: (q: number) => void }) {
  const [editing, setEditing] = useState(false);
  const [q, setQ] = useState(quantity);
  const wrap = useRef<HTMLSpanElement>(null);
  useEffect(() => setQ(quantity), [quantity]);
  const shown = Number.isInteger(q) ? String(q) : q.toFixed(2);
  if (!editing) {
    return <button type="button" className="qty-num" onClick={(e) => { e.stopPropagation(); setEditing(true); }} title="Change the quantity" aria-label={`Quantity ${shown}${unit ? ` ${unit}` : ''}, change`}>{shown}{unit && <span className="muted small"> {unit}</span>}</button>;
  }
  return (
    <span ref={wrap} onBlur={(e) => { if (!wrap.current?.contains(e.relatedTarget as Node | null)) setEditing(false); }} onKeyDown={(e) => { if (e.key === 'Escape') setEditing(false); }}>
      <QtyControl id={id} quantity={q} unit={unit} autoFocus onChanged={(n) => { setQ(n); onChanged?.(n); }} />
    </span>
  );
}
