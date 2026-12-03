import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { EmptyState } from '../feedback/States';
import { DataToolbar } from './DataToolbar';
import { Pagination } from './Pagination';

export interface ColumnDef<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
}

export interface DataTableProps<T> {
  data: T[];
  columns: ColumnDef<T>[];
  getRowId: (row: T) => string;
  searchPlaceholder?: string;
  searchPredicate?: (row: T, query: string) => boolean;
  pageSize?: number;
  toolbarExtra?: React.ReactNode;
  emptyTitle?: string;
  emptyDescription?: string;
  selectable?: boolean;
  selectedIds?: string[];
  onSelectionChange?: (ids: string[]) => void;
  bulkActions?: React.ReactNode;
  onRowClick?: (row: T) => void;
}

export function DataTable<T>({
  data,
  columns,
  getRowId,
  searchPlaceholder = 'Filter table records...',
  searchPredicate,
  pageSize: initialPageSize = 12,
  toolbarExtra,
  emptyTitle = 'No matching records',
  emptyDescription = 'Adjust your search query or filters to inspect records.',
  selectable = false,
  selectedIds = [],
  onSelectionChange,
  bulkActions,
  onRowClick,
}: DataTableProps<T>) {
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !searchPredicate) return data;
    return data.filter((row) => searchPredicate(row, q));
  }, [data, query, searchPredicate]);

  const sorted = useMemo(() => {
    if (!sortKey) return filtered;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return filtered;
    const fn = col.sortValue;
    return [...filtered].sort((a, b) => {
      const av = fn(a);
      const bv = fn(b);
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
  }, [filtered, sortKey, sortDir, columns]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = sorted.slice((safePage - 1) * pageSize, safePage * pageSize);

  const pageItemIds = pageItems.map(getRowId);
  const allPageSelected =
    selectable && pageItemIds.length > 0 && pageItemIds.every((id) => selectedSet.has(id));

  const toggleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(1);
  };

  const toggleAllOnPage = () => {
    if (!onSelectionChange) return;
    if (allPageSelected) {
      const pageSet = new Set(pageItemIds);
      onSelectionChange(selectedIds.filter((id) => !pageSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...pageItemIds]);
      onSelectionChange(Array.from(merged));
    }
  };

  const toggleRow = (id: string) => {
    if (!onSelectionChange) return;
    if (selectedSet.has(id)) {
      onSelectionChange(selectedIds.filter((existing) => existing !== id));
    } else {
      onSelectionChange([...selectedIds, id]);
    }
  };

  return (
    <div className="space-y-3">
      {(searchPredicate || toolbarExtra || (selectable && selectedIds.length > 0)) && (
        <DataToolbar
          searchQuery={query}
          onSearchChange={(q) => {
            setQuery(q);
            setPage(1);
          }}
          searchPlaceholder={searchPlaceholder}
          filters={toolbarExtra}
          selectedCount={selectable ? selectedIds.length : 0}
          bulkActions={bulkActions}
          onClearSelection={
            onSelectionChange ? () => onSelectionChange([]) : undefined
          }
        />
      )}

      {pageItems.length === 0 ? (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      ) : (
        <div className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F4F6F9] border-b border-[#E2E8F0]">
                  {selectable && (
                    <th scope="col" className="w-10 px-4 py-2.5">
                      <input
                        type="checkbox"
                        checked={allPageSelected}
                        onChange={toggleAllOnPage}
                        aria-label="Select all records on current page"
                        className="accent-[#0B2545] w-3.5 h-3.5 cursor-pointer"
                      />
                    </th>
                  )}
                  {columns.map((col) => (
                    <th
                      key={col.key}
                      scope="col"
                      className={`px-4 py-2.5 text-xs font-semibold text-[#0B2545] whitespace-nowrap ${
                        col.align === 'right' ? 'text-right' : 'text-left'
                      }`}
                    >
                      {col.sortable && col.sortValue ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(col.key)}
                          className="inline-flex items-center gap-1 hover:text-[#13315C] cursor-pointer"
                        >
                          <span>{col.header}</span>
                          {sortKey === col.key &&
                            (sortDir === 'asc' ? (
                              <ArrowUp className="w-3 h-3" aria-hidden="true" />
                            ) : (
                              <ArrowDown className="w-3 h-3" aria-hidden="true" />
                            ))}
                        </button>
                      ) : (
                        col.header
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-sm">
                {pageItems.map((row) => {
                  const rowId = getRowId(row);
                  const isSelected = selectable && selectedSet.has(rowId);
                  return (
                    <tr
                      key={rowId}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      className={`transition-colors ${
                        isSelected ? 'bg-[#13315C]/5' : 'hover:bg-[#F4F6F9]/60'
                      } ${onRowClick ? 'cursor-pointer' : ''}`}
                    >
                      {selectable && (
                        <td
                          className="w-10 px-4 py-2.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleRow(rowId)}
                            aria-label={`Select record ${rowId}`}
                            className="accent-[#0B2545] w-3.5 h-3.5 cursor-pointer"
                          />
                        </td>
                      )}
                      {columns.map((col) => (
                        <td
                          key={col.key}
                          className={`px-4 py-2.5 text-[#0B2545] ${
                            col.align === 'right' ? 'text-right tabular-nums' : 'text-left'
                          }`}
                        >
                          {col.render(row)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={safePage}
            pageSize={pageSize}
            totalItems={sorted.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </div>
      )}
    </div>
  );
}
