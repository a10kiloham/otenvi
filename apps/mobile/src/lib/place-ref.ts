import type { Container, ContainerCrumb } from '@inventory/shared';
import type { Resolved } from '@/api/endpoints';
import { endpoints } from '@/api/endpoints';
import type { PlaceRef } from '@/store/place';

export function placeFromContainer(c: Container & { crumbs?: ContainerCrumb[] }): PlaceRef {
  return { id: c.id, name: c.name, short_code: c.short_code, kind: c.kind, crumbs: c.crumbs };
}

/** Resolve a scanned container into a PlaceRef, fetching kind + crumbs (best effort). */
export async function placeFromResolved(r: Resolved): Promise<PlaceRef> {
  try {
    const c = await endpoints.container(r.id);
    return placeFromContainer(c);
  } catch {
    return { id: r.id, name: r.name, short_code: r.short_code, kind: 'container' };
  }
}
