import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { ErrorBanner } from '../feedback/States';
import { apiClient, type ImportJobResponse } from '../../services/apiClient';
import { useActivityStore } from '../../store/useActivityStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useUiStore } from '../../store/useUiStore';
import type {
  Course,
  Department,
  Faculty,
  Registration,
  Student,
} from '../../types/domain';
import { parseCsvText } from '../../utils/csvJsonIO';
import { downloadTextFile } from '../../utils/downloadFile';
import {
  autoMapHeaders,
  buildImportErrorReportCsv,
  IMPORT_ENTITY_FIELDS,
  validateMappedImportRows,
  type ImportEntityType,
  type WizardValidationResult,
} from '../../utils/institutionalDataLogic';

export interface ImportWizardProps {
  isOpen: boolean;
  onClose: () => void;
  defaultEntity?: ImportEntityType;
}

const STEP_LABELS = [
  '1. Entity',
  '2. Upload',
  '3. Preview',
  '4. Map Columns',
  '5. Validate',
  '6. Duplicates',
  '7. Row Errors',
  '8. Confirm',
  '9. Summary',
] as const;

const SAMPLE_DATA: Record<ImportEntityType, string> = {
  departments: `dept_code,dept_name,block,hod,status
AI,Artificial Intelligence & Data Science,Academic Block D,Prof. K. Subramanian,active
CSE,Computer Science Duplicate,Block A,Prof. X. Test,active`,
  students: `roll_no,full_name,email,dept,sem,status,accessibility
CSE26B910,Meenakshi Nair,meenakshi910@sample.edu.in,CSE,SEM1,active,none
ECE26B911,Rohan Kulkarni,,ECE,SEM3,active,wheelchair-ground-floor
BAD01,Invalid Reference Student,bad@sample.edu.in,UNKNOWN_DEPT,SEM1,active,none
CSE26B001,Duplicate Existing Student,dup@sample.edu.in,CSE,SEM1,active,none`,
  courses: `course_code,course_title,dept,sem,credits,duration,type,category
CSE795,Zero Knowledge Cryptography,CSE,SEM7,3,180,theory,Elective
ECE792,Photonic Integrated Circuits,ECE,SEM7,4,180,theory,Core`,
  registrations: `roll_no,course_code,semester,reg_type,verified
CSE26B001,CSE713,SEM1,regular,true
CSE26B002,UNKNOWN_COURSE,SEM1,regular,true`,
  faculty: `emp_code,full_name,email,dept,designation,max_duties
FAC-CSE-88,Dr. Nandini Krishnan,nandini88@sample.edu.in,CSE,Associate Professor,6`,
};

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  const firstNonWhitespace = text.trimStart()[0];
  if (firstNonWhitespace && '=+-@\t\r'.includes(firstNonWhitespace)) {
    throw new Error('Rows containing spreadsheet formulas cannot be sent for import.');
  }
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function buildBackendImportCsv(
  entity: ImportEntityType,
  rawRows: Record<string, unknown>[],
  columnMap: Record<string, string>,
  departments: Department[],
  semesters: Array<{ id: string; code: string }>,
  students: Student[],
  courses: Course[]
): string {
  const pick = (row: Record<string, unknown>, key: string) => {
    const column = columnMap[key];
    return column ? String(row[column] ?? '').trim() : '';
  };
  const departmentCode = (value: string) =>
    departments.find((department) =>
      department.id.toLowerCase() === value.toLowerCase()
      || department.code.toLowerCase() === value.toLowerCase()
    )?.code ?? value;
  const semesterCode = (value: string) =>
    semesters.find((semester) =>
      semester.id.toLowerCase() === value.toLowerCase()
      || semester.code.toLowerCase() === value.toLowerCase()
    )?.code ?? value;
  let headers: string[];
  let rows: Array<Record<string, unknown>>;

  if (entity === 'students') {
    headers = [
      'roll_number',
      'full_name',
      'department_code',
      'semester_code',
      'is_pwd',
      'requires_ground_floor',
      'requires_sick_room',
    ];
    rows = rawRows.map((row) => {
      const need = pick(row, 'accessibilityNeed').toLowerCase();
      return {
        roll_number: pick(row, 'rollNumber'),
        full_name: pick(row, 'name'),
        department_code: departmentCode(pick(row, 'department')),
        semester_code: semesterCode(pick(row, 'semester')),
        is_pwd: need !== '' && need !== 'none',
        requires_ground_floor: need === 'wheelchair-ground-floor',
        requires_sick_room: need === 'medical-isolation',
      };
    });
  } else if (entity === 'courses') {
    headers = [
      'code',
      'title',
      'department_code',
      'semester_code',
      'exam_duration_minutes',
      'is_exam_required',
    ];
    rows = rawRows.map((row) => {
      return {
        code: pick(row, 'code'),
        title: pick(row, 'title'),
        department_code: departmentCode(pick(row, 'department')),
        semester_code: semesterCode(pick(row, 'semester')),
        exam_duration_minutes: pick(row, 'durationMinutes') || 180,
        is_exam_required: true,
      };
    });
  } else if (entity === 'registrations') {
    headers = ['roll_number', 'course_code', 'semester_code', 'is_eligible'];
    rows = rawRows.map((row) => {
      const studentValue = pick(row, 'student');
      const courseValue = pick(row, 'course');
      const student = students.find((item) =>
        item.id.toLowerCase() === studentValue.toLowerCase()
        || item.rollNumber.toLowerCase() === studentValue.toLowerCase()
      );
      const course = courses.find((item) =>
        item.id.toLowerCase() === courseValue.toLowerCase()
        || item.code.toLowerCase() === courseValue.toLowerCase()
      );
      const semesterValue = pick(row, 'semester')
        || semesters.find((semester) => semester.id === student?.semesterId)?.code
        || '';
      if (!semesterValue) {
        throw new Error('Registration imports need a semester code column unless the student exists in the local reference data.');
      }
      return {
        roll_number: student?.rollNumber ?? studentValue,
        course_code: course?.code ?? courseValue,
        semester_code: semesterCode(semesterValue),
        is_eligible: true,
      };
    });
  } else {
    throw new Error(
      'The backend import endpoint currently supports students, courses, registrations, and rooms. This wizard does not yet support backend imports for departments or faculty.'
    );
  }

  return [
    headers.map(csvCell).join(','),
    ...rows.map((row) => headers.map((header) => csvCell(row[header])).join(',')),
  ].join('\n');
}

