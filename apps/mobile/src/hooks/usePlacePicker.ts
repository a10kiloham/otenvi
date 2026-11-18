import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import type { Category } from '@inventory/shared';
import { registerCategoryPicker, registerContainerPicker } from '@/store/picker';
import type { PlaceRef } from '@/store/place';

/** `from` for things that are in several different places (rows ticked in search results). */
export const FROM_VARIOUS = 'various';

export interface ContainerPickerOptions {
  title?: string;
  allowNone?: boolean;
  /** choosing where to move things: the container they are in now (null: not inside anything; `FROM_VARIOUS`: not all in one place). It is shown but cannot be chosen. */
  from?: string | null;
  /** containers being moved: they and everything inside them are left out of the list */
  exclude?: string[];
  /** list recently used destinations first */
  recent?: boolean;
}

export function useContainerPicker() {
  const router = useRouter();
  return useCallback(
    (onPick: (p: PlaceRef) => void, opts: ContainerPickerOptions = {}) => {
      registerContainerPicker(onPick);
      router.push({
        pathname: '/picker/container',
        params: {
          title: opts.title ?? 'Choose container',
          allowNone: opts.allowNone ? '1' : '0',
          ...(opts.from !== undefined ? { from: opts.from ?? 'none' } : null),
          ...(opts.exclude?.length ? { exclude: opts.exclude.join(',') } : null),
          ...(opts.recent ? { recent: '1' } : null),
        },
      });
    },
    [router],
  );
}

export function useCategoryPicker() {
  const router = useRouter();
  return useCallback(
    (onPick: (c: Category) => void) => {
      registerCategoryPicker(onPick);
      router.push('/picker/category');
    },
    [router],
  );
}
