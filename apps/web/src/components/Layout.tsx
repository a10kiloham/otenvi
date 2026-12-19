import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { useTheme } from '../lib/theme';
import { useHotkey } from '../lib/hotkeys';
import { useToast, useToastState } from '../lib/toast';
import { fmtAgo } from '../lib/format';
import type { EventRow } from '../types';
import { Icon } from './Icon';
import s from './Layout.module.css';

/**
 * The pages. On a phone-width screen the row has room for three: the `main` ones stay in the bar and
 * the rest open from "More" (which carries the name of the page when the page is one of them), so
 * nothing is ever off the edge of the screen.
 */
const NAV: Array<{ to: string; label: string; short?: string; hint?: string; end?: boolean; main?: boolean }> = [
  { to: '/', label: 'Search', hint: '/', end: true, main: true },
  { to: '/items/new', label: 'Add item', short: 'Add', hint: 'A', main: true },
  { to: '/containers', label: 'Containers', hint: 'C', main: true },
  { to: '/lookup', label: 'Lookup', hint: 'L' },
  { to: '/labels', label: 'Labels' },
  { to: '/taxonomy', label: 'Taxonomy' },
  { to: '/import', label: 'Import' },
  { to: '/settings', label: 'Settings' },
];
const isAt = (path: string, n: { to: string; end?: boolean }) => (n.end ? path === n.to : path === n.to || path.startsWith(`${n.to}/`));

export function Layout({ children }: { children: ReactNode }) {
  const [theme, , cycleTheme] = useTheme();
  const [drawer, setDrawer] = useState(false);
  const [more, setMore] = useState(false);
  const nav = useNavigate();
  const loc = useLocation();
  useEffect(() => { setMore(false); }, [loc.pathname]);
  useEffect(() => {
    if (!more) return;
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as Element | null)?.closest?.('[data-more]')) setMore(false); };
    window.addEventListener('pointerdown', close); window.addEventListener('keydown', close);
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', close); };
  }, [more]);
  const rest = NAV.filter((n) => !n.main);
  const hereInRest = rest.find((n) => isAt(loc.pathname, n));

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
        <NavLink to="/" className={s.brand} aria-label="Otenvi home">
          <svg width="20" height="20" viewBox="0 0 32 32" aria-hidden><rect width="32" height="32" rx="6" fill="var(--accent)" /><path d="M8 11h16v12H8z" fill="none" stroke="#fff" strokeWidth="2.5" /><path d="M8 11l4-4h8l4 4M16 11v12" stroke="#fff" strokeWidth="2.5" fill="none" /></svg>
          <span>Otenvi</span>
        </NavLink>
        <nav className={s.links} aria-label="Main">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `${s.link} ${n.main ? '' : s.rest} ${isActive ? s.active : ''}`}>
              {n.short ? <><span className={s.long}>{n.label}</span><span className={s.short}>{n.short}</span></> : n.label}{n.hint && <kbd className={s.hint}>{n.hint}</kbd>}
            </NavLink>
          ))}
        </nav>
        <div className={s.more} data-more>
          <button className={`ghost sm ${hereInRest ? s.active : ''}`} onClick={() => setMore((m) => !m)} aria-expanded={more} aria-haspopup="menu">{hereInRest?.label ?? 'More'} <Icon name="chevron-down" size={12} /></button>
          {more && (
            <div className={s.menu} role="menu">
              {rest.map((n) => <NavLink key={n.to} to={n.to} role="menuitem" className={({ isActive }) => `${s.menuItem} ${isActive ? s.active : ''}`}>{n.label}</NavLink>)}
            </div>
          )}
        </div>
        <button className="ghost sm" onClick={() => setDrawer((d) => !d)} title="Activity (?)" aria-pressed={drawer} aria-label="Activity"><Icon name="time-outline" /><span className={s.activityLabel}> Activity</span></button>
        <button className="ghost icon" onClick={cycleTheme} title={`Theme: ${theme}`} aria-label="Toggle dark mode"><Icon name={isDark ? 'moon-outline' : 'sunny-outline'} /></button>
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
          <button className="ghost icon sm" onClick={() => dismiss(t.id)} aria-label="Dismiss"><Icon name="close" /></button>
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
        <button className="ghost icon" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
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
