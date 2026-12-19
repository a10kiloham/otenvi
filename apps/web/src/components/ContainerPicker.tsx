import { useState } from 'react';
import { useContainerTree, flattenTree } from '../lib/queries';
import type { ContainerNode } from '../types';
import { ContainerTree, kindIcon } from './ContainerTree';
import { Modal, Spinner } from './Basics';

/** Modal tree picker. `onPick(null)` = unplaced when `allowNone`. */
export function ContainerPickerModal({ title = 'Choose a container', onPick, onClose, allowNone, disabledIds, currentId }: {
  title?: string; onPick: (id: string | null, node?: ContainerNode) => void; onClose: () => void; allowNone?: boolean; disabledIds?: Set<string>; currentId?: string | null;
}) {
  const tree = useContainerTree();
  const [filter, setFilter] = useState('');
  return (
    <Modal title={title} onClose={onClose} width={480}>
      <input autoFocus placeholder="Filter by name, code or zone…" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: '100%', marginBottom: 8 }} />
      {tree.isLoading && <Spinner />}
      {tree.error && <div className="error-box">{(tree.error as Error).message}</div>}
      {tree.data && (
        <div style={{ maxHeight: '50vh', overflowY: 'auto' }}>
          <ContainerTree nodes={tree.data} selectedId={currentId} onSelect={(n) => onPick(n.id, n)} filter={filter} disabledIds={disabledIds} defaultExpandDepth={2} />
        </div>
      )}
      <div className="row" style={{ justifyContent: 'space-between', marginTop: 10 }}>
        {allowNone ? <button onClick={() => onPick(null)}>No container (unplaced)</button> : <span />}
        <button onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}

/** Inline select of all containers (indented by depth) — handy in forms. */
export function ContainerSelect({ value, onChange, allowNone = true, noneLabel = '— none —', excludeIds, id, style }: {
  value: string | null | undefined; onChange: (id: string | null) => void; allowNone?: boolean; /** wording of the empty choice */ noneLabel?: string; excludeIds?: Set<string>; id?: string; style?: React.CSSProperties;
}) {
  const tree = useContainerTree();
  const flat = tree.data ? flattenTree(tree.data) : [];
  return (
    <select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} style={style}>
      {allowNone && <option value="">{noneLabel}</option>}
      {flat.filter((n) => !excludeIds?.has(n.id)).map((n) => (
        <option key={n.id} value={n.id}>{'  '.repeat(n.depth)}{kindIcon(n.kind)} {n.name} ({n.short_code})</option>
      ))}
    </select>
  );
}
