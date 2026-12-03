import { z } from 'zod';

export interface ImportValidationIssue {
  row: number;
  field: string;
  message: string;
  severity: 'error' | 'duplicate';
}

export interface ImportResult<T> {
  validRecords: T[];
  issues: ImportValidationIssue[];
  totalRowsParsed: number;
  duplicateCount: number;
  invalidCount: number;
}

export function parseCsvText(csvText: string): { headers: string[]; rows: Record<string, string>[] } {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return { headers: [], rows: [] };
  }

  const splitCsvLine = (line: string): string[] => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  };

  const headers = splitCsvLine(lines[0]);
  const rows: Record<string, string>[] = [];

  for (let i = 1; i < lines.length; i++) {
    const values = splitCsvLine(lines[i]);
    const record: Record<string, string> = {};
    headers.forEach((header, idx) => {
      record[header] = values[idx] ?? '';
    });
    rows.push(record);
  }

  return { headers, rows };
}

export function sanitizeCsvCell(val: unknown): string {
  const raw = val === null || val === undefined ? '' : String(val);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (
    formulaSafe.includes(',') ||
    formulaSafe.includes('"') ||
    formulaSafe.includes('\n') ||
    formulaSafe.includes('\r')
  ) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

export function serializeToCsv<T extends object>(records: T[], columns?: (keyof T)[]): string {
  if (records.length === 0) return '';
  const keys = columns ?? (Object.keys(records[0]) as (keyof T)[]);
  const headerLine = keys.map((k) => sanitizeCsvCell(String(k))).join(',');
  const dataLines = records.map((row) => keys.map((k) => sanitizeCsvCell(row[k])).join(','));
  return [headerLine, ...dataLines].join('\n');
}

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export function validateImportFile(file: { name: string; size: number; type?: string }): {
  valid: boolean;
  format?: 'csv' | 'json';
  error?: string;
} {
  const lower = file.name.toLowerCase();
  const isCsv = lower.endsWith('.csv') || file.type === 'text/csv';
  const isJson = lower.endsWith('.json') || file.type === 'application/json';
  if (!isCsv && !isJson) {
    return {
      valid: false,
      error: 'Unsupported file format. Only .csv and .json institutional files are permitted.',
    };
  }
  if (file.size <= 0) {
    return {
      valid: false,
      error: 'Selected file is empty (0 bytes).',
    };
  }
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    return {
      valid: false,
      error: `File size exceeds maximum permitted limit (${Math.round(MAX_IMPORT_FILE_BYTES / (1024 * 1024))} MB).`,
    };
  }
  return { valid: true, format: isJson ? 'json' : 'csv' };
}

export function validateAndImportRecords<T>(
  rawRows: unknown[],
  schema: z.ZodType<T>,
  getUniqueKey: (item: T) => string,
  existingKeys: Set<string>
): ImportResult<T> {
  const validRecords: T[] = [];
  const issues: ImportValidationIssue[] = [];
  const seenKeys = new Set<string>(existingKeys);
  let duplicateCount = 0;
  let invalidCount = 0;

  rawRows.forEach((rawRow, index) => {
    const rowNum = index + 1;
    const parsed = schema.safeParse(rawRow);
    if (!parsed.success) {
      invalidCount++;
      for (const err of parsed.error.issues) {
        issues.push({
          row: rowNum,
          field: err.path.join('.') || 'record',
          message: err.message,
          severity: 'error',
        });
      }
      return;
    }

    const key = getUniqueKey(parsed.data);
    if (seenKeys.has(key)) {
      duplicateCount++;
      issues.push({
        row: rowNum,
        field: 'uniqueKey',
        message: `Duplicate identifier "${key}" already exists in dataset or import batch.`,
        severity: 'duplicate',
      });
      return;
    }

    seenKeys.add(key);
    validRecords.push(parsed.data);
  });

  return {
    validRecords,
    issues,
    totalRowsParsed: rawRows.length,
    duplicateCount,
    invalidCount,
  };
}

export function importFromText<T>(
  text: string,
  format: 'csv' | 'json',
  schema: z.ZodType<T>,
  getUniqueKey: (item: T) => string,
  existingKeys: Set<string>
): ImportResult<T> {
  if (format === 'json') {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(text);
    } catch {
      return {
        validRecords: [],
        issues: [{ row: 0, field: 'json', message: 'Invalid JSON syntax.', severity: 'error' }],
        totalRowsParsed: 0,
        duplicateCount: 0,
        invalidCount: 1,
      };
    }
    if (!Array.isArray(parsedJson)) {
      return {
        validRecords: [],
        issues: [{ row: 0, field: 'json', message: 'JSON root must be an array of records.', severity: 'error' }],
        totalRowsParsed: 0,
        duplicateCount: 0,
        invalidCount: 1,
      };
    }
    return validateAndImportRecords(parsedJson, schema, getUniqueKey, existingKeys);
  }

  const { rows } = parseCsvText(text);
  if (rows.length === 0) {
    return {
      validRecords: [],
      issues: [{ row: 0, field: 'csv', message: 'CSV contains no data rows.', severity: 'error' }],
      totalRowsParsed: 0,
      duplicateCount: 0,
      invalidCount: 1,
    };
  }
  return validateAndImportRecords(rows, schema, getUniqueKey, existingKeys);
}
