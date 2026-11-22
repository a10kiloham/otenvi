/**
 * The photos a container's items were read from (pure helpers).
 *
 * "Items from photo" turns a photo of an open box into a list of items. The photo is kept with the
 * container, so the list can be checked against it later and corrected by hand: a name the model got
 * wrong, a label it did not read, a thing it missed.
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

/** The id of the photo an item was added from, when it came from "Items from photo" and the photo was kept. */
export function sourcePhotoId(item: { extra?: Record<string, unknown> | null }): string | null {
  const detected = item.extra?.detected;
  const id = detected && typeof detected === 'object' ? (detected as Record<string, unknown>).photo_id : null;
  return typeof id === 'string' && id ? id : null;
}
