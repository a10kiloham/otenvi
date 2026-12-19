/**
 * What a search found, as rows: the items first, then the containers. Used wherever a page has a
 * search box of its own: Places searches everything, a container's page searches what is in it and in
 * everything inside it (`container`).
 *
 * `flat`: full-width rows on the page background (a tab page); otherwise the rows sit in cards, as on
 * a container's page.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React from 'react';
import { View } from 'react-native';
import type { Ionicons } from '@expo/vector-icons';
import type { SearchResponse } from '@inventory/shared';
import { errorMessage } from '@/api/client';
import { keys, read, useContainerKinds, useSearch } from '@/api/queries';
import { ItemRow } from '@/components/ItemRow';
import { Cell, Empty, Group, IconTile, Loading, Txt } from '@/components/ui';
import { useDebounced } from '@/hooks/useDebounced';
import { foundContainerLine } from '@/lib/format';
import { listCode } from '@/lib/list-code';
import { iconForKind, space, useTheme } from '@/lib/theme';

export type FoundContainer = SearchResponse['containers'][number];

/** A container a search found: its code and name, and one muted line saying where it is. */
export function FoundContainerRow({ container, onPress, flat, withinPath }: { container: FoundContainer; onPress: () => void; flat?: boolean; /** the search was inside the container with this path */ withinPath?: string | null }) {
  const kinds = useContainerKinds();
  return <Cell flat={flat} onPress={onPress} title={container.name} code={listCode(container, kinds.data)} subtitle={foundContainerLine(container, withinPath) || undefined} subtitleKeepsEnd left={<IconTile name={iconForKind(container.kind) as keyof typeof Ionicons.glyphMap} />} />;
}

/** The heading over a group of found rows. */
export function FoundHeading({ title, flat, first }: { title: string; flat?: boolean; first?: boolean }) {
  const t = useTheme();
  return <Txt size={13} weight="600" numberOfLines={1} style={{ color: t.muted, textTransform: 'uppercase', letterSpacing: 0.6, paddingHorizontal: flat ? space.lg : 4, marginTop: first ? 0 : space.lg, marginBottom: flat ? 4 : space.sm }}>{title}</Txt>;
}

export function Found({ text, container, within, withinPath, flat }: { text: string; /** search only in this container and everything inside it */ container?: string; /** that container's name, for saying that nothing in it matches */ within?: string; /** and its path, so the rows say where things are from there on */ withinPath?: string | null; flat?: boolean }) {
  const router = useRouter();
  const qc = useQueryClient();
  const q = useDebounced(text.trim(), 150);
  const search = useSearch(q, container);
  const data = search.data;
  if (!data) {
    if (search.error) return <Empty icon="cloud-offline-outline" title="Search failed" hint={errorMessage(search.error)} />;
    return <Loading />;
  }
  const items = data.results;
  const boxes = data.containers;
  if (!items.length && !boxes.length) {
    return <Empty icon="search-outline" title="Nothing matches" hint={within ? `Nothing in ${within}, or in anything inside it, matches.` : 'Try a name, a value, a part number or the code on a label.'} />;
  }
  const wrap = (rows: React.ReactNode[]) => (flat ? <View>{rows}</View> : <Group>{rows}</Group>);
  return (
    <View>
      {items.length ? (
        <>
          <FoundHeading first flat={flat} title={`Items · ${data.total > items.length ? `${items.length} of ${data.total}` : items.length}`} />
          {wrap(items.map((it) => (
            <ItemRow key={it.id} flat={flat} item={it} within={container} onPress={() => router.push({ pathname: '/item/[id]', params: { id: it.id } })} onPressIn={() => qc.prefetchQuery({ queryKey: keys.item(it.id), queryFn: () => read.item(qc, it.id) })} />
          )))}
        </>
      ) : null}
      {boxes.length ? (
        <>
          <FoundHeading first={!items.length} flat={flat} title={`Containers · ${boxes.length}`} />
          {wrap(boxes.map((c) => (
            <FoundContainerRow key={c.id} flat={flat} container={c} withinPath={withinPath} onPress={() => router.push({ pathname: '/container/[id]', params: { id: c.id } })} />
          )))}
        </>
      ) : null}
    </View>
  );
}
