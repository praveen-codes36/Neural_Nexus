import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, FileSpreadsheet, Upload, X } from 'lucide-react';
import type { z } from 'zod';
import { importFromText, type ImportResult } from '../../utils/csvJsonIO';
import { Button } from '../ui/Button';

interface ImportExportModalProps<T> {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  sampleCsv: string;
  schema: z.ZodType<T>;
  getUniqueKey: (item: T) => string;
  existingKeys: Set<string>;
  onCommit: (records: T[]) => void;
}

export function ImportExportModal<T>({
  isOpen,
  onClose,
  title,
  sampleCsv,
  schema,
  getUniqueKey,
  existingKeys,
  onCommit,
}: ImportExportModalProps<T>) {
  const [format, setFormat] = useState<'csv' | 'json'>('csv');
  const [rawText, setRawText] = useState(sampleCsv);
  const [preview, setPreview] = useState<ImportResult<T> | null>(null);

  if (!isOpen) return null;

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const detectedFormat = file.name.toLowerCase().endsWith('.json') ? 'json' : 'csv';
    setFormat(detectedFormat);
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '');
      setRawText(content);
      setPreview(importFromText(content, detectedFormat, schema, getUniqueKey, existingKeys));
    };
    reader.readAsText(file);
  };

  const handleValidate = () => {
    const result = importFromText(rawText, format, schema, getUniqueKey, existingKeys);
    setPreview(result);
  };

  const handleCommit = () => {
    if (!preview || preview.validRecords.length === 0) return;
    onCommit(preview.validRecords);
    setPreview(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="bg-white border border-[#E2E8F0] rounded-lg max-w-2xl w-full p-6 shadow-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#E2E8F0]">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-[#13315C]" aria-hidden="true" />
            <h2 id="import-modal-title" className="text-base font-semibold text-[#0B2545]">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="p-1 text-[#64748B] hover:text-[#0B2545] rounded cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#F4F6F9] rounded-md border border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => {
                  setFormat('csv');
                  setPreview(null);
                }}
                className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                  format === 'csv' ? 'bg-white text-[#0B2545] shadow-xs' : 'text-[#64748B]'
                }`}
              >
                CSV Input
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormat('json');
                  setPreview(null);
                }}
                className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                  format === 'json' ? 'bg-white text-[#0B2545] shadow-xs' : 'text-[#64748B]'
                }`}
              >
                JSON Input
              </button>
            </div>

            <label className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium border border-[#E2E8F0] rounded-md bg-white hover:bg-[#F4F6F9] cursor-pointer text-[#0B2545]">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Upload .csv / .json file</span>
              <input type="file" accept=".csv,.json,text/csv,application/json" onChange={handleFileUpload} className="sr-only" />
            </label>
          </div>

          <div>
            <label htmlFor="import-payload-textarea" className="block text-xs font-semibold text-[#0B2545] mb-1">
              Paste {format.toUpperCase()} records (validated with Zod schema & duplicate detection)
            </label>
            <textarea
              id="import-payload-textarea"
              rows={7}
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                setPreview(null);
              }}
              className="w-full p-3 text-xs font-mono bg-[#F4F6F9] border border-[#E2E8F0] rounded-md text-[#0B2545] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#13315C]"
            />
          </div>

          {preview && (
            <div className="border border-[#E2E8F0] rounded-md p-4 bg-[#F4F6F9]/50 space-y-2">
              <div className="flex flex-wrap items-center gap-4 text-xs font-medium tabular-nums">
                <span className="text-[#0B2545]">Parsed: {preview.totalRowsParsed}</span>
                <span className="text-[#2E8B57] inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Valid new: {preview.validRecords.length}
                </span>
                <span className="text-[#F28C28]">Duplicates: {preview.duplicateCount}</span>
                <span className="text-[#C0392B]">Schema errors: {preview.invalidCount}</span>
              </div>

              {preview.issues.length > 0 && (
                <ul className="max-h-36 overflow-y-auto divide-y divide-[#E2E8F0] bg-white border border-[#E2E8F0] rounded text-xs">
                  {preview.issues.slice(0, 20).map((issue, i) => (
                    <li key={i} className="px-3 py-1.5 flex items-start gap-2">
                      <AlertCircle
                        className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                          issue.severity === 'duplicate' ? 'text-[#F28C28]' : 'text-[#C0392B]'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="text-[#0B2545]">
                        Row {issue.row} ({issue.field}): {issue.message}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 mt-6 pt-4 border-t border-[#E2E8F0]">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="outline" onClick={handleValidate}>
            Validate & Check Duplicates
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={!preview || preview.validRecords.length === 0}
            onClick={handleCommit}
          >
            Import {preview ? preview.validRecords.length : 0} Valid Record(s)
          </Button>
        </div>
      </div>
    </div>
  );
}
