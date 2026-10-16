import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ContainerNode } from '../types';
import { containerAncestors } from '../lib/queries';
import s from './ContainerTree.module.css';

export interface ContainerTreeProps {
  nodes: ContainerNode[];
  selectedId?: string | null;
  onSelect: (node: ContainerNode) => void;
  /** enable drag-and-drop re-parenting; called with (movedId, newParentId) */
  onMove?: (id: string, parentId: string | null) => void;
  /** show the "(root)" drop target when DnD is enabled */
  allowRoot?: boolean;
  disabledIds?: Set<string>;
  showCounts?: boolean;
  filter?: string;
  defaultExpandDepth?: number;
}

const KIND_ICON: Record<string, string> = {
  workspace: '🏠', room: '🚪', shelf: '🗄', rack: '🗄', cabinet: '🗄', drawer: '🗃', crate: '📦', box: '📦', bin: '🪣', tray: '🍱', bag: '👝', reel: '⭕', envelope: '✉', organiser: '▦', compartment: '▢', toolbox: '🧰', vehicle: '🚗',
};
export const kindIcon = (k: string) => KIND_ICON[k] ?? '▫';

export function ContainerTree({ nodes, selectedId, onSelect, onMove, allowRoot, disabledIds, showCounts = true, filter, defaultExpandDepth = 1 }: ContainerTreeProps) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  // expand ancestors of the selection and the first N levels
  useEffect(() => {
    setExpanded((prev) => {
      const next = new Set(prev);
      const walk = (list: ContainerNode[], depth: number) => { for (const n of list) { if (depth < defaultExpandDepth) next.add(n.id); walk(n.children, depth + 1); } };
      walk(nodes, 0);
      if (selectedId) for (const a of containerAncestors(nodes, selectedId)) next.add(a.id);
      return next;
    });
  }, [nodes, selectedId, defaultExpandDepth]);

  const matches = useMemo(() => {
    if (!filter) return null;
    const f = filter.toLowerCase();
    const hit = new Set<string>();
    const walk = (list: ContainerNode[]): boolean => {
      let any = false;
      for (const n of list) {
        const self = n.name.toLowerCase().includes(f) || n.short_code.toLowerCase().includes(f) || (n.zone_code ?? '').toLowerCase().includes(f) || (n.content_hint ?? '').toLowerCase().includes(f);
        const kids = walk(n.children);
        if (self || kids) { hit.add(n.id); any = true; }
      }
      return any;
    };
    walk(nodes);
    return hit;
  }, [nodes, filter]);

  const toggle = useCallback((id: string) => setExpanded((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);

  const render = (list: ContainerNode[], depth: number) => (
    <ul className={depth === 0 ? s.tree : undefined} role={depth === 0 ? 'tree' : 'group'}>
      {list.filter((n) => !matches || matches.has(n.id)).map((n) => {
        const open = expanded.has(n.id) || !!matches;
        const leaf = n.children.length === 0;
        const disabled = disabledIds?.has(n.id);
        return (
          <li key={n.id} role="treeitem" aria-expanded={leaf ? undefined : open} aria-selected={n.id === selectedId}>
            <div
              className={`${s.node} ${n.id === selectedId ? s.active : ''} ${dragOver === n.id ? s.over : ''}`}
              style={{ opacity: disabled ? 0.45 : 1 }}
              onClick={() => { if (!disabled) onSelect(n); }}
              onDoubleClick={() => toggle(n.id)}
              draggable={!!onMove}
              onDragStart={(e) => { if (!onMove) return; e.dataTransfer.setData('text/container-id', n.id); e.dataTransfer.effectAllowed = 'move'; setDragging(n.id); }}
              onDragEnd={() => { setDragging(null); setDragOver(null); }}
              onDragOver={(e) => { if (!onMove || !dragging || dragging === n.id || n.path_ids.includes(dragging)) return; e.preventDefault(); setDragOver(n.id); }}
              onDragLeave={() => setDragOver((d) => (d === n.id ? null : d))}
              onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/container-id'); setDragOver(null); setDragging(null); if (id && id !== n.id && !n.path_ids.includes(id) && n.parent_id !== undefined) onMove?.(id, n.id); }}
              title={`${n.path}${n.content_hint ? ` — ${n.content_hint}` : ''}`}
            >
              <button type="button" className={`${s.toggle} ${leaf ? s.leaf : ''}`} onClick={(e) => { e.stopPropagation(); toggle(n.id); }} aria-label={open ? 'Collapse' : 'Expand'} tabIndex={-1}>
                {open ? '▼' : '▶'}
              </button>
              <span aria-hidden>{kindIcon(n.kind)}</span>
              <span className={s.name}>{n.name} {n.zone_code && <span className={s.kind}>{n.zone_code}</span>}</span>
              {showCounts && <span className={s.count} title={`${n.item_count ?? 0} items here, ${n.subtree_item_count} in subtree`}>{n.subtree_item_count || ''}</span>}
            </div>
            {!leaf && open && render(n.children, depth + 1)}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div>
      {onMove && allowRoot && (
        <div
          className={`${s.node} ${dragOver === '__root' ? s.over : ''}`}
          style={{ color: 'var(--fg-faint)', fontStyle: 'italic' }}
          onDragOver={(e) => { if (dragging) { e.preventDefault(); setDragOver('__root'); } }}
          onDragLeave={() => setDragOver((d) => (d === '__root' ? null : d))}
          onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/container-id'); setDragOver(null); if (id) onMove(id, null); }}
        >
          (top level — drop here to un-nest)
        </div>
      )}
      {render(nodes, 0)}
    </div>
  );
}
