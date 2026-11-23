/**
 * The photos kept with a container (pure helpers): the ones its items were read from, the ones added
 * only to be kept, and the container's own photo. Together they are the container's history in photos.
 *
 * "Items from photo" turns a photo of an open box into a list of items. The photo is kept with the
 * container, so the list can be checked against it later and corrected by hand: a name the model got
 * wrong, a label it did not read, a thing it missed. A kept photo can also be read again.
 */
import type { ContentsPhoto } from '@inventory/shared';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** When the photo was taken, as "16 Nov 2026, 19:48" in the phone's own time. */
export function photoWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** The muted line under an item in the photo's list: how many, and where it is when it is no longer here. */
export function photoItemLine(item: ContentsPhoto['items'][number], containerId: string): string {
  const parts: string[] = [];
  if (item.quantity > 1) parts.push(`${item.quantity} of them`);
  if (item.container_id !== containerId) parts.push(item.container_name ? `now in ${item.container_name}` : 'no longer in a container');
  return parts.join(' · ');
}

/** The heading over the photo's list. */
export function photoListTitle(photo: Pick<ContentsPhoto, 'items'>): string {
  const n = photo.items.length;
  return n ? `Added from this photo · ${n}` : 'Added from this photo';
}

/** What to say about the things that were added from the photo and are gone again (null: nothing to say). */
export function photoGoneText(photo: Pick<ContentsPhoto, 'items' | 'added'>): string | null {
  const gone = photo.added - photo.items.length;
  if (photo.added === 0) return 'Nothing was added from this photo.';
  if (gone <= 0) return null;
  if (photo.items.length === 0) return gone === 1 ? 'The one item added from this photo has been deleted since.' : `All ${gone} items added from this photo have been deleted since.`;
  return gone === 1 ? 'One more was added and has been deleted since.' : `${gone} more were added and have been deleted since.`;
}

/* ----- the gallery: every kept photo, to look at, delete or have read again ----- */

type Kept = Pick<ContentsPhoto, 'id' | 'owner_id' | 'items' | 'added' | 'created_at'> & Partial<Pick<ContentsPhoto, 'last_read' | 'bytes' | 'container_name' | 'container_code' | 'container_kind' | 'is_main'>>;

/** The day a photo was taken, as "16 Nov" (with the year when it is not this one). */
export function photoDay(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`}`;
}

/** Whether the photo was added only to be kept (or is the container's own photo) and the AI was never asked to read it. */
export function photoKeptOnly(photo: Pick<Kept, 'last_read' | 'added' | 'items'>): boolean {
  return !!photo.last_read?.kept_only && photo.last_read.n === 0 && !photo.added && !photo.items.length;
}

/** Whether the AI has not read the photo yet: it was never asked to, the reading never finished, or it failed and nothing ever came of it. */
export function photoUnread(photo: Pick<Kept, 'last_read' | 'added' | 'items'>): boolean {
  const r = photo.last_read;
  if (!r || photo.added > 0 || photo.items.length > 0) return false;
  return r.n === 0 || !!r.error;
}

/** The muted line under a photo in the gallery: the day, and what came of it. */
export function photoTileLine(photo: Kept, now = new Date()): string {
  const n = photo.items.length;
  // the container's own photo says so, unless items were read from it
  const what = photo.is_main && !n ? 'main photo' : photoUnread(photo) ? 'not read' : n ? `${n} item${n === 1 ? '' : 's'}` : 'no items';
  return [photoDay(photo.created_at, now), what].filter(Boolean).join(' · ');
}

/** The muted line of the "Photos" row on a container's page: how many are kept and when the newest was taken (the list arrives newest first). */
export function photosRowLine(photos: Array<Pick<Kept, 'created_at'>>, now = new Date()): string {
  const n = photos.length;
  if (!n) return 'None yet. Photos taken of it are kept here';
  return `${n} photo${n === 1 ? '' : 's'} · ${n === 1 ? 'taken' : 'latest'} ${photoDay(photos[0]!.created_at, now)}`;
}

/** What the message says after photos were added only to be kept. */
export function photosKeptText(kept: number, failed: number): { text: string; bad: boolean } {
  if (!kept) return { text: failed === 1 ? 'The photo could not be saved' : 'The photos could not be saved', bad: true };
  const text = kept === 1 ? 'Photo kept' : `${kept} photos kept`;
  return { text: failed ? `${text} · ${failed} could not be saved` : text, bad: false };
}

