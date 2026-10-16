import type { ContainerCrumb } from '@inventory/shared';

export function fmtDate(iso: string | null | undefined, withTime = true): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return withTime ? d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : d.toLocaleDateString(undefined, { dateStyle: 'medium' });
}

export function fmtAgo(iso: string | null | undefined): string {
  if (!iso) return '';
  const ms = Date.now() - new Date(iso).getTime();
  const s = Math.round(ms / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} d ago`;
}

export function fmtMoney(v: number | null | undefined, currency: string | null | undefined = 'GBP'): string {
  if (v === null || v === undefined) return '';
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'GBP', maximumFractionDigits: v < 0.1 ? 4 : 2 }).format(v); } catch { return `${v} ${currency ?? ''}`; }
}

export function fmtUsd(v: number | null | undefined): string {
  return v === null || v === undefined ? '$0.00' : `$${v.toFixed(v < 1 ? 3 : 2)}`;
}

export function fmtQty(q: number, unit = 'pcs'): string {
  return `${Number.isInteger(q) ? q : q.toFixed(2)} ${unit}`;
}

export const crumbsText = (crumbs: ContainerCrumb[] | null | undefined, max = 3): string =>
  (crumbs ?? []).slice(-max).map((c) => c.name).join(' / ');

export const pluralise = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: Array<Record<string, unknown>>, columns: string[]): string {
  return [columns.join(','), ...rows.map((r) => columns.map((c) => csvEscape(r[c])).join(','))].join('\n');
}

export function downloadText(filename: string, text: string, type = 'text/plain') {
  const blob = new Blob([text], { type });
  downloadBlob(filename, blob);
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadUrl(url: string, filename?: string) {
  const a = document.createElement('a');
  a.href = url; if (filename) a.download = filename; a.rel = 'noopener'; a.click();
}

export function groupBy<T, K extends string>(xs: T[], key: (x: T) => K): Record<K, T[]> {
  const out = {} as Record<K, T[]>;
  for (const x of xs) (out[key(x)] ??= []).push(x);
  return out;
}

export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
