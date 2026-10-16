import { displayParam, formatSI, type ContainerCrumb, type ParamDef } from '@inventory/shared';

export function fmtParam(key: string, value: unknown, def?: ParamDef): string {
  try {
    return displayParam(key, value, def);
  } catch {
    return String(value);
  }
}

export function fmtPrice(price: number | null | undefined, currency: string | null | undefined, qty?: number | null): string {
  if (price === null || price === undefined) return '';
  const cur = currency ?? 'GBP';
  let s: string;
  try {
    s = new Intl.NumberFormat(undefined, { style: 'currency', currency: cur, maximumFractionDigits: price < 1 ? 4 : 2 }).format(price);
  } catch {
    s = `${cur} ${price}`;
  }
  return qty && qty > 1 ? `${s} @${qty}` : s;
}

export function crumbsText(crumbs: ContainerCrumb[] | null | undefined): string {
  if (!crumbs || crumbs.length === 0) return 'No location';
  return crumbs.map((c) => c.name).join(' › ');
}

export function fmtQty(qty: number, unit?: string | null): string {
  const u = unit && unit !== 'pcs' ? ` ${unit}` : '';
  return `${Number.isInteger(qty) ? qty : qty.toFixed(2)}${u}`;
}

export function fmtSI(value: number, unit: string): string {
  try {
    return formatSI(value, unit);
  } catch {
    return `${value}${unit}`;
  }
}

/** Heuristic used to pick the numeric keypad: digits, dashes, dots and a few letters. */
export function looksNumeric(s: string): boolean {
  const t = s.trim();
  if (!t) return false;
  return /^[0-9][0-9\-. ]*$/.test(t);
}

export function relTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso).getTime();
  const diff = Date.now() - d;
  const m = Math.round(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return new Date(iso).toLocaleDateString();
}
