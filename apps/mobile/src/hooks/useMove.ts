/**
 * Move things somewhere else: choose the destination, move everything in one step, say so with an
 * Undo, and leave the person where the things were (not at the destination), so they can carry on
 * with the place they were sorting out.
 *
 *  - From a list in select mode (`onMoved`): the page stays; the moved rows are gone from it (in
 *    search results they stay, now showing where they went).
 *  - From the page of the thing itself (`leave`): that page closes and the one underneath, where it
 *    was opened from, is back in front.
 */
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useNavigation, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { errorMessage } from '@/api/client';
import { endpoints, type ContainerContents, type ContainerDetail } from '@/api/endpoints';
import { invalidateAfterMove, keys } from '@/api/queries';
import { haptic } from '@/lib/haptics';
import { movedText, shortCount, touchedContainers, undoMoves, type MoveResult } from '@/lib/move';
import { toast } from '@/lib/toast';
import { rememberDestination } from '@/store/place';
import { FROM_VARIOUS, useContainerPicker } from './usePlacePicker';

/** Long enough for the destination sheet to have slid away before the page under it changes. */
const SHEET_CLOSE_MS = 450;

export interface MoveWhat {
  items?: string[];
  containers?: string[];
  /** the container they are in now (null: not inside anything; left out: they are not all in one place) */
  from?: string | null;
}

export interface MoveOptions {
  /** called as soon as the move has happened (a list leaves select mode here) */
  onMoved?: () => void;
  /** the page showing the moved thing itself: close it afterwards */
  leave?: boolean;
}

/** Take the moved rows out of the lists they were in straight away; the refetch that follows confirms it. */
function dropMoved(qc: QueryClient, r: MoveResult) {
  const moved = [...r.items, ...r.containers];
  const gone = new Set(moved.map((x) => x.id));
  for (const from of new Set(moved.map((x) => x.from))) {
    if (!from) continue;
    qc.setQueryData<ContainerContents>(keys.containerContents(from), (old) => old && { ...old, items: old.items.filter((i) => !gone.has(i.id)), children: old.children.filter((c) => !gone.has(c.id)), total: Math.max(0, old.total - old.items.filter((i) => gone.has(i.id)).length) });
    qc.setQueryData<ContainerDetail>(keys.container(from), (old) => old && { ...old, summary: { ...old.summary, children: old.summary.children.filter((c) => !gone.has(c.id)) } });
  }
}

export function useMove() {
  const pick = useContainerPicker();
  const qc = useQueryClient();
  const router = useRouter();
  const navigation = useNavigation();
  return useCallback(
    (what: MoveWhat, opts: MoveOptions = {}) => {
      const items = what.items ?? [];
      const containers = what.containers ?? [];
      const count = items.length + containers.length;
      if (!count) return;
      const undo = async (r: MoveResult) => {
        try {
          for (const back of undoMoves(r)) await endpoints.moveMany(back);
          toast('Move undone');
        } catch (e) {
          toast(errorMessage(e), { kind: 'error' });
        } finally {
          invalidateAfterMove(qc, touchedContainers(r));
        }
      };
      const run = async (to: string | null, toName: string) => {
        const pickedAt = Date.now();
        let r: MoveResult;
        try {
          r = await endpoints.moveMany({ to, items, containers });
        } catch (e) {
          toast(errorMessage(e), { kind: 'error' });
          invalidateAfterMove(qc, [what.from, to]);
          return;
        }
        dropMoved(qc, r);
        invalidateAfterMove(qc, touchedContainers(r));
        if (!r.items.length && !r.containers.length) {
          toast(toName ? `Already in ${toName}` : 'Nothing to move');
          return;
        }
        haptic.success();
        if (to) rememberDestination(to);
        toast(movedText(r, toName), { kind: 'success', action: { label: 'Undo', onPress: () => void undo(r) } });
        opts.onMoved?.();
        if (!opts.leave) return;
        await new Promise((done) => setTimeout(done, Math.max(0, SHEET_CLOSE_MS - (Date.now() - pickedAt))));
        if (!navigation.isFocused()) return; // the person has already gone somewhere else
        if (router.canGoBack()) router.back();
        else if (what.from) router.replace({ pathname: '/container/[id]', params: { id: what.from, up: '1' } });
        else router.replace('/places');
      };
      pick((p) => void run(p.id || null, p.name), {
        title: count === 1 ? 'Move to' : `Move ${shortCount(items.length, containers.length)} to`,
        allowNone: true,
        from: what.from === undefined ? FROM_VARIOUS : what.from,
        exclude: containers,
        recent: true,
      });
    },
    [pick, qc, router, navigation],
  );
}
