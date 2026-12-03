import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { importFromText, parseCsvText, serializeToCsv } from './csvJsonIO';

const studentImportSchema = z.object({
  rollNumber: z.string().min(3),
  name: z.string().min(2),
  departmentCode: z.string().min(2),
});

test('CSV serialization and parsing round-trips quoted fields cleanly', () => {
  const records = [
    { rollNumber: 'CSE24B001', name: 'Aarav, Sharma', departmentCode: 'CSE' },
    { rollNumber: 'ECE24B002', name: 'Aditi Patel', departmentCode: 'ECE' },
  ];
  const csv = serializeToCsv(records);
  const parsed = parseCsvText(csv);
  assert.equal(parsed.headers.length, 3);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].name, 'Aarav, Sharma');
});

test('importFromText detects schema errors and duplicate keys accurately', () => {
  const csvInput = [
    'rollNumber,name,departmentCode',
    'CSE24B001,Aarav Sharma,CSE',
    'CSE24B001,Duplicate Student,CSE',
    'X,Bad Row,C',
    'ME24B010,Meera Nair,ME',
  ].join('\n');

  const result = importFromText(
    csvInput,
    'csv',
    studentImportSchema,
    (r) => r.rollNumber,
    new Set(['EE24B099'])
  );

  assert.equal(result.totalRowsParsed, 4);
  assert.equal(result.validRecords.length, 2);
  assert.equal(result.duplicateCount, 1);
  assert.equal(result.invalidCount, 1);
  assert.equal(result.issues.length >= 2, true);
});
