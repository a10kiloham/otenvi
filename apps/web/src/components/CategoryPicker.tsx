import { useEffect, useMemo, useRef, useState } from 'react';
import type { Category } from '@inventory/shared';
import { useTaxonomy } from '../lib/queries';

/**
 * Combobox over the flat category list: type to filter by name/code/synonym/path, arrows + Enter to pick.
 * Shows the full path so same-named leaves are distinguishable.
 */
export function CategoryPicker({ value, onChange, placeholder = 'Category…', allowNone = true, autoFocus, excludeId, leavesOnly }: {
  value: string | null | undefined; onChange: (id: string | null, cat: Category | null) => void; placeholder?: string; allowNone?: boolean; autoFocus?: boolean; excludeId?: string; leavesOnly?: boolean;
}) {
  const tax = useTaxonomy();
  const flat = tax.data?.flat ?? [];
  const current = flat.find((c) => c.id === value) ?? null;
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [hl, setHl] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => { if (!open) setText(current ? current.path : ''); }, [current, open]);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const parentIds = useMemo(() => new Set(flat.map((c) => c.parent_id).filter(Boolean)), [flat]);
  const options = useMemo(() => {
    const f = text.trim().toLowerCase();
    let list = flat.filter((c) => c.id !== excludeId && !(excludeId && c.path.startsWith((flat.find((x) => x.id === excludeId)?.path ?? '\u0000') + ' / ')));
    if (leavesOnly) list = list.filter((c) => !parentIds.has(c.id));
    if (!f || (current && f === current.path.toLowerCase())) return list.slice(0, 200);
    const score = (c: Category) => {
      const name = c.name.toLowerCase(), code = c.code.toLowerCase(), path = c.path.toLowerCase();
      if (code === f) return 0;
      if (name === f) return 1;
      if (name.startsWith(f)) return 2;
      if (c.synonyms.some((s) => s.toLowerCase().startsWith(f))) return 3;
      if (path.includes(f)) return 4;
      if (code.startsWith(f)) return 5;
      return 99;
    };
    return list.map((c) => [score(c), c] as const).filter(([sc]) => sc < 99).sort((a, b) => a[0] - b[0] || a[1].path.localeCompare(b[1].path)).map(([, c]) => c).slice(0, 60);
  }, [flat, text, current, excludeId, leavesOnly, parentIds]);

  const pick = (c: Category | null) => { onChange(c?.id ?? null, c); setOpen(false); setText(c ? c.path : ''); };

  return (
    <div ref={ref} style={{ position: 'relative', minWidth: 220 }}>
      <input
        role="combobox" aria-expanded={open} aria-autocomplete="list" autoFocus={autoFocus}
        value={text} placeholder={placeholder} style={{ width: '100%' }}
        onFocus={() => { setOpen(true); setText(''); }}
        onChange={(e) => { setText(e.target.value); setOpen(true); setHl(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setHl((h) => Math.min(options.length - 1, h + 1)); setOpen(true); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setHl((h) => Math.max(0, h - 1)); }
          else if (e.key === 'Enter' && open) { e.preventDefault(); if (options[hl]) pick(options[hl]); }
          else if (e.key === 'Escape') { setOpen(false); setText(current ? current.path : ''); }
        }}
      />
      {open && (
        <ul role="listbox" className="card pad0" style={{ position: 'absolute', zIndex: 40, top: '100%', left: 0, right: 0, maxHeight: 300, overflowY: 'auto', margin: '4px 0 0', padding: 4, listStyle: 'none', boxShadow: 'var(--shadow)' }}>
          {allowNone && <li role="option" aria-selected={!value} style={optStyle(false)} onMouseDown={() => pick(null)} className="muted">— no category —</li>}
          {options.length === 0 && <li className="muted" style={{ padding: 6 }}>No match</li>}
          {options.map((c, i) => (
            <li key={c.id} role="option" aria-selected={c.id === value} style={optStyle(i === hl)} onMouseEnter={() => setHl(i)} onMouseDown={() => pick(c)}>
              <span className="code">{c.code}</span> {renderPath(c.path)}{c.item_count ? <span className="faint small"> · {c.item_count}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const optStyle = (hl: boolean): React.CSSProperties => ({ padding: '4px 8px', borderRadius: 4, cursor: 'pointer', background: hl ? 'var(--accent-soft)' : undefined, fontSize: 13 });
function renderPath(path: string) {
  const parts = path.split(' / ');
  return <>{parts.length > 1 && <span className="faint">{parts.slice(0, -1).join(' / ')} / </span>}<span>{parts[parts.length - 1]}</span></>;
}
