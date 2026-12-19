import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React from 'react';
import { View } from 'react-native';
import type { Item, SearchResult } from '@inventory/shared';
import { imageHeaders } from '@/api/endpoints';
import { thumbUrl } from '@/api/client';
import { useContainerKinds } from '@/api/queries';
import { contentsLine, itemImage, itemLine, itemsCount } from '@/lib/format';
import { listCode } from '@/lib/list-code';
import { iconForKind, useTheme } from '@/lib/theme';
import { Badge, Cell, IconTile, RowCount } from './ui';

export type RowItem = SearchResult | Item;
export { contentsLine, itemLine };

function isSearchResult(x: RowItem): x is SearchResult {
  return 'match' in x;
}

export function Thumb({ uri, size = 40, icon = 'pricetag-outline' }: { uri: string | null; size?: number; icon?: keyof typeof Ionicons.glyphMap }) {
  const t = useTheme();
  if (!uri) return <IconTile name={icon} size={size} tone="muted" />;
  return (
    <View style={{ width: size, height: size, borderRadius: 10, backgroundColor: t.elevated, overflow: 'hidden' }}>
      <Image source={{ uri, headers: imageHeaders() }} style={{ width: size, height: size }} contentFit="cover" cachePolicy="memory-disk" transition={100} />
    </View>
  );
}

/**
 * An item in a list: its name and one muted line. The name may run to a second line: many items in
 * one box differ only at the end of the name ("Resistor 10 kΩ 100 mW 1% 0603" / "… 0805"), and cut to
 * one line they looked the same. When the muted line shows where the item is and is too long, its
 * start is cut, so the box the item is in stays readable. `selected` (true/false) puts a tick box in
 * front: the list is in select mode.
 *
 * The tile in front shows the item's picture. A list where no item has one passes `thumb={false}`
 * (see `anyItemPhoto`): the tile then said nothing, and the name gets its width.
 */
export function ItemRow({ item, onPress, onPressIn, onLongPress, showLocation = true, within, flat, selected, thumb = true }: { item: RowItem; onPress: () => void; onPressIn?: () => void; onLongPress?: () => void; showLocation?: boolean; /** the list is a search inside this container: the place is given from there on */ within?: string; flat?: boolean; selected?: boolean; /** false: no item in this list has a picture, so no row gets a tile */ thumb?: boolean }) {
  const match = isSearchResult(item) ? item.match : null;
  const img = thumbUrl(itemImage(item));
  return (
    <Cell
      flat={flat}
      onPress={onPress}
      onPressIn={onPressIn}
      onLongPress={onLongPress}
      selected={selected}
      title={item.name}
      titleLines={2}
      subtitle={itemLine(item, showLocation, within) || undefined}
      subtitleKeepsEnd={showLocation}
      left={thumb ? <Thumb uri={img} /> : undefined}
      right={match && match !== 'text' ? <Badge text={match === 'exact' ? 'exact' : 'close'} tone={match === 'exact' ? 'success' : 'muted'} /> : undefined}
    />
  );
}

/**
 * A container in a list: the code on its label (in the accent colour) and its name on one line,
 * "US-B001 - Teal 64L Box", then one line with part of its contents. A place (room, building) has no
 * label and so no code. At the right, in place of the chevron, the number of items in it and in
 * everything inside it (`count`; nothing for an empty one). When the number is not known (`count`
 * left out: data from a server that does not send it yet) the row keeps its chevron.
 */
export function ContainerRow({ container, onPress, onLongPress, left, selected, count }: { container: { name: string; kind: string; short_code?: string | null; contents?: string[] | null; content_hint?: string | null }; onPress: () => void; onLongPress?: () => void; left?: React.ReactNode; selected?: boolean; count?: number | null }) {
  const kinds = useContainerKinds();
  const code = listCode(container, kinds.data);
  const known = typeof count === 'number';
  // contentsLine reads the name too: a note that only repeats it is not shown
  const line = contentsLine(container);
  return (
    <Cell
      onPress={onPress}
      onLongPress={onLongPress}
      selected={selected}
      title={container.name}
      code={code}
      subtitle={line || undefined}
      left={left ?? <IconTile name={iconForKind(container.kind) as keyof typeof Ionicons.glyphMap} />}
      right={known && count ? <RowCount n={count} /> : undefined}
      chevron={known ? false : undefined}
      accessibilityLabel={known && count ? [`${code ? `${code} ` : ''}${container.name}`, itemsCount(count), line].filter(Boolean).join(', ') : undefined}
    />
  );
}
