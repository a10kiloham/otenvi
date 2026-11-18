import React from 'react';
import { shortCount } from '@/lib/move';
import { space } from '@/lib/theme';
import { BottomBar, Button, Row } from './ui';

/** The bar at the bottom while a list has tick boxes: leave select mode, or move everything ticked. */
export function SelectBar({ items, containers = 0, onCancel, onMove, aboveTabs }: { /** how many items are ticked */ items: number; containers?: number; onCancel: () => void; onMove: () => void; aboveTabs?: boolean }) {
  const ticked = items + containers;
  return (
    <BottomBar aboveTabs={aboveTabs}>
      <Row gap={space.sm}>
        <Button title="Cancel" onPress={onCancel} style={{ flex: 1 }} />
        <Button title={ticked ? `Move ${shortCount(items, containers)}` : 'Move'} icon="swap-horizontal" variant="primary" disabled={!ticked} onPress={onMove} style={{ flex: 2 }} />
      </Row>
    </BottomBar>
  );
}