/** A file size as "860 KB" or "2.3 MB". */
export function bytesText(n: number): string {
  if (!(n > 0)) return '';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  const mb = n / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** "5 photos · 4.7 MB": how much is kept. */
export function keptText(photos: Array<Pick<Kept, 'bytes'>>): string {
  const n = photos.length;
  if (!n) return '';
  return [`${n} photo${n === 1 ? '' : 's'}`, bytesText(photos.reduce((a, p) => a + (p.bytes ?? 0), 0))].filter(Boolean).join(' · ');
}

export interface PhotoGroup<T> { id: string; name: string; code: string | null; kind: string | null; photos: T[] }

/** The photos by the container they are kept with; containers in the order of their newest photo (the list arrives newest first). */
export function byContainer<T extends Kept>(photos: T[]): PhotoGroup<T>[] {
  const groups = new Map<string, PhotoGroup<T>>();
  for (const p of photos) {
    let g = groups.get(p.owner_id);
    if (!g) groups.set(p.owner_id, (g = { id: p.owner_id, name: p.container_name ?? 'A container that no longer exists', code: p.container_code ?? null, kind: p.container_kind ?? null, photos: [] }));
    g.photos.push(p);
  }
  return [...groups.values()];
}

/** What the latest reading of a photo said, when that is worth a line (null: read once, as usual). */
export function lastReadText(photo: Pick<Kept, 'last_read' | 'added' | 'items'>): string | null {
  const r = photo.last_read;
  if (!r) return null;
  if (r.n === 0 && r.kept_only) return photo.added || photo.items.length ? null : 'Kept to look at. The AI has not read it; "Read with AI" adds what is in it as items.';
  if (r.n === 0) return 'Not read yet: the reading did not finish. Read it again to add what is in it.';
  if (r.error) return `${r.n > 1 ? 'The last reading' : 'The reading'} failed: ${r.error.length > 140 ? `${r.error.slice(0, 139)}…` : r.error}`;
  if (r.n < 2) return null;
  const did = [r.added ? `${r.added} added` : null, r.removed ? `${r.removed} deleted` : null].filter(Boolean).join(', ') || 'nothing new';
  return `Read again ${photoWhen(r.at)}${r.model ? ` by ${r.model}` : ''}: ${did}.`;
}

/** How many of a photo's items are still in the container the photo is kept with (reading afresh may delete those, and only those). */
export function itemsStillHere(photo: Pick<Kept, 'owner_id' | 'items'>): number {
  return photo.items.filter((i) => i.container_id === photo.owner_id).length;
}

export interface ReadAgainQuestion {
  title: string;
  message: string;
  /** the button that keeps everything and only adds */
  add: string;
  /** the button that reads afresh, or null when there is nothing it could take away */
  afresh: string | null;
}

/**
 * What is asked before photos are read again. Reading afresh can delete items, so it is only offered
 * when there are items it could delete, and the question says which.
 */
export function readAgainQuestion(photos: Array<Pick<Kept, 'owner_id' | 'items'> & Partial<Pick<Kept, 'last_read' | 'added'>>>): ReadAgainQuestion {
  const n = photos.length;
  const here = photos.reduce((a, p) => a + itemsStillHere(p), 0);
  // photos the AI was never asked to read are not read "again"
  const first = n > 0 && photos.every((p) => photoKeptOnly({ last_read: p.last_read, added: p.added ?? 0, items: p.items }));
  if (first) return { title: n === 1 ? 'Have the AI read this photo?' : `Have the AI read ${n} photos?`, message: `Everything it finds in ${n === 1 ? 'it' : 'them'} that is not listed yet is added as an item. This can take a minute${n === 1 ? '' : ' each'}.`, add: 'Read with AI', afresh: null };
  const title = n === 1 ? 'Read this photo again?' : `Read ${n} photos again?`;
  const from = n === 1 ? 'this photo' : 'these photos';
  if (!here) return { title, message: `Anything the AI finds in ${n === 1 ? 'it' : 'them'} that is not listed yet is added.`, add: 'Read again', afresh: null };
  const those = here === 1 ? `the item added from ${from}` : `the ${here} items added from ${from}`;
  return {
    title,
    message: `Add what is missing: ${those} ${here === 1 ? 'stays' : 'stay'}, and anything else the AI finds is added.\n\nRead afresh: the list is made to match what the AI sees now. Of ${those}, any it no longer names ${here === 1 ? 'is' : 'are'} deleted. Items you added by hand or moved somewhere else stay.`,
    add: 'Add what is missing',
    afresh: 'Read afresh',
  };
}

export interface ReadAgainResult { photos: number; created: number; removed: number; failed: number; error?: string | null }

/** What the message says once photos have been read again; `bad`: nothing could be read. */
export function readAgainText(r: ReadAgainResult): { text: string; bad: boolean } {
  if (r.photos > 0 && r.failed >= r.photos) return { text: r.error || (r.photos === 1 ? 'The photo could not be read' : 'The photos could not be read'), bad: true };
  const did = [r.created ? `${r.created} item${r.created === 1 ? '' : 's'} added` : null, r.removed ? `${r.removed} deleted` : null].filter(Boolean).join(', ');
  const text = did || (r.photos - r.failed === 1 ? 'Nothing new in this photo' : 'Nothing new in these photos');
  return { text: r.failed ? `${text} · ${r.failed} could not be read` : text, bad: false };
}

/** What is asked before photos are deleted: the items stay, and the question says so. */
export function deletePhotosQuestion(photos: Array<Pick<Kept, 'items'>>): { title: string; message: string | undefined } {
  const n = photos.length;
  const items = photos.reduce((a, p) => a + p.items.length, 0);
  const from = n === 1 ? 'it' : 'them';
  return {
    title: n === 1 ? 'Delete this photo?' : `Delete ${n} photos?`,
    message: items ? `${items === 1 ? 'The item' : `The ${items} items`} added from ${from} ${items === 1 ? 'stays' : 'stay'} in the list.` : undefined,
  };
}

/** The id of the photo an item was added from, when it came from "Items from photo" and the photo was kept. */
export function sourcePhotoId(item: { extra?: Record<string, unknown> | null }): string | null {
  const detected = item.extra?.detected;
  const id = detected && typeof detected === 'object' ? (detected as Record<string, unknown>).photo_id : null;
  return typeof id === 'string' && id ? id : null;
}
