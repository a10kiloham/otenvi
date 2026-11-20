import React from 'react';
import { countLabel } from '@/lib/move';
import { space } from '@/lib/theme';
import { BottomBar, Button, LinkButton, Row, Txt } from './ui';

/**
 * The bar at the bottom while a list has tick boxes: what is ticked and the way out on one line,
 * and under it the two things that can be done with everything ticked. Delete asks first (a pop-up),
 * so it is worded in red but not solid red; Move stays the main button.
 *
 * Never more than two buttons side by side: that is why leaving select mode is the "Cancel" link
 * above them and not a third button.
 */
export function SelectBar({ items, containers = 0, onCancel, onMove, onDelete, aboveTabs }: { /** how many items are ticked */ items: number; containers?: number; onCancel: () => void; onMove: () => void; onDelete: () => void; aboveTabs?: boolean }) {
  const ticked = items + containers;
  return (
    <BottomBar aboveTabs={aboveTabs}>
      <Row gap={space.md} style={{ justifyContent: 'space-between', minHeight: 24 }}>
        <Txt muted size={14} numberOfLines={1} style={{ flex: 1 }}>{ticked ? `${countLabel(items, containers)} selected` : 'Tap rows to select them'}</Txt>
        <LinkButton title="Cancel" onPress={onCancel} hitSlop={14} />
      </Row>
      <Row gap={space.sm}>
        <Button title="Delete" icon="trash-outline" variant="destructive" disabled={!ticked} onPress={onDelete} style={{ flex: 1 }} />
        <Button title="Move" icon="swap-horizontal" variant="primary" disabled={!ticked} onPress={onMove} style={{ flex: 1 }} />
      </Row>
    </BottomBar>
  );
}
