/* Adapted from BoardUI components/application/data-table/data-table.tsx.
 * MIT · Copyright (c) 2026 Mertcan Dundar Esmergul. Keeps the real toolbar,
 * React Aria table and TanStack sorting/pagination; removes all example data,
 * customer-specific filters, selection and fake write actions. */
'use client';

import { useState, type ReactNode } from 'react';
import { flexRender, getCoreRowModel, getPaginationRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState } from '@tanstack/react-table';
import { RiArrowDownSLine, RiArrowUpSLine, RiExpandUpDownLine } from '@remixicon/react';
import { Table, TableBody, TableCell, TableColumn, TableHeader, TableRow } from '../../base/table/table';
import { Pagination } from '../../base/pagination/pagination';
import { cx } from '../../utils/cx';

export function DataTable<T extends { id: string }>({ data, columns, title, summary, toolbar, footer, emptyLabel, pageSize = 6, className }: {
  data: T[];
  columns: ColumnDef<T>[];
  title: string;
  summary: string;
  toolbar?: ReactNode;
  footer: ReactNode;
  emptyLabel: string;
  pageSize?: number;
  className?: string;
}) {
  'use no memo'; // TanStack exposes mutable controller functions; keep this boundary explicit.
  const [sorting, setSorting] = useState<SortingState>([]);
  // eslint-disable-next-line react-hooks/incompatible-library -- The controller stays inside this explicitly unmemoized component.
  const table = useReactTable({ data, columns, state: { sorting }, onSortingChange: setSorting,
    getRowId: (row) => row.id, getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(), initialState: { pagination: { pageIndex: 0, pageSize } } });
  return <section aria-label={title} className={cx('flex w-full min-w-0 flex-col rounded-2xl border border-border-table pt-2', className)}>
    <div className="flex w-full flex-col items-start gap-3 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex shrink-0 flex-col gap-0.5"><h3 className="text-body-medium text-text-primary">{title}</h3><p className="text-caption-1-regular text-text-tertiary">{summary}</p></div>
      {toolbar && <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto sm:justify-end">{toolbar}</div>}
    </div>
    <div className="mt-2">
      <Table aria-label={title} selectionMode="none" className="min-w-[660px]">
        <TableHeader>{table.getHeaderGroups()[0].headers.map((header, index) => {
          const sort = header.column.getIsSorted();
          const Icon = sort === 'asc' ? RiArrowUpSLine : sort === 'desc' ? RiArrowDownSLine : RiExpandUpDownLine;
          const label = flexRender(header.column.columnDef.header, header.getContext());
          return <TableColumn key={header.id} id={header.id} isRowHeader={index === 0} aria-sort={sort ? sort === 'asc' ? 'ascending' : 'descending' : undefined}>
            {header.column.getCanSort() ? <button type="button" onClick={header.column.getToggleSortingHandler()}
              className="flex cursor-pointer items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring">{label}<Icon className="size-3.5" aria-hidden /></button> : label}
          </TableColumn>;
        })}</TableHeader>
        <TableBody renderEmptyState={() => <p className="flex min-h-32 items-center justify-center px-4 text-body-regular text-text-tertiary">{emptyLabel}</p>}>
          {table.getRowModel().rows.map((row) => <TableRow key={row.id} id={row.id} className="h-[60px] hover:bg-background-secondary-default">
            {row.getVisibleCells().map((cell) => <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>)}
          </TableRow>)}
        </TableBody>
      </Table>
    </div>
    <div className="flex flex-col gap-3 border-t border-separator-border px-3 py-3 text-caption-1-regular text-text-tertiary">
      <p>{footer}</p>
      {table.getPageCount() > 1 && <Pagination page={table.getState().pagination.pageIndex + 1} totalPages={table.getPageCount()}
        onChange={(page) => table.setPageIndex(page - 1)} aria-label={title + '已载入记录分页'} previousLabel="上一页" nextLabel="下一页" />}
    </div>
  </section>;
}
