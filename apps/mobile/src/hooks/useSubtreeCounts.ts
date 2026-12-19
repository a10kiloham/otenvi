/**
 * How many items each container holds, itself and everything inside it, from the tree of places the
 * app already keeps. Null until the tree has arrived: the rows then show no number.
 */
import { useMemo } from 'react';
import { useContainerTree } from '@/api/queries';
import { subtreeCounts } from '@/lib/tree';

export function useSubtreeCounts(): Map<string, number> | null {
  const tree = useContainerTree();
  return useMemo(() => (tree.data ? subtreeCounts(tree.data) : null), [tree.data]);
}
