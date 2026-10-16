import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import type { Category } from '@inventory/shared';
import { registerCategoryPicker, registerContainerPicker } from '@/store/picker';
import type { PlaceRef } from '@/store/place';

export function useContainerPicker() {
  const router = useRouter();
  return useCallback(
    (onPick: (p: PlaceRef) => void, opts: { title?: string; allowNone?: boolean; onNone?: () => void } = {}) => {
      registerContainerPicker(onPick);
      router.push({ pathname: '/picker/container', params: { title: opts.title ?? 'Choose container', allowNone: opts.allowNone ? '1' : '0' } });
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
