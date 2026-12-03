import { RotateCcw } from 'lucide-react';

export interface FilterSelectOption {
  label: string;
  value: string;
}

export interface FilterConfig {
  id: string;
  label: string;
  value: string;
  options: FilterSelectOption[];
  onChange: (value: string) => void;
}

export interface FilterPanelProps {
  filters: FilterConfig[];
  onReset?: () => void;
}

export function FilterPanel({ filters, onReset }: FilterPanelProps) {
  const hasActiveFilter = filters.some((f) => f.value !== 'all' && f.value !== '');

  return (
    <div className="flex flex-wrap items-center gap-2">
      {filters.map((filter) => (
        <select
          key={filter.id}
          aria-label={filter.label}
          value={filter.value}
          onChange={(e) => filter.onChange(e.target.value)}
          className="px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#13315C]"
        >
          {filter.options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      ))}
      {onReset && hasActiveFilter && (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1 px-2.5 py-2 text-xs text-[#64748B] hover:text-[#0B2545] border border-[#E2E8F0] bg-white rounded-md cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" aria-hidden="true" />
          <span>Reset</span>
        </button>
      )}
    </div>
  );
}
