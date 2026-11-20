import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { Alert } from 'react-native';
import { errorMessage } from '@/api/client';
import { endpoints } from '@/api/endpoints';
import { dropFromLists, invalidateAfterDelete, invalidateContainers, invalidateItem } from '@/api/queries';
import { deleteQuestion, deletedText, touchedByDelete } from '@/lib/delete';
import { haptic } from '@/lib/haptics';
import { toast } from '@/lib/toast';

/** Everything ticked in a list, to be deleted together. */
export interface DeleteManyWhat {
  items?: Array<{ id: string; name: string }>;
  containers?: Array<{ id: string; name: string; hasContents?: boolean }>;
  /** the place the ticked containers are in: what is inside them moves up to it */
  parentName?: string | null;
}

/**
 * Delete with a confirmation, shared by the swipe action, the Delete rows and the Delete button of a
 * list in select mode. An item is removed for good; a container is removed and whatever is inside
 * moves up one level (the server does that). Nothing is deleted before the pop-up is answered.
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
  /** Everything ticked, in one step (all of it or none of it); `onDeleted` runs once it has happened. */
  const deleteMany = useCallback(
    (what: DeleteManyWhat, opts: { onDeleted?: () => void } = {}) => {
      const items = what.items ?? [];
      const containers = what.containers ?? [];
      if (!items.length && !containers.length) return;
      const ask = deleteQuestion({ items: items.map((i) => i.name), containers, parentName: what.parentName });
      Alert.alert(ask.title, ask.message, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            endpoints
              .deleteMany({ items: items.map((i) => i.id), containers: containers.map((c) => c.id) })
              .then((r) => {
                haptic.success();
                dropFromLists(qc, [...r.items, ...r.containers], { everywhere: true });
                invalidateAfterDelete(qc, touchedByDelete(r));
                toast(deletedText(r));
                opts.onDeleted?.();
              })
              .catch((e) => toast(errorMessage(e), { kind: 'error' })), // nothing was deleted: the ticks stay, to try again
        },
      ]);
    },
    [qc],
  );
  return { deleteItem, deleteContainer, deleteMany };
}
