import React from 'react';
import { Search, X } from 'lucide-react';

export interface DataToolbarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  searchPlaceholder?: string;
  filters?: React.ReactNode;
  actions?: React.ReactNode;
  selectedCount?: number;
  bulkActions?: React.ReactNode;
  onClearSelection?: () => void;
}

export function DataToolbar({
  searchQuery,
  onSearchChange,
  searchPlaceholder = 'Search records...',
  filters,
  actions,
  selectedCount = 0,
  bulkActions,
  onClearSelection,
}: DataToolbarProps) {
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search
              className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              aria-label={searchPlaceholder}
              placeholder={searchPlaceholder}
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#E2E8F0] rounded-md text-[#0B2545] placeholder:text-[#64748B]/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#13315C]"
            />
          </div>
          {filters}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>

      {selectedCount > 0 && (
        <div
          role="region"
          aria-label="Bulk selection actions"
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-[#0B2545] text-white rounded-md text-xs"
        >
          <div className="flex items-center gap-3">
            <span className="font-semibold tabular-nums">{selectedCount} record(s) selected</span>
            {onClearSelection && (
              <button
                type="button"
                onClick={onClearSelection}
                className="inline-flex items-center gap-1 text-slate-300 hover:text-white underline cursor-pointer"
              >
                <X className="w-3 h-3" aria-hidden="true" />
                <span>Clear selection</span>
              </button>
            )}
          </div>
          {bulkActions && <div className="flex flex-wrap items-center gap-2">{bulkActions}</div>}
        </div>
      )}
    </div>
  );
}
