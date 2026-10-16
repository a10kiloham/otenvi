import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useTheme } from '../lib/theme';
import { useHotkey } from '../lib/hotkeys';
import { useToast, useToastState } from '../lib/toast';
import { fmtAgo } from '../lib/format';
import type { EventRow } from '../types';
import s from './Layout.module.css';

const NAV: Array<{ to: string; label: string; hint?: string; end?: boolean }> = [
  { to: '/', label: 'Search', hint: '/', end: true },
  { to: '/items/new', label: 'Add item', hint: 'A' },
  { to: '/containers', label: 'Containers', hint: 'C' },
  { to: '/lookup', label: 'Lookup', hint: 'L' },
  { to: '/labels', label: 'Labels' },
  { to: '/taxonomy', label: 'Taxonomy' },
  { to: '/import', label: 'Import' },
  { to: '/settings', label: 'Settings' },
];

export function Layout({ children }: { children: ReactNode }) {
  const [theme, , cycleTheme] = useTheme();
  const [drawer, setDrawer] = useState(false);
  const nav = useNavigate();
  const loc = useLocation();

  useHotkey('a', () => nav('/items/new'));
  useHotkey('c', () => nav('/containers'));
  useHotkey('l', () => nav('/lookup'));
  useHotkey('/', (e) => {
    e.preventDefault();
    if (loc.pathname !== '/') nav('/');
    requestAnimationFrame(() => document.getElementById('global-search')?.focus());
  });
  useHotkey('?', () => setDrawer((d) => !d), {});

  const isDark = theme === 'dark' || (theme === 'system' && typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <div className={s.shell}>
      <header className={s.nav}>
        <NavLink to="/" className={s.brand} aria-label="Workshop Inventory home">
          <svg width="20" height="20" viewBox="0 0 32 32" aria-hidden><rect width="32" height="32" rx="6" fill="var(--accent)" /><path d="M8 11h16v12H8z" fill="none" stroke="#fff" strokeWidth="2.5" /><path d="M8 11l4-4h8l4 4M16 11v12" stroke="#fff" strokeWidth="2.5" fill="none" /></svg>
          <span>Inventory</span>
        </NavLink>
        <nav className={s.links} aria-label="Main">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `${s.link} ${isActive ? s.active : ''}`}>
              {n.label}{n.hint && <kbd className={s.hint}>{n.hint}</kbd>}
            </NavLink>
          ))}
        </nav>
        <button className="ghost sm" onClick={() => setDrawer((d) => !d)} title="Activity (?)" aria-pressed={drawer} aria-label="Activity">⟲<span className={s.activityLabel}> Activity</span></button>
        <button className="ghost icon" onClick={cycleTheme} title={`Theme: ${theme}`} aria-label="Toggle dark mode">{isDark ? '☾' : '☀'}</button>
      </header>
      <main className={s.main}>{children}</main>
      <Toasts />
      {drawer && <ActivityDrawer onClose={() => setDrawer(false)} />}
    </div>
  );
}

function Toasts() {
  const { toasts, dismiss } = useToastState();
  if (toasts.length === 0) return null;
  return (
    <div className={s.toasts} role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={s.toast} data-kind={t.kind}>
          <span className="grow">{t.message}</span>
          {t.action && <button className="sm" onClick={async () => { await t.action!.onClick(); dismiss(t.id); }}>{t.action.label}</button>}
          <button className="ghost icon sm" onClick={() => dismiss(t.id)} aria-label="Dismiss">✕</button>
        </div>
      ))}
    </div>
  );
}

const UNDOABLE = new Set(['item.moved', 'container.moved', 'item.qty']);

export function describeEvent(e: EventRow): string {
  const d = e.data ?? {};
  const name = typeof d.name === 'string' ? d.name : '';
  switch (e.kind) {
    case 'item.created': return `Added ${name || 'item'}${d.quantity !== undefined ? ` ×${d.quantity}` : ''}`;
    case 'item.updated': return `Edited ${name || 'item'}`;
    case 'item.deleted': return `Deleted ${name || 'item'}`;
    case 'item.moved': return `Moved ${name || 'item'}`;
    case 'item.qty': return `Quantity ${d.from ?? '?'} → ${d.to ?? '?'}${name ? ` (${name})` : ''}`;
    case 'container.created': return `Created container ${name}`;
    case 'container.moved': return `Moved container ${name}`;
    case 'container.deleted': return `Deleted container ${name}`;
    case 'label.printed': return `Printed label${name ? ` for ${name}` : ''}`;
    default: return `${e.kind}${name ? ` — ${name}` : ''}`;
  }
}

function ActivityDrawer({ onClose }: { onClose: () => void }) {
  const q = useQuery({ queryKey: ['events', 50], queryFn: () => api.events(50), refetchInterval: 15_000 });
  const qc = useQueryClient();
  const toast = useToast();
  const undo = useCallback(async (e: EventRow) => {
    try { await api.undo(e.id); toast.ok('Undone'); qc.invalidateQueries(); } catch (err) { toast.error(err, 'Undo failed'); }
  }, [qc, toast]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <aside className={s.drawer} aria-label="Recent activity">
      <div className={s.drawerHead}>
        <h2 style={{ margin: 0 }} className="grow">Activity</h2>
        <button className="ghost sm" onClick={() => q.refetch()}>Refresh</button>
        <button className="ghost icon" onClick={onClose} aria-label="Close">✕</button>
      </div>
      <div className={s.drawerBody}>
        {q.isLoading && <span className="spinner" />}
        {q.error && <div className="error-box">{(q.error as Error).message}</div>}
        {q.data?.length === 0 && <div className="empty">Nothing yet.</div>}
        {q.data?.map((e) => (
          <div key={e.id} className={s.event}>
            <div className="row nowrap">
              <span className="grow">
                {e.target_kind === 'item' && e.target_id ? <NavLink to={`/items/${e.target_id}`} onClick={onClose}>{describeEvent(e)}</NavLink>
                  : e.target_kind === 'container' && e.target_id ? <NavLink to={`/containers/${e.target_id}`} onClick={onClose}>{describeEvent(e)}</NavLink>
                  : describeEvent(e)}
              </span>
              {UNDOABLE.has(e.kind) && !e.undone && <button className="sm" onClick={() => undo(e)}>Undo</button>}
              {e.undone ? <span className="badge">undone</span> : null}
            </div>
            <div className="small faint">{fmtAgo(e.at)}</div>
          </div>
        ))}
      </div>
    </aside>
  );
}
