/**
 * Lightweight "return a value from a modal" mechanism: the opener registers a callback here,
 * navigates to the picker route, and the picker calls `resolvePicker` then goes back.
 */
import type { Category } from '@inventory/shared';
import type { PlaceRef } from './place';

type Cb<T> = (value: T) => void;

let containerCb: Cb<PlaceRef> | null = null;
let categoryCb: Cb<Category> | null = null;

export function registerContainerPicker(cb: Cb<PlaceRef>) {
  containerCb = cb;
}
export function resolveContainerPicker(v: PlaceRef) {
  const cb = containerCb;
  containerCb = null;
  cb?.(v);
}
export function registerCategoryPicker(cb: Cb<Category>) {
  categoryCb = cb;
}
export function resolveCategoryPicker(v: Category) {
  const cb = categoryCb;
  categoryCb = null;
  cb?.(v);
}
