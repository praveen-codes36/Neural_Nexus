import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, FileJson, FileSpreadsheet } from 'lucide-react';
import { Button } from '../ui/Button';

export interface ExportMenuProps {
  onExportCsv: () => void;
  onExportJson?: () => void;
  label?: string;
  disabled?: boolean;
}

export function ExportMenu({
  onExportCsv,
  onExportJson,
  label = 'Export',
  disabled = false,
}: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  if (!onExportJson) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={onExportCsv} disabled={disabled}>
        <Download className="w-3.5 h-3.5" aria-hidden="true" />
        <span>{label} CSV</span>
      </Button>
    );
  }

  return (
    <div className="relative" ref={containerRef}>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
      >
        <Download className="w-3.5 h-3.5" aria-hidden="true" />
        <span>{label}</span>
        <ChevronDown className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
      </Button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-1.5 w-44 bg-white border border-[#E2E8F0] rounded-md shadow-lg py-1 z-30"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onExportCsv();
              setOpen(false);
            }}
            className="w-full px-3 py-2 text-left text-xs text-[#0B2545] hover:bg-[#F4F6F9] flex items-center gap-2 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#2E8B57]" aria-hidden="true" />
            <span>Export as CSV</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onExportJson();
              setOpen(false);
            }}
            className="w-full px-3 py-2 text-left text-xs text-[#0B2545] hover:bg-[#F4F6F9] flex items-center gap-2 cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5 text-[#13315C]" aria-hidden="true" />
            <span>Export as JSON</span>
          </button>
        </div>
      )}
    </div>
  );
}
