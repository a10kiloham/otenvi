import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { createColumnHelper, flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type RowSelectionState, type SortingState } from '@tanstack/react-table';
import type { Item } from '@inventory/shared';
import { thumbUrl } from '../api';
import { fmtDate } from '../lib/format';
import { Crumbs, Thumb } from './Basics';
import { QtyControl } from './QtyControl';

const col = createColumnHelper<Item>();

/**
 * Sortable, selectable items grid (TanStack Table). Used for container contents; selection is controlled
 * so the parent can run bulk actions (print, move) on `selected`.
 */
export function ItemsGrid({ items, selected, onSelectedChange, showWhere }: { items: Item[]; selected: Set<string>; onSelectedChange: (s: Set<string>) => void; showWhere?: boolean }) {
  const nav = useNavigate();
  const [sorting, setSorting] = useState<SortingState>([]);
  const rowSelection = useMemo<RowSelectionState>(() => Object.fromEntries([...selected].map((id) => [id, true])), [selected]);
  const columns = useMemo(() => [
    col.display({ id: 'select', header: ({ table }) => <input type="checkbox" checked={table.getIsAllRowsSelected()} onChange={table.getToggleAllRowsSelectedHandler()} aria-label="Select all" />,
      cell: ({ row }) => <input type="checkbox" checked={row.getIsSelected()} onChange={row.getToggleSelectedHandler()} onClick={(e) => e.stopPropagation()} aria-label={`Select ${row.original.name}`} />, size: 28 }),
    col.display({ id: 'thumb', cell: ({ row }) => <Thumb src={thumbUrl(row.original, 64)} />, size: 44 }),
    col.accessor('primary_value', { header: 'Value', cell: (c) => <b className="nowrap">{c.getValue() ?? ''}</b> }),
    col.accessor('name', { header: 'Name', cell: (c) => <>{c.getValue()}{c.row.original.mpn && <div className="small faint mono">{c.row.original.mpn}</div>}</> }),
    col.accessor((r) => r.category_code ?? '', { id: 'cat', header: 'Cat', cell: (c) => <span className="code" title={c.row.original.category_path ?? ''}>{c.getValue() || '—'}</span> }),
    col.accessor((r) => r.package ?? '', { id: 'pkg', header: 'Pkg' }),
    col.accessor('quantity', { header: 'Qty', meta: { num: true }, cell: (c) => <QtyControl id={c.row.original.id} quantity={c.getValue()} /> }),
    ...(showWhere ? [col.accessor((r) => r.container_path ?? '', { id: 'where', header: 'Where', cell: (c) => (c.row.original.container_crumbs ? <Crumbs crumbs={c.row.original.container_crumbs.slice(-1)} short={false} /> : <span className="small muted">{c.getValue().split(' / ').pop()}</span>) })] : []),
    col.accessor((r) => r.label_printed_at ?? '', { id: 'label', header: 'Label', cell: (c) => (c.getValue() ? <span className="badge ok" title={fmtDate(c.getValue())}>printed</span> : <span className="badge warn">unprinted</span>) }),
  ], [showWhere]);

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
              <th key={h.id} className={(h.column.columnDef.meta as { num?: boolean } | undefined)?.num ? 'num' : ''} style={{ width: h.column.columnDef.size && h.column.columnDef.size < 100 ? h.column.columnDef.size : undefined, cursor: h.column.getCanSort() ? 'pointer' : undefined }}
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
              <td key={cell.id} className={(cell.column.columnDef.meta as { num?: boolean } | undefined)?.num ? 'num' : ''} onClick={cell.column.id === 'quantity' || cell.column.id === 'select' ? (e) => e.stopPropagation() : undefined}>
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
