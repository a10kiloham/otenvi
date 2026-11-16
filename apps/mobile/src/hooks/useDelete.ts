import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { Alert } from 'react-native';
import { errorMessage } from '@/api/client';
import { endpoints } from '@/api/endpoints';
import { invalidateContainers, invalidateItem } from '@/api/queries';
import { haptic } from '@/lib/haptics';
import { toast } from '@/lib/toast';

/**
 * Delete with a confirmation, shared by the swipe action and the Delete rows. An item is removed for
 * good; a container is removed and whatever is inside moves up one level (the server does that).
 */
export function useDelete() {
  const qc = useQueryClient();
  const deleteItem = useCallback(
    (it: { id: string; name: string; container_id?: string | null }, after?: () => void) =>
      Alert.alert('Delete this item?', `${it.name}\n\nThis cannot be undone.`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            endpoints
              .deleteItem(it.id)
              .then(() => { haptic.success(); invalidateItem(qc, it.id, [it.container_id]); toast('Item deleted'); after?.(); })
              .catch((e) => toast(errorMessage(e), { kind: 'error' })),
        },
      ]),
    [qc],
  );
  const deleteContainer = useCallback(
    (c: { id: string; name: string; parent_id?: string | null }, opts: { hasContents?: boolean; parentName?: string | null; after?: () => void } = {}) =>
      Alert.alert(`Delete ${c.name}?`, opts.hasContents ? `Everything inside moves up to ${opts.parentName || 'the top level'}. Nothing inside is deleted.` : 'It is empty, so nothing else changes.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            endpoints
              .deleteContainer(c.id)
              .then(() => { haptic.success(); invalidateContainers(qc, [c.id, c.parent_id]); void qc.invalidateQueries({ queryKey: ['search'] }); toast(`${c.name} deleted`); opts.after?.(); })
              .catch((e) => toast(errorMessage(e), { kind: 'error' })),
        },
      ]),
    [qc],
  );
  return { deleteItem, deleteContainer };
}
