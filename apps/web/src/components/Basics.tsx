import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { ContainerCrumb } from '@inventory/shared';
import { errorMessage, notAvailable } from '../api';
import { Icon } from './Icon';

export const Spinner = ({ label }: { label?: string }) => (
  <span className="row nowrap" style={{ display: 'inline-flex' }}><span className="spinner" aria-label="loading" />{label && <span className="muted">{label}</span>}</span>
);

export function ErrorBox({ error, prefix, children }: { error: unknown; prefix?: string; children?: ReactNode }) {
  if (notAvailable(error)) {
    return <div className="notice">{prefix ? `${prefix}: ` : ''}not available yet — this part of the server is still being built.{children}</div>;
  }
  return <div className="error-box">{prefix ? `${prefix}: ` : ''}{errorMessage(error)}{children}</div>;
}

export function NotAvailable({ what }: { what: string }) {
  return <div className="notice">{what} is not available yet — the server route is still being built.</div>;
}

/**
 * Where something is, as a path of links. `tail`: only the last levels, which is what tells two places
 * apart in a list (the rooms above are in the tooltip); `code`: which levels carry their code
 * (`short={false}` is the old way of saying none).
 */
export function Crumbs({ crumbs, linkLast = true, short = true, tail, code }: { crumbs: ContainerCrumb[] | null | undefined; linkLast?: boolean; short?: boolean; tail?: number; code?: 'all' | 'last' | 'none' }) {
  if (!crumbs || crumbs.length === 0) return <span className="faint">unplaced</span>;
  const codes = code ?? (short ? 'all' : 'none');
  const cut = tail && crumbs.length > tail ? crumbs.length - tail : 0;
  const shown = cut ? crumbs.slice(cut) : crumbs;
  return (
    <span className="crumbs" title={cut ? crumbs.map((c) => c.name).join(' › ') : undefined}>
      {cut > 0 && <span className="sep" aria-hidden>… ›</span>}
      {shown.map((c, i) => {
        const last = i === shown.length - 1;
        const label = <>{c.name}{(codes === 'all' || (codes === 'last' && last)) && <> <span className="sc">{c.short_code}</span></>}</>;
        return (
          <span key={c.id}>
            {i > 0 && <span className="sep">›</span>}
            {last && !linkLast ? <span>{label}</span> : <Link to={`/containers/${c.id}`} title={c.kind}>{label}</Link>}
          </span>
        );
      })}
    </span>
  );
}

export function Thumb({ src, alt, size = 40 }: { src: string | null | undefined; alt?: string; size?: number }) {
  if (!src) return <div className="thumb ph" style={{ width: size, height: size }} aria-hidden>—</div>;
  return <img className="thumb" src={src} alt={alt ?? ''} width={size} height={size} loading="lazy" style={{ width: size, height: size }} />;
}

export function Kbd({ children }: { children: ReactNode }) { return <kbd>{children}</kbd>; }

export function Empty({ children }: { children: ReactNode }) { return <div className="empty">{children}</div>; }

export function Field({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: ReactNode }) {
  return (
    <>
      <div className="lbl">{label}</div>
      <div className="col" style={{ gap: 2 }}>{children}{hint && <div className="small faint">{hint}</div>}</div>
    </>
  );
}

export function Confirm({ open, title, body, confirmLabel = 'OK', danger, onConfirm, onCancel, children }: {
  open: boolean; title: string; body?: ReactNode; confirmLabel?: string; danger?: boolean; onConfirm: () => void; onCancel: () => void; children?: ReactNode;
}) {
  if (!open) return null;
  return (
    <Modal title={title} onClose={onCancel}>
      {body && <p>{body}</p>}
      {children}
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button onClick={onCancel}>Cancel</button>
        <button className={danger ? 'danger' : 'primary'} onClick={onConfirm} autoFocus>{confirmLabel}</button>
      </div>
    </Modal>
  );
}

export function Modal({ title, onClose, children, width = 520 }: { title?: ReactNode; onClose: () => void; children: ReactNode; width?: number }) {
  return (
    <div
      role="dialog" aria-modal="true"
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '8vh 12px', zIndex: 50, overflowY: 'auto' }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
    >
      <div className="card" style={{ width: '100%', maxWidth: width, boxShadow: 'var(--shadow)' }}>
        {title && (
          <div className="row" style={{ marginBottom: 10 }}>
            <h2 style={{ margin: 0 }} className="grow">{title}</h2>
            <button className="ghost icon" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