export function ImportWizard({
  isOpen,
  onClose,
  defaultEntity = 'students',
}: ImportWizardProps) {
  const { departments, semesters, institution, addDepartmentsBatch } = useInstitutionalStore();
  const {
    students,
    courses,
    registrations,
    faculty,
    rooms,
    addStudentsBatch,
    addCoursesBatch,
    addRegistrationsBatch,
    addFacultyBatch,
  } = useResourceStore();
  const user = useAuthStore((s) => s.user);
  const dataMode = useAuthStore((s) => s.dataMode);
  const { recordActivity, ensureBaselineCaptured } = useActivityStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const [step, setStep] = useState<number>(1);
  const [entity, setEntity] = useState<ImportEntityType>(defaultEntity);
  const [format, setFormat] = useState<'csv' | 'json'>('csv');
  const [rawText, setRawText] = useState<string>('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, unknown>[]>([]);
  const [columnMap, setColumnMap] = useState<Record<string, string>>({});
  const [validation, setValidation] = useState<WizardValidationResult | null>(null);
  const [issueFilter, setIssueFilter] = useState<'all' | 'error' | 'reference' | 'duplicate'>('all');
  const [commitError, setCommitError] = useState<string | null>(null);
  const [isCommitting, setIsCommitting] = useState(false);
  const [summary, setSummary] = useState<{
    committed: number;
    skipped: number;
    timestamp: string;
    entity: ImportEntityType;
    status?: string;
    errors?: Array<Record<string, unknown>>;
  } | null>(null);

  const resetForEntity = (nextEntity: ImportEntityType) => {
    setEntity(nextEntity);
    setRawText('');
    setParseError(null);
    setHeaders([]);
    setRawRows([]);
    setColumnMap({});
    setValidation(null);
    setCommitError(null);
    setSummary(null);
  };

  const handleClose = () => {
    setStep(1);
    setParseError(null);
    setCommitError(null);
    onClose();
  };

  const parseUploadedContent = (text: string, fmt: 'csv' | 'json') => {
    setParseError(null);
    const trimmed = text.trim();
    if (!trimmed) {
      setParseError('Provide CSV or JSON data before proceeding.');
      return false;
    }

    if (fmt === 'json') {
      try {
        const parsed = JSON.parse(trimmed);
        if (!Array.isArray(parsed) || parsed.length === 0) {
          setParseError('JSON input must be a non-empty array of objects.');
          return false;
        }
        const firstObj = parsed[0] as Record<string, unknown>;
        const cols = Array.from(
          new Set(parsed.flatMap((row) => Object.keys((row as Record<string, unknown>) ?? {})))
        );
        if (!firstObj || cols.length === 0) {
          setParseError('JSON records contain no readable keys.');
          return false;
        }
        setHeaders(cols);
        setRawRows(parsed as Record<string, unknown>[]);
        setColumnMap(autoMapHeaders(cols, entity));
        return true;
      } catch {
        setParseError('Invalid JSON syntax. Verify brackets, quotes, and commas.');
        return false;
      }
    }

    const { headers: csvHeaders, rows: csvRows } = parseCsvText(trimmed);
    if (csvHeaders.length === 0 || csvRows.length === 0) {
      setParseError('CSV requires a header row and at least one data row.');
      return false;
    }
    setHeaders(csvHeaders);
    setRawRows(csvRows);
    setColumnMap(autoMapHeaders(csvHeaders, entity));
    return true;
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const detectedFormat: 'csv' | 'json' = file.name.toLowerCase().endsWith('.json')
      ? 'json'
      : 'csv';
    setFormat(detectedFormat);
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setRawText(content);
      setParseError(null);
    };
    reader.readAsText(file);
  };

  const runValidation = () => {
    const res = validateMappedImportRows({
      entity,
      rawRows,
      columnMap,
      context: {
        departments,
        semesters,
        students,
        courses,
        registrations,
        faculty,
      },
    });
    setValidation(res);
    return res;
  };

  const missingRequiredMappings = useMemo(() => {
    const fields = IMPORT_ENTITY_FIELDS[entity];
    return fields.filter((f) => f.required && !columnMap[f.key]);
  }, [entity, columnMap]);

  const filteredIssues = useMemo(() => {
    if (!validation) return [];
    if (issueFilter === 'all') return validation.issues;
    return validation.issues.filter((iss) => iss.severity === issueFilter);
  }, [validation, issueFilter]);

  const handleCommit = async () => {
    if (
      !validation ||
      rawRows.length === 0 ||
      (dataMode === 'development-seed' && validation.validRecords.length === 0)
    ) return;
    setCommitError(null);
    setIsCommitting(true);

    try {
      let job: ImportJobResponse | null = null;
      if (dataMode === 'live-api') {
        const csv = buildBackendImportCsv(
          entity,
          rawRows,
          columnMap,
          departments,
          semesters,
          students,
          courses
        );
        job = await apiClient.uploadImportFile(
          entity,
          new File([csv], `${entity}-import.csv`, { type: 'text/csv' })
        );
      } else {
        await apiClient.bulkImportEntity(entity, validation.validRecords);
      }

      let committedCount = job?.imported_rows ?? validation.validRecords.length;
      if (dataMode === 'development-seed') {
        ensureBaselineCaptured({
          studentCount: students.length,
          courseCount: courses.length,
          roomCount: rooms.length,
          availableFacultyCount: faculty.filter((f) => f.available).length,
        });

        const now = Date.now();
        if (entity === 'departments') {
        const mapped: Department[] = validation.validRecords.map((r, i) => ({
          id: `dept-imp-${now}-${i}`,
          code: String(r.code),
          name: String(r.name),
          institutionId: institution.id,
          buildingBlock: String(r.buildingBlock),
          headOfDepartment: String(r.headOfDepartment),
          status: (r.status as 'active' | 'archived') ?? 'active',
        }));
        addDepartmentsBatch(mapped);
        } else if (entity === 'students') {
        const mapped: Student[] = validation.validRecords.map((r, i) => ({
          id: `stu-imp-${now}-${i}`,
          rollNumber: String(r.rollNumber),
          name: String(r.name),
          email: String(r.email ?? ''),
          departmentId: String(r.departmentId),
          semesterId: String(r.semesterId),
          batchYear: 2026,
          accessibilityNeed: (r.accessibilityNeed as Student['accessibilityNeed']) ?? 'none',
          status: (r.status as Student['status']) ?? 'active',
        }));
        addStudentsBatch(mapped);
        } else if (entity === 'courses') {
        const mapped: Course[] = validation.validRecords.map((r, i) => ({
          id: `crs-imp-${now}-${i}`,
          code: String(r.code),
          title: String(r.title),
          departmentId: String(r.departmentId),
          semesterId: String(r.semesterId),
          credits: Number(r.credits),
          durationMinutes: Number(r.durationMinutes ?? 180),
          examType: (r.examType as Course['examType']) ?? 'theory',
          category: (r.category as Course['category']) ?? 'Core',
          facultyId: faculty[0]?.id ?? 'fac-001',
          requiresLab: r.examType === 'practical' || r.category === 'Lab',
        }));
        addCoursesBatch(mapped);
        } else if (entity === 'registrations') {
        const mapped: Registration[] = validation.validRecords.map((r, i) => ({
          id: `reg-imp-${now}-${i}`,
          studentId: String(r.studentId),
          courseId: String(r.courseId),
          semesterId: String(r.semesterId),
          registrationType:
            (r.registrationType as Registration['registrationType']) ?? 'regular',
          verified: Boolean(r.verified ?? true),
          createdAt: new Date().toISOString(),
        }));
        committedCount = addRegistrationsBatch(mapped, user?.name ?? 'Import Wizard');
        } else if (entity === 'faculty') {
        const mapped: Faculty[] = validation.validRecords.map((r, i) => ({
          id: `fac-imp-${now}-${i}`,
          employeeCode: String(r.employeeCode),
          name: String(r.name),
          email: String(r.email),
          departmentId: String(r.departmentId),
          designation: (r.designation as Faculty['designation']) ?? 'Assistant Professor',
          maxInvigilationDuties: Number(r.maxInvigilationDuties ?? 6),
          available: true,
          eligibleForInvigilation: true,
          unavailableDates: [],
          leaveDates: [],
        }));
        addFacultyBatch(mapped);
        }
      }

      const totalRows = job?.total_rows ?? validation.totalRows;
      const skipped = totalRows - committedCount;
      if (!job || job.status === 'COMPLETED') {
        recordActivity({
          category: 'dataset-import',
          title: `Imported ${committedCount} ${entity} record(s)`,
          detail: `${skipped} skipped due to schema, reference, or duplicate checks`,
          actor: user?.name,
          targetRoute:
            entity === 'faculty'
              ? '/faculty'
              : `/${entity}`,
        });
      }
      pushToast({
        title: job && job.status !== 'COMPLETED'
          ? `Backend rejected ${entity} import`
          : `Imported ${committedCount} ${entity} record(s)`,
        description: job && job.status !== 'COMPLETED'
          ? `${job.errors_json.length} backend validation error(s) were recorded.`
          : undefined,
        variant: job && job.status !== 'COMPLETED' ? 'error' : 'success',
      });
      setSummary({
        committed: committedCount,
        skipped,
        timestamp: new Date().toLocaleTimeString(),
        entity,
        status: job?.status,
        errors: job?.errors_json,
      });
      setStep(9);
    } catch (err) {
      setCommitError(
        err instanceof Error ? err.message : 'Failed to commit bulk import batch.'
      );
    } finally {
      setIsCommitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-wizard-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
    >
      <div className="bg-white border border-[#E2E8F0] rounded-lg max-w-4xl w-full max-h-[90vh] flex flex-col shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0]">
          <div>
            <h2 id="import-wizard-title" className="text-base font-semibold text-[#0B2545]">
              Institutional Data Import Wizard
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              9-stage validated ingestion pipeline with column mapping, reference checks, and error reporting.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close import wizard"
            className="p-1.5 text-[#64748B] hover:text-[#0B2545] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* 9-Step Progress Bar */}
        <div className="px-6 py-2.5 bg-[#F4F6F9] border-b border-[#E2E8F0] overflow-x-auto">
          <ol className="flex items-center gap-1.5 min-w-max text-[11px]">
            {STEP_LABELS.map((lbl, idx) => {
              const num = idx + 1;
              const isCurrent = step === num;
              const isDone = step > num;
              return (
                <li
                  key={lbl}
                  className={`px-2 py-1 rounded border font-medium whitespace-nowrap ${
                    isCurrent
                      ? 'bg-[#0B2545] text-white border-[#0B2545]'
                      : isDone
                        ? 'bg-[#2E8B57]/10 text-[#2E8B57] border-[#2E8B57]/30'
                        : 'bg-white text-[#64748B] border-[#E2E8F0]'
                  }`}
                >
                  {lbl}
                </li>
              );
            })}
          </ol>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-4">
          {/* Step 1: Select Entity */}
          {step === 1 && (
            <div className="space-y-4">
              <p className="text-sm font-semibold text-[#0B2545]">
                Step 1 · Select Target Institutional Entity
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {(
                  [
                    { id: 'departments', title: 'Departments', desc: 'Codes, blocks, HoDs, status' },
                    { id: 'students', title: 'Students', desc: 'Roll numbers, cohorts, accessibility' },
                    { id: 'courses', title: 'Courses', desc: 'Codes, credits, categories, durations' },
                    { id: 'registrations', title: 'Registrations', desc: 'Student-to-course enrollment edges' },
                    { id: 'faculty', title: 'Faculty', desc: 'Employee codes, departments, duty caps' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => resetForEntity(item.id)}
                    className={`p-4 text-left rounded-md border transition-colors cursor-pointer ${
                      entity === item.id
                        ? 'border-[#0B2545] bg-[#0B2545]/5'
                        : 'border-[#E2E8F0] bg-white hover:bg-[#F4F6F9]'
                    }`}
                  >
                    <p className="text-sm font-semibold text-[#0B2545]">{item.title}</p>
                    <p className="text-xs text-[#64748B] mt-1">{item.desc}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Step 2: Upload CSV/JSON */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[#0B2545]">
                  Step 2 · Upload or Paste {entity.toUpperCase()} Source Data
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFormat('csv')}
                    className={`px-3 py-1.5 text-xs rounded border cursor-pointer ${
                      format === 'csv' ? 'bg-[#0B2545] text-white border-[#0B2545]' : 'bg-white border-[#E2E8F0]'
                    }`}
                  >
                    CSV Format
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormat('json')}
                    className={`px-3 py-1.5 text-xs rounded border cursor-pointer ${
                      format === 'json' ? 'bg-[#0B2545] text-white border-[#0B2545]' : 'bg-white border-[#E2E8F0]'
                    }`}
                  >
                    JSON Format
                  </button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setFormat('csv');
                      setRawText(SAMPLE_DATA[entity]);
                      setParseError(null);
                    }}
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Load Sample CSV</span>
                  </Button>
                </div>
              </div>

              <label className="flex items-center gap-3 p-4 border border-dashed border-[#CBD5E1] rounded-md bg-[#F8FAFC] cursor-pointer hover:border-[#0B2545]">
                <Upload className="w-4 h-4 text-[#13315C]" aria-hidden="true" />
                <div className="text-xs">
                  <span className="font-semibold text-[#0B2545]">Choose a .csv or .json file</span>
                  <span className="text-[#64748B] ml-2">or paste records directly below</span>
                </div>
                <input
                  type="file"
                  accept=".csv,.json,text/csv,application/json"
                  onChange={handleFileUpload}
                  className="sr-only"
                />
              </label>

              <textarea
                rows={8}
                aria-label="Import payload text"
                value={rawText}
                onChange={(e) => {
                  setRawText(e.target.value);
                  setParseError(null);
                }}
                placeholder={`Paste ${format.toUpperCase()} records for ${entity}...`}
                className="w-full p-3 font-mono text-xs border border-[#E2E8F0] rounded-md bg-white text-[#0B2545] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#13315C]"
              />

              {parseError && <ErrorBanner title="Parse Error" message={parseError} />}
            </div>
          )}

          {/* Step 3: Preview Records */}
          {step === 3 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-[#0B2545]">
                  Step 3 · Raw Dataset Preview ({rawRows.length} rows, {headers.length} columns)
                </p>
              </div>
              <div className="border border-[#E2E8F0] rounded-md overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-[#F4F6F9] border-b border-[#E2E8F0]">
                    <tr>
                      <th className="px-3 py-2 font-semibold text-[#64748B]">#</th>
                      {headers.map((h) => (
                        <th key={h} className="px-3 py-2 font-mono font-semibold text-[#0B2545] whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {rawRows.slice(0, 10).map((row, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-2 font-mono text-[#64748B]">{idx + 1}</td>
                        {headers.map((h) => (
                          <td key={h} className="px-3 py-2 text-[#0B2545] whitespace-nowrap">
                            {String(row[h] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {rawRows.length > 10 && (
                <p className="text-xs text-[#64748B]">
                  Showing first 10 of {rawRows.length} rows.
                </p>
              )}
            </div>
          )}

          {/* Step 4: Map Columns */}
          {step === 4 && (
            <div className="space-y-4">
              <div>
                <p className="text-sm font-semibold text-[#0B2545]">
                  Step 4 · Map Incoming Columns to ExamSync Schema ({entity})
                </p>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Auto-mapped matching headers. Adjust any target field mapping below.
                </p>
              </div>

              <div className="border border-[#E2E8F0] rounded-md divide-y divide-[#E2E8F0]">
                {IMPORT_ENTITY_FIELDS[entity].map((field) => (
                  <div key={field.key} className="grid grid-cols-1 sm:grid-cols-2 gap-3 px-4 py-3 items-center">
                    <div>
                      <span className="text-xs font-semibold text-[#0B2545]">
                        {field.label}
                      </span>
                      {field.required && (
                        <span className="ml-2 text-[11px] font-medium text-[#C0392B]">Required</span>
                      )}
                      <p className="text-[11px] font-mono text-[#64748B]">{field.key}</p>
                    </div>
                    <select
                      aria-label={`Map column for ${field.label}`}
                      value={columnMap[field.key] ?? ''}
                      onChange={(e) =>
                        setColumnMap((prev) => ({ ...prev, [field.key]: e.target.value }))
                      }
                      className="px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
                    >
                      <option value="">-- Unmapped --</option>
                      {headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              {missingRequiredMappings.length > 0 && (
                <ErrorBanner
                  title="Required Field Mapping Missing"
                  message={`Map required field(s): ${missingRequiredMappings.map((m) => m.label).join(', ')}.`}
                />
              )}
            </div>
          )}

          {/* Step 5: Schema & Reference Validation */}
          {step === 5 && validation && (
            <div className="space-y-4">
              <p className="text-sm font-semibold text-[#0B2545]">
                Step 5 · Schema & Cross-Entity Reference Validation
              </p>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div className="p-4 border border-[#E2E8F0] rounded-md">
                  <p className="text-[#64748B]">Total Rows</p>
                  <p className="text-xl font-bold font-mono text-[#0B2545] mt-1">{validation.totalRows}</p>
                </div>
                <div className="p-4 border border-[#2E8B57]/40 bg-[#2E8B57]/5 rounded-md">
                  <p className="text-[#2E8B57]">Valid Rows</p>
                  <p className="text-xl font-bold font-mono text-[#2E8B57] mt-1">{validation.validRecords.length}</p>
                </div>
                <div className="p-4 border border-[#C0392B]/40 bg-[#C0392B]/5 rounded-md">
                  <p className="text-[#C0392B]">Schema Errors</p>
                  <p className="text-xl font-bold font-mono text-[#C0392B] mt-1">{validation.invalidCount}</p>
                </div>
                <div className="p-4 border border-[#F28C28]/40 bg-[#F28C28]/5 rounded-md">
                  <p className="text-[#B45309]">Reference Errors</p>
                  <p className="text-xl font-bold font-mono text-[#B45309] mt-1">{validation.referenceErrorCount}</p>
                </div>
              </div>
              <p className="text-xs text-[#64748B]">
                Department codes, semester identifiers, student roll numbers, and course codes are verified against live store state. Invalid rows are never silently discarded.
              </p>
            </div>
          )}

          {/* Step 6: Duplicate Detection */}
          {step === 6 && validation && (
            <div className="space-y-4">
              <p className="text-sm font-semibold text-[#0B2545]">
                Step 6 · Duplicate Detection Analysis
              </p>
              <div className="p-4 border border-[#E2E8F0] rounded-md bg-[#F8FAFC] flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold text-[#0B2545] tabular-nums">
                    {validation.duplicateCount} duplicate record(s) flagged
                  </p>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Checked against existing institutional records and duplicate keys within this upload batch.
                  </p>
                </div>
                <span className="font-mono text-lg font-bold text-[#F28C28] tabular-nums">
                  {validation.duplicateCount}
                </span>
              </div>

              {validation.duplicateCount > 0 ? (
                <div className="border border-[#E2E8F0] rounded-md divide-y divide-[#E2E8F0] text-xs">
                  {validation.issues
                    .filter((i) => i.severity === 'duplicate')
                    .map((iss, idx) => (
                      <div key={idx} className="px-4 py-2.5 flex items-center justify-between gap-2">
                        <span className="font-mono text-[#64748B]">Row {iss.row}</span>
                        <span className="text-[#0B2545] flex-1">{iss.message}</span>
                      </div>
                    ))}
                </div>
              ) : (
                <p className="text-xs text-[#2E8B57] flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>No duplicate identifiers or duplicate registration pairs detected.</span>
                </p>
              )}
            </div>
          )}

          {/* Step 7: Row-Level Errors & Download Report */}
          {step === 7 && validation && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-[#0B2545]">
                    Step 7 · Row-Level Validation Issues ({validation.issues.length})
                  </p>
                  <p className="text-xs text-[#64748B]">
                    Inspect every rejected row or download the structured CSV error report.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Filter row issues"
                    value={issueFilter}
                    onChange={(e) =>
                      setIssueFilter(e.target.value as 'all' | 'error' | 'reference' | 'duplicate')
                    }
                    className="px-2.5 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-md"
                  >
                    <option value="all">All Issues ({validation.issues.length})</option>
                    <option value="error">Schema ({validation.invalidCount})</option>
                    <option value="reference">Reference ({validation.referenceErrorCount})</option>
                    <option value="duplicate">Duplicate ({validation.duplicateCount})</option>
                  </select>
                  {validation.issues.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        downloadTextFile(
                          `examsync-${entity}-import-errors.csv`,
                          buildImportErrorReportCsv(validation.issues),
                          'text/csv'
                        )
                      }
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Download Error Report (CSV)</span>
                    </Button>
                  )}
                </div>
              </div>

              {filteredIssues.length === 0 ? (
                <div className="p-4 border border-[#2E8B57]/30 bg-[#2E8B57]/5 rounded-md text-xs text-[#2E8B57] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>Zero row-level validation errors found in this filter.</span>
                </div>
              ) : (
                <div className="border border-[#E2E8F0] rounded-md overflow-x-auto max-h-64 overflow-y-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-[#F4F6F9] border-b border-[#E2E8F0]">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Row</th>
                        <th className="px-3 py-2 font-semibold">Severity</th>
                        <th className="px-3 py-2 font-semibold">Field</th>
                        <th className="px-3 py-2 font-semibold">Diagnostic Message</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {filteredIssues.map((iss, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-2 font-mono">{iss.row}</td>
                          <td className="px-3 py-2 font-semibold uppercase">
                            <span
                              className={
                                iss.severity === 'error'
                                  ? 'text-[#C0392B]'
                                  : iss.severity === 'reference'
                                    ? 'text-[#B45309]'
                                    : 'text-[#64748B]'
                              }
                            >
                              {iss.severity}
                            </span>
                          </td>
                          <td className="px-3 py-2 font-mono text-[#64748B]">{iss.field}</td>
                          <td className="px-3 py-2 text-[#0B2545]">{iss.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Step 8: Confirm Import */}
          {step === 8 && validation && (
            <div className="space-y-4">
              <p className="text-sm font-semibold text-[#0B2545]">
                Step 8 · Confirm Institutional Import
              </p>
              <div className="p-4 border border-[#E2E8F0] rounded-md space-y-2 text-xs">
                <p className="text-[#0B2545]">
                  Target Entity: <span className="font-mono font-bold uppercase">{entity}</span>
                </p>
                {dataMode === 'live-api' ? (
                  <>
                    <p className="text-[#0B2545] font-semibold tabular-nums">
                      Rows to submit to backend: {rawRows.length}
                    </p>
                    <p className="text-[#64748B]">
                      The backend validates and commits these rows transactionally. Preview checks use local reference data and do not determine the live import result.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-[#2E8B57] font-semibold tabular-nums">
                      Valid Records Ready to Commit: {validation.validRecords.length}
                    </p>
                    <p className="text-[#64748B] tabular-nums">
                      Rejected / Skipped Rows (not committed):{' '}
                      {validation.totalRows - validation.validRecords.length}
                    </p>
                  </>
                )}
              </div>
              {validation.issues.length > 0 && (
                <div className="flex items-start gap-2.5 p-3 border border-[#F28C28]/40 bg-[#F28C28]/5 rounded-md text-xs text-[#0B2545]">
                  <AlertTriangle className="w-4 h-4 text-[#F28C28] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {dataMode === 'live-api'
                      ? 'The backend validates the complete upload and rolls back all rows if any row is invalid.'
                      : `Only the ${validation.validRecords.length} validated record(s) will be committed. Rejected rows remain excluded and can be exported from the error report.`}
                  </span>
                </div>
              )}
              {commitError && <ErrorBanner title="Import Commit Failed" message={commitError} />}
            </div>
          )}

          {/* Step 9: Summary */}
          {step === 9 && summary && (
            <div className="space-y-4">
              <div className={`p-5 border rounded-md space-y-2 ${
                summary.status === 'FAILED'
                  ? 'border-[#C0392B]/40 bg-red-50'
                  : 'border-[#2E8B57]/40 bg-[#2E8B57]/5'
              }`}>
                <div className={`flex items-center gap-2 ${
                  summary.status === 'FAILED' ? 'text-[#C0392B]' : 'text-[#2E8B57]'
                }`}>
                  {summary.status === 'FAILED'
                    ? <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                    : <CheckCircle2 className="w-5 h-5" aria-hidden="true" />}
                  <h3 className="text-sm font-semibold">
                    {summary.status === 'FAILED' ? 'Backend Rejected Import' : 'Import Committed Successfully'}
                  </h3>
                </div>
                <p className="text-xs text-[#0B2545] tabular-nums">
                  Committed <span className="font-bold">{summary.committed}</span>{' '}
                  {summary.entity} record(s) at {summary.timestamp}. Skipped{' '}
                  <span className="font-bold">{summary.skipped}</span> invalid/duplicate row(s).
                </p>
              </div>
              {summary.errors && summary.errors.length > 0 && (
                <div className="max-h-48 overflow-auto rounded border border-[#E2E8F0] bg-white p-3 text-xs">
                  <p className="font-semibold text-[#0B2545] mb-2">Backend row errors</p>
                  <pre className="whitespace-pre-wrap text-[#64748B]">
                    {JSON.stringify(summary.errors, null, 2)}
                  </pre>
                </div>
              )}
              {validation && validation.issues.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadTextFile(
                      `examsync-${entity}-import-errors.csv`,
                      buildImportErrorReportCsv(validation.issues),
                      'text/csv'
                    )
                  }
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Download Skipped Rows Error Report</span>
                </Button>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-[#E2E8F0] bg-[#F4F6F9]/50">
          <div className="text-xs text-[#64748B]">
            Step {step} of 9 · Entity: <span className="font-mono font-semibold uppercase">{entity}</span>
          </div>
          <div className="flex items-center gap-2">
            {step > 1 && step < 9 && (
              <Button type="button" variant="outline" onClick={() => setStep((s) => s - 1)}>
                Back
              </Button>
            )}
            {step === 1 && (
              <Button type="button" variant="primary" onClick={() => setStep(2)}>
                Continue to Upload
              </Button>
            )}
            {step === 2 && (
              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  if (parseUploadedContent(rawText, format)) setStep(3);
                }}
              >
                Parse & Preview
              </Button>
            )}
            {step === 3 && (
              <Button type="button" variant="primary" onClick={() => setStep(4)}>
                Map Columns
              </Button>
            )}
            {step === 4 && (
              <Button
                type="button"
                variant="primary"
                disabled={missingRequiredMappings.length > 0}
                onClick={() => {
                  runValidation();
                  setStep(5);
                }}
              >
                Run Schema & Reference Checks
              </Button>
            )}
            {step === 5 && (
              <Button type="button" variant="primary" onClick={() => setStep(6)}>
                Check Duplicates
              </Button>
            )}
            {step === 6 && (
              <Button type="button" variant="primary" onClick={() => setStep(7)}>
                Review Row Errors
              </Button>
            )}
            {step === 7 && (
              <Button
                type="button"
                variant="primary"
                disabled={!validation || (dataMode === 'development-seed' && validation.validRecords.length === 0)}
                onClick={() => setStep(8)}
              >
                Proceed to Confirmation
              </Button>
            )}
            {step === 8 && (
              <Button
                type="button"
                variant="primary"
                loading={isCommitting}
                disabled={!validation || rawRows.length === 0 || (dataMode === 'development-seed' && validation.validRecords.length === 0)}
                onClick={handleCommit}
              >
                {dataMode === 'live-api'
                  ? `Submit ${rawRows.length} Row(s) to Backend`
                  : `Commit ${validation?.validRecords.length ?? 0} Valid Record(s)`}
              </Button>
            )}
            {step === 9 && (
              <Button type="button" variant="primary" onClick={handleClose}>
                Done
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
