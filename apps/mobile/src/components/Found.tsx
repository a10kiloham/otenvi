/**
 * What a search found, as rows: the items first, then the containers. Used wherever a page has a
 * search box of its own: Places searches everything, a container's page searches what is in it and in
 * everything inside it (`container`).
 *
 * `flat`: full-width rows on the page background (a tab page); otherwise the rows sit in cards, as on
 * a container's page.
 *
 * Item rows get a tile in front only when at least one of the items found has a picture; container
 * rows show how many items they hold at the right.
 *
 * When a container's search finds nothing, the same words are tried in every container it is in, one
 * row each from the nearest to the outermost and then "Everything", each with what it would find
 * there. Tapping a row opens that place with the search already typed.
 */
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useMemo } from 'react';
import { View } from 'react-native';
import type { Ionicons } from '@expo/vector-icons';
import type { SearchResponse } from '@inventory/shared';
import { errorMessage } from '@/api/client';
import { keys, read, searchQuery, useContainerKinds, useContainerTree, useSearch } from '@/api/queries';
import { ItemRow } from '@/components/ItemRow';
import { Cell, Empty, Group, IconTile, Loading, ROW_INSET, ROW_INSET_BARE, RowCount, Txt } from '@/components/ui';
import { useDebounced } from '@/hooks/useDebounced';
import { useSubtreeCounts } from '@/hooks/useSubtreeCounts';
import { anyItemPhoto, foundContainerLine, itemsCount, matchesLine } from '@/lib/format';
import { listCode } from '@/lib/list-code';
import { iconForKind, space, useTheme } from '@/lib/theme';
import { ancestorsOf } from '@/lib/tree';

export type FoundContainer = SearchResponse['containers'][number];

/**
 * A container a search found: its code and name, and one muted line saying where it is. At the right,
 * in place of the chevron, the number of items in it and in everything inside it (`count`, from the
 * tree of places: what a search sends back counts only the items directly in it). Left out, the row
 * keeps its chevron.
 */
export function FoundContainerRow({ container, onPress, flat, withinPath, count }: { container: FoundContainer; onPress: () => void; flat?: boolean; /** the search was inside the container with this path */ withinPath?: string | null; count?: number | null }) {
  const kinds = useContainerKinds();
  const code = listCode(container, kinds.data);
  const known = typeof count === 'number';
  const line = foundContainerLine(container, withinPath);
  return (
    <Cell
      flat={flat}
      onPress={onPress}
      title={container.name}
      code={code}
      subtitle={line || undefined}
      subtitleKeepsEnd
      left={<IconTile name={iconForKind(container.kind) as keyof typeof Ionicons.glyphMap} />}
      right={known && count ? <RowCount n={count} /> : undefined}
      chevron={known ? false : undefined}
      accessibilityLabel={known && count ? [`${code ? `${code} ` : ''}${container.name}`, itemsCount(count), line].filter(Boolean).join(', ') : undefined}
    />
  );
}

/** The heading over a group of found rows. */
export function FoundHeading({ title, flat, first }: { title: string; flat?: boolean; first?: boolean }) {
  const t = useTheme();
  return <Txt size={13} weight="600" numberOfLines={1} style={{ color: t.muted, textTransform: 'uppercase', letterSpacing: 0.6, paddingHorizontal: flat ? space.lg : 4, marginTop: first ? 0 : space.lg, marginBottom: flat ? 4 : space.sm }}>{title}</Txt>;
}

/**
 * Under "Nothing matches" on a container's page: the same search one level up, and up again, to the
 * top. One row per level with what the search finds there; a level that finds nothing cannot be tapped.
 */
function Wider({ q, container }: { q: string; container: string }) {
  const router = useRouter();
  const tree = useContainerTree();
  const kinds = useContainerKinds();
  const above = useMemo(() => ancestorsOf(tree.data, container) ?? [], [tree.data, container]);
  const levels = useMemo(() => [...above.map((c) => ({ key: c.id, place: c as typeof c | null })), { key: '', place: null }], [above]);
  const found = useQueries({ queries: levels.map((l) => searchQuery(q, l.key || undefined)) });
  return (
    <View>
      <FoundHeading title="Search wider" />
      <Group>
        {levels.map((l, i) => {
          const r = found[i];
          const n = r?.data ? r.data.total + r.data.containers.length : 0;
          const line = r?.data ? matchesLine(r.data.total, r.data.containers.length) : r?.error ? 'Could not search here' : 'Searching…';
          const open = l.place
            ? () => router.push({ pathname: '/container/[id]', params: { id: l.key, find: q } })
            : () => router.navigate({ pathname: '/places', params: { find: q, at: String(Date.now()) } });
          return (
            <Cell
              key={l.key || 'everything'}
              title={l.place ? l.place.name : 'Everything'}
              code={l.place ? listCode(l.place, kinds.data) : undefined}
              subtitle={line}
              left={<IconTile name={(l.place ? iconForKind(l.place.kind) : 'layers-outline') as keyof typeof Ionicons.glyphMap} tone={n ? 'accent' : 'muted'} />}
              onPress={n ? open : undefined}
            />
          );
        })}
      </Group>
    </View>
  );
}

export function Found({ text, container, within, withinPath, flat }: { text: string; /** search only in this container and everything inside it */ container?: string; /** that container's name, for saying that nothing in it matches */ within?: string; /** and its path, so the rows say where things are from there on */ withinPath?: string | null; flat?: boolean }) {
  const router = useRouter();
  const qc = useQueryClient();
  const q = useDebounced(text.trim(), 150);
  const search = useSearch(q, container);
  const counts = useSubtreeCounts();
  const data = search.data;
  if (!data) {
    if (search.error) return <Empty icon="cloud-offline-outline" title="Search failed" hint={errorMessage(search.error)} />;
    return <Loading />;
  }
  const items = data.results;
  const boxes = data.containers;
  if (!items.length && !boxes.length) {
    return (
      <View>
        <Empty icon="search-outline" title="Nothing matches" hint={within ? `Nothing in ${within}, or in anything inside it, matches.` : 'Try a name, a value, a part number or the code on a label.'} />
        {container && q ? <Wider q={q} container={container} /> : null}
      </View>
    );
  }
  const thumbs = anyItemPhoto(items); // a tile in front of the items only when one of them has a picture
  const wrap = (rows: React.ReactNode[], inset = ROW_INSET) => (flat ? <View>{rows}</View> : <Group inset={inset}>{rows}</Group>);
  return (
    <View>
      {items.length ? (
        <>
          <FoundHeading first flat={flat} title={`Items · ${data.total > items.length ? `${items.length} of ${data.total}` : items.length}`} />
          {wrap(items.map((it) => (
            <ItemRow key={it.id} flat={flat} thumb={thumbs} item={it} within={container} onPress={() => router.push({ pathname: '/item/[id]', params: { id: it.id } })} onPressIn={() => qc.prefetchQuery({ queryKey: keys.item(it.id), queryFn: () => read.item(qc, it.id) })} />
          )), thumbs ? ROW_INSET : ROW_INSET_BARE)}
        </>
      ) : null}
      {boxes.length ? (
        <>
          <FoundHeading first={!items.length} flat={flat} title={`Containers · ${boxes.length}`} />
          {wrap(boxes.map((c) => (
            <FoundContainerRow key={c.id} flat={flat} container={c} withinPath={withinPath} count={counts?.get(c.id)} onPress={() => router.push({ pathname: '/container/[id]', params: { id: c.id } })} />
          )))}
        </>
      ) : null}
    </View>
  );
}
