import { displayParam, formatSI, type ContainerCrumb, type Item, type ParamDef, type SearchResult } from '@inventory/shared';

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

/** The address of an item's picture, or null when it has none. */
export function itemImage(item: SearchResult | Item): string | null {
  if ('match' in item) return item.image_url ?? null;
  return item.image_url ?? (item.image_path ? `/api/items/${item.id}/image` : null);
}

/**
 * Whether any item in a list has a picture. The tile in front of an item's name is only worth its
 * width when it shows one: a list where none has a picture leaves the tile out of every row, and a
 * list where some have one keeps it for all, so the names stay in line.
 */
export function anyItemPhoto(items: ReadonlyArray<SearchResult | Item> | null | undefined): boolean {
  return (items ?? []).some((it) => !!itemImage(it));
}

/** "1 item", "12 items": how a count is read out. */
export function itemsCount(n: number): string {
  return `${n} item${n === 1 ? '' : 's'}`;
}

/** A search never lists more containers than this (MAX_CONTAINERS on the server and in the offline copy). */
const MOST_CONTAINERS_FOUND = 30;

/** What a search found, in a few words: "12 items, 2 containers", "1 item", "No matches". */
export function matchesLine(items: number, containers: number): string {
  const parts: string[] = [];
  if (items) parts.push(itemsCount(items));
  if (containers) parts.push(`${containers}${containers >= MOST_CONTAINERS_FOUND ? '+' : ''} container${containers === 1 ? '' : 's'}`);
  return parts.join(', ') || 'No matches';
}

/** The muted line under the container an item is in: what that container is in, outermost first ("Home › Office › Workbench"). */
export function aboveLine(crumbs: ContainerCrumb[] | null | undefined): string {
  return (crumbs ?? []).slice(0, -1).map((c) => c.name).join(' › ');
}

/**
 * The one muted line under an item's name in a list: where it is (when asked), its key value and how
 * many. `within`: the list is a search inside that container, so the place is given from there on
 * (nothing for an item directly in it).
 */
export function itemLine(item: SearchResult | Item, showLocation: boolean, within?: string): string {
  let crumbs = 'match' in item ? item.container?.path : item.container_crumbs;
  const at = within && crumbs ? crumbs.findIndex((c) => c.id === within) : -1;
  if (at >= 0) { crumbs = crumbs!.slice(at + 1); if (!crumbs.length) showLocation = false; }
  const name = item.name.toLowerCase();
  const value = item.primary_value && !name.includes(item.primary_value.toLowerCase()) ? item.primary_value : null;
  const qty = item.quantity !== 1 ? `×${fmtQty(item.quantity, item.quantity_unit)}` : null;
  return [showLocation ? crumbsText(crumbs) : null, value, qty].filter(Boolean).join(' · ');
}

/** The one muted line under a container that a search found: where it is ("Garage › Shelf A"); nothing for one at the top. */
export function foundContainerLine(c: { path?: string | null }, withinPath?: string | null): string {
  let path = c.path ?? '';
  // found by a search inside a container: where it is from there on
  if (withinPath && path.startsWith(`${withinPath} / `)) path = path.slice(withinPath.length + 3);
  return path.split(' / ').slice(0, -1).join(' › ');
}

/** The one muted line under a container's name in a list: a few of the things inside. */
export function contentsLine(c: { name?: string | null; contents?: string[] | null; content_hint?: string | null }): string {
  const list = (c.contents ?? []).filter(Boolean);
  if (list.length) return list.join(', ');
  // a note that only repeats the name ("Plant Room" under "Plant Room") adds nothing
  const note = c.content_hint?.trim() ?? '';
  const says = note && note.toLowerCase() !== (c.name ?? '').trim().toLowerCase() ? note : '';
  // no list at all means data from before the server sent one: say nothing rather than a wrong "Empty"
  return says || (c.contents ? 'Empty' : '');
}
