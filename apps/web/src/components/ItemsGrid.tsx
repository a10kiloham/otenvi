import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { createColumnHelper, flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type RowSelectionState, type SortingState } from '@tanstack/react-table';
import type { Item } from '@inventory/shared';
import { thumbUrl } from '../api';
import { fmtDate } from '../lib/format';
import { Crumbs, Thumb } from './Basics';
import { QtyCell } from './QtyControl';

const col = createColumnHelper<Item>();
/** `num`: a column of numbers, right-aligned; `wide`: a column left out on a phone-width page. */
const cls = (meta: unknown): string => { const m = meta as { num?: boolean; wide?: boolean } | undefined; return `${m?.num ? 'num' : ''} ${m?.wide ? 'wide-only' : ''}`; };

/**
 * Sortable, selectable items grid (TanStack Table). Used for container contents; selection is controlled
 * so the parent can run bulk actions (print, move) on `selected`.
 *
 * Only columns with something in them are drawn: no picture column when no item has a picture, no
 * value column when every name already says the value, no package column when none has one, and the
 * label column only when single items get labels (`showLabel`).
 */
export function ItemsGrid({ items, selected, onSelectedChange, showWhere, showLabel }: { items: Item[]; selected: Set<string>; onSelectedChange: (s: Set<string>) => void; showWhere?: boolean; showLabel?: boolean }) {
  const nav = useNavigate();
  const [sorting, setSorting] = useState<SortingState>([]);
  const rowSelection = useMemo<RowSelectionState>(() => Object.fromEntries([...selected].map((id) => [id, true])), [selected]);
  const has = useMemo(() => ({
    thumb: items.some((r) => !!thumbUrl(r, 64)),
    value: items.some((r) => r.primary_value && !r.name.toLowerCase().includes(r.primary_value.toLowerCase())),
    pkg: items.some((r) => !!r.package),
  }), [items]);
  const columns = useMemo(() => [
    col.display({ id: 'select', header: ({ table }) => <input type="checkbox" checked={table.getIsAllRowsSelected()} onChange={table.getToggleAllRowsSelectedHandler()} aria-label="Select all" />,
      cell: ({ row }) => <input type="checkbox" checked={row.getIsSelected()} onChange={row.getToggleSelectedHandler()} onClick={(e) => e.stopPropagation()} aria-label={`Select ${row.original.name}`} />, size: 28 }),
    ...(has.thumb ? [col.display({ id: 'thumb', cell: ({ row }) => (thumbUrl(row.original, 64) ? <Thumb src={thumbUrl(row.original, 64)} /> : null), size: 44 })] : []),
    ...(has.value ? [col.accessor('primary_value', { header: 'Value', cell: (c) => <b className="nowrap">{c.getValue() ?? ''}</b> })] : []),
    col.accessor('name', { header: 'Name', cell: (c) => <>{c.getValue()}{c.row.original.mpn && <div className="small faint mono">{c.row.original.mpn}</div>}</> }),
    col.accessor((r) => r.category_path?.split(' / ').pop() ?? '', { id: 'cat', header: 'Category', meta: { wide: true }, cell: (c) => <span className="muted" title={c.row.original.category_path ?? ''}>{c.getValue()}</span> }),
    ...(has.pkg ? [col.accessor((r) => r.package ?? '', { id: 'pkg', header: 'Package', meta: { wide: true } })] : []),
    col.accessor('quantity', { header: 'Qty', meta: { num: true }, cell: (c) => <QtyCell id={c.row.original.id} quantity={c.getValue()} unit={c.row.original.quantity_unit !== 'pcs' ? c.row.original.quantity_unit : undefined} /> }),
    ...(showWhere ? [col.accessor((r) => r.container_path ?? '', { id: 'where', header: 'Where', meta: { wide: true }, cell: (c) => (c.row.original.container_crumbs ? <Crumbs crumbs={c.row.original.container_crumbs.slice(-1)} code="last" /> : <span className="small muted">{c.getValue().split(' / ').pop()}</span>) })] : []),
    ...(showLabel ? [col.accessor((r) => r.label_printed_at ?? '', { id: 'label', header: 'Label', meta: { wide: true }, cell: (c) => (c.getValue() ? <span className="small muted" title={fmtDate(c.getValue())}>printed</span> : <span className="badge warn">not printed</span>) })] : []),
  ], [showWhere, showLabel, has]);

  const table = useReactTable({
    data: items, columns, state: { sorting, rowSelection }, onSortingChange: setSorting,
    onRowSelectionChange: (u) => { const next = typeof u === 'function' ? u(rowSelection) : u; onSelectedChange(new Set(Object.keys(next).filter((k) => next[k]))); },
    getRowId: (r) => r.id, enableRowSelection: true, getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(),
  });

  return (
    <table className="grid">
      <thead>
        {table.getHeaderGroups().map((hg) => (
          <tr key={hg.id}>
            {hg.headers.map((h) => (
              <th key={h.id} className={cls(h.column.columnDef.meta)} style={{ width: h.column.columnDef.size && h.column.columnDef.size < 100 ? h.column.columnDef.size : undefined, cursor: h.column.getCanSort() ? 'pointer' : undefined }}
                onClick={h.column.getToggleSortingHandler()} aria-sort={h.column.getIsSorted() === 'asc' ? 'ascending' : h.column.getIsSorted() === 'desc' ? 'descending' : undefined}>
                {h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}{{ asc: ' ▲', desc: ' ▼' }[h.column.getIsSorted() as string] ?? ''}
              </th>
            ))}
          </tr>
        ))}
      </thead>
      <tbody>
        {table.getRowModel().rows.map((row) => (
          <tr key={row.id} className={row.getIsSelected() ? 'selected' : ''} onClick={() => nav(`/items/${row.original.id}`)} style={{ cursor: 'pointer' }}>
            {row.getVisibleCells().map((cell) => (
              <td key={cell.id} className={cls(cell.column.columnDef.meta)} onClick={cell.column.id === 'quantity' || cell.column.id === 'select' ? (e) => e.stopPropagation() : undefined}>
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
