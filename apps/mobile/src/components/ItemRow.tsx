import { Image } from 'expo-image';
import React from 'react';
import { View } from 'react-native';
import type { Item, SearchResult } from '@inventory/shared';
import { imageHeaders } from '@/api/endpoints';
import { thumbUrl } from '@/api/client';
import { crumbsText, fmtQty } from '@/lib/format';
import { radius, useTheme } from '@/lib/theme';
import { Badge, ListRow, Txt } from './ui';

export type RowItem = SearchResult | Item;

function isSearchResult(x: RowItem): x is SearchResult {
  return 'match' in x;
}

export function Thumb({ uri, size = 44, placeholder = 'cube-outline' }: { uri: string | null; size?: number; placeholder?: string }) {
  const t = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: radius.sm, backgroundColor: t.elevated, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      {uri ? <Image source={{ uri, headers: imageHeaders() }} style={{ width: size, height: size }} contentFit="cover" cachePolicy="memory-disk" transition={100} /> : <Txt muted size={size * 0.4}>{placeholder === 'cube-outline' ? '▣' : '?'}</Txt>}
    </View>
  );
}

export function ItemRow({ item, onPress, onPressIn, showLocation = true }: { item: RowItem; onPress: () => void; onPressIn?: () => void; showLocation?: boolean }) {
  const t = useTheme();
  const crumbs = isSearchResult(item) ? item.container?.path : item.container_crumbs;
  const location = showLocation ? crumbsText(crumbs) : undefined;
  const sub = [location, isSearchResult(item) && item.why ? item.why : null].filter(Boolean).join(' · ');
  const match = isSearchResult(item) ? item.match : null;
  const img = thumbUrl(isSearchResult(item) ? item.image_url : item.image_url ?? (item.image_path ? `/api/items/${item.id}/image` : null));
  return (
    <ListRow
      onPress={onPress}
      onPressIn={onPressIn}
      title={item.name}
      subtitle={sub || undefined}
      left={
        <View style={{ alignItems: 'center', gap: 2 }}>
          <Thumb uri={img} />
        </View>
      }
      right={
        <View style={{ alignItems: 'flex-end', gap: 3 }}>
          {item.primary_value ? <Txt weight="700" size={15} color={t.accent}>{item.primary_value}</Txt> : null}
          <Txt muted size={13}>{fmtQty(item.quantity, item.quantity_unit)}</Txt>
          {match && match !== 'text' ? <Badge text={match === 'exact' ? 'exact' : 'close'} tone={match === 'exact' ? 'success' : 'accent'} /> : null}
        </View>
      }
    />
  );
}
