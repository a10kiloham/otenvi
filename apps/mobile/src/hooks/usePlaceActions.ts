import { useCallback } from 'react';
import { haptic } from '@/lib/haptics';
import { toast } from '@/lib/toast';
import { setPlace } from '@/store/place';
import { useContainerPicker } from './usePlacePicker';

export function usePlacePickerActions() {
  const pick = useContainerPicker();
  const pickPlace = useCallback(() => {
    pick(
      (p) => {
        if (!p.id) {
          setPlace(null);
          toast('No current place');
          return;
        }
        setPlace(p);
        haptic.success();
        toast(`Adding to: ${p.name}`, { kind: 'success' });
      },
      { title: 'Current place', allowNone: true },
    );
  }, [pick]);
  return { pickPlace };
}
