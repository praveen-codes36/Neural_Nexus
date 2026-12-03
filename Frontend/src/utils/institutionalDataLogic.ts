import { z } from 'zod';
import type {
  Course,
  Department,
  Faculty,
  Registration,
  Room,
  Seat,
  Semester,
  Student,
  TeachingAssistant,
} from '../types/domain';
import { serializeToCsv } from './csvJsonIO';

export interface DepartmentDependencies {
  studentsCount: number;
  coursesCount: number;
  facultyCount: number;
  tasCount: number;
  totalDependencies: number;
  canDeleteSafely: boolean;
}

export function getDepartmentDependencies(
  departmentId: string,
  data: {
    students: Student[];
    courses: Course[];
    faculty: Faculty[];
    teachingAssistants: TeachingAssistant[];
  }
): DepartmentDependencies {
  const studentsCount = data.students.filter((s) => s.departmentId === departmentId).length;
  const coursesCount = data.courses.filter((c) => c.departmentId === departmentId).length;
  const facultyCount = data.faculty.filter((f) => f.departmentId === departmentId).length;
  const tasCount = data.teachingAssistants.filter((t) => t.departmentId === departmentId).length;
  const totalDependencies = studentsCount + coursesCount + facultyCount + tasCount;
  return {
    studentsCount,
    coursesCount,
    facultyCount,
    tasCount,
    totalDependencies,
    canDeleteSafely: totalDependencies === 0,
  };
}

export interface RegistrationAuditSummary {
  duplicatePairs: Array<{ studentId: string; courseId: string; count: number }>;
  unregisteredStudents: Student[];
  unverifiedCount: number;
  enrollmentByCourseId: Map<string, number>;
}

export function detectRegistrationAnomalies(params: {
  students: Student[];
  courses: Course[];
  registrations: Registration[];
}): RegistrationAuditSummary {
  const { students, courses, registrations } = params;
  const pairCounts = new Map<string, { studentId: string; courseId: string; count: number }>();
  const studentsWithReg = new Set<string>();
  const enrollmentByCourseId = new Map<string, number>();

  for (const c of courses) {
    enrollmentByCourseId.set(c.id, 0);
  }

  let unverifiedCount = 0;
  for (const r of registrations) {
    studentsWithReg.add(r.studentId);
    if (!r.verified) unverifiedCount++;
    enrollmentByCourseId.set(r.courseId, (enrollmentByCourseId.get(r.courseId) ?? 0) + 1);

    const key = `${r.studentId}::${r.courseId}`;
    const existing = pairCounts.get(key);
    if (existing) {
      existing.count++;
    } else {
      pairCounts.set(key, { studentId: r.studentId, courseId: r.courseId, count: 1 });
    }
  }

  const duplicatePairs = Array.from(pairCounts.values()).filter((p) => p.count > 1);
  const unregisteredStudents = students.filter(
    (s) => s.status === 'active' && !studentsWithReg.has(s.id)
  );

  return {
    duplicatePairs,
    unregisteredStudents,
    unverifiedCount,
    enrollmentByCourseId,
  };
}

export function computeRoomCapacity(roomSeats: Seat[]): number {
  return roomSeats.filter((s) => s.usable).length;
}

export function rebuildRoomSeatLayout(params: {
  roomId: string;
  existingSeats: Seat[];
  rows: number;
  columns: number;
  roomAccessible: boolean;
}): { seats: Seat[]; usableCapacity: number } {
  const { roomId, existingSeats, rows, columns, roomAccessible } = params;
  const existingByCoord = new Map<string, Seat>();
  for (const seat of existingSeats) {
    if (seat.roomId === roomId) {
      existingByCoord.set(`${seat.row}:${seat.column}`, seat);
    }
  }

  const usedLabels = new Set<string>();
  const nextSeats: Seat[] = [];

  for (let r = 1; r <= rows; r++) {
    const rowLetter =
      r <= 26 ? String.fromCharCode(64 + r) : `R${r}`;
    for (let c = 1; c <= columns; c++) {
      const prev = existingByCoord.get(`${r}:${c}`);
      let candidateLabel = prev?.label ?? `${rowLetter}${c}`;
      if (usedLabels.has(candidateLabel.toUpperCase())) {
        candidateLabel = `${rowLetter}${c}`;
      }
      usedLabels.add(candidateLabel.toUpperCase());

      nextSeats.push({
        id: prev?.id ?? `${roomId}-r${r}c${c}`,
        roomId,
        row: r,
        column: c,
        label: candidateLabel,
        accessible: prev ? prev.accessible : roomAccessible && r <= 2,
        usable: prev ? prev.usable : true,
      });
    }
  }

  return {
    seats: nextSeats,
    usableCapacity: computeRoomCapacity(nextSeats),
  };
}

export function renameSeatLabel(
  roomSeats: Seat[],
  seatId: string,
  rawNewLabel: string
): { ok: true; seats: Seat[] } | { ok: false; error: string } {
  const trimmed = rawNewLabel.trim().toUpperCase();
  if (!trimmed || trimmed.length > 10) {
    return { ok: false, error: 'Seat identifier must be 1–10 characters.' };
  }
  const duplicate = roomSeats.find(
    (s) => s.id !== seatId && s.label.trim().toUpperCase() === trimmed
  );
  if (duplicate) {
    return {
      ok: false,
      error: `Duplicate seat identifier "${trimmed}" already exists in this room.`,
    };
  }
  return {
    ok: true,
    seats: roomSeats.map((s) => (s.id === seatId ? { ...s, label: trimmed } : s)),
  };
}

// ==================================================
// 9-STEP DATA IMPORT WIZARD ENGINE
// ==================================================

export type ImportEntityType =
  | 'departments'
  | 'students'
  | 'courses'
  | 'registrations'
  | 'faculty';

export interface TargetFieldDef {
  key: string;
  label: string;
  required: boolean;
  aliases: string[];
}

export const IMPORT_ENTITY_FIELDS: Record<ImportEntityType, TargetFieldDef[]> = {
  departments: [
    { key: 'code', label: 'Department Code', required: true, aliases: ['code', 'deptcode', 'departmentcode'] },
    { key: 'name', label: 'Department Name', required: true, aliases: ['name', 'deptname', 'departmentname', 'title'] },
    { key: 'buildingBlock', label: 'Building Block', required: true, aliases: ['buildingblock', 'block', 'building'] },
    { key: 'headOfDepartment', label: 'Head of Department', required: true, aliases: ['headofdepartment', 'hod', 'head'] },
    { key: 'status', label: 'Status (active/archived)', required: false, aliases: ['status'] },
  ],
  students: [
    { key: 'rollNumber', label: 'Roll Number', required: true, aliases: ['rollnumber', 'rollno', 'roll', 'studentid', 'id'] },
    { key: 'name', label: 'Full Name', required: true, aliases: ['name', 'fullname', 'studentname'] },
    { key: 'email', label: 'Email (optional)', required: false, aliases: ['email', 'mail'] },
    { key: 'department', label: 'Department (ID or Code)', required: true, aliases: ['department', 'departmentid', 'dept', 'deptcode'] },
    { key: 'semester', label: 'Semester (ID or Code)', required: true, aliases: ['semester', 'semesterid', 'sem'] },
    { key: 'status', label: 'Enrollment Status', required: false, aliases: ['status', 'enrollmentstatus'] },
    { key: 'accessibilityNeed', label: 'Accessibility Need', required: false, aliases: ['accessibilityneed', 'accessibility', 'pwd'] },
  ],
  courses: [
    { key: 'code', label: 'Course Code', required: true, aliases: ['code', 'coursecode'] },
    { key: 'title', label: 'Course Title', required: true, aliases: ['title', 'coursetitle', 'name'] },
    { key: 'department', label: 'Department (ID or Code)', required: true, aliases: ['department', 'departmentid', 'dept', 'deptcode'] },
    { key: 'semester', label: 'Semester (ID or Code)', required: true, aliases: ['semester', 'semesterid', 'sem'] },
    { key: 'credits', label: 'Credits', required: true, aliases: ['credits', 'credit'] },
    { key: 'durationMinutes', label: 'Duration (minutes)', required: false, aliases: ['durationminutes', 'duration'] },
    { key: 'examType', label: 'Exam Type', required: false, aliases: ['examtype', 'type'] },
    { key: 'category', label: 'Course Category', required: false, aliases: ['category', 'coursecategory'] },
  ],
  registrations: [
    { key: 'student', label: 'Student (Roll Number or ID)', required: true, aliases: ['student', 'rollnumber', 'rollno', 'studentid', 'roll'] },
    { key: 'course', label: 'Course (Code or ID)', required: true, aliases: ['course', 'coursecode', 'courseid'] },
    { key: 'semester', label: 'Semester Code (backend import)', required: false, aliases: ['semester', 'semesterid', 'sem'] },
    { key: 'registrationType', label: 'Registration Type', required: false, aliases: ['registrationtype', 'regtype', 'type'] },
    { key: 'verified', label: 'Verified (true/false)', required: false, aliases: ['verified'] },
  ],
  faculty: [
    { key: 'employeeCode', label: 'Employee Code', required: true, aliases: ['employeecode', 'empcode', 'code', 'facultyid'] },
    { key: 'name', label: 'Full Name', required: true, aliases: ['name', 'fullname'] },
    { key: 'email', label: 'Email', required: true, aliases: ['email'] },
    { key: 'department', label: 'Department (ID or Code)', required: true, aliases: ['department', 'departmentid', 'dept', 'deptcode'] },
    { key: 'designation', label: 'Designation', required: false, aliases: ['designation', 'title'] },
    { key: 'maxInvigilationDuties', label: 'Max Duties', required: false, aliases: ['maxinvigilationduties', 'maxduties'] },
  ],
};

export function autoMapHeaders(
  incomingHeaders: string[],
  entity: ImportEntityType
): Record<string, string> {
  const fields = IMPORT_ENTITY_FIELDS[entity];
  const normalizedIncoming = incomingHeaders.map((h) => ({
    raw: h,
    norm: h.toLowerCase().replace(/[^a-z0-9]/g, ''),
  }));

  const mapping: Record<string, string> = {};
  for (const field of fields) {
    const match = normalizedIncoming.find(
      (inc) => inc.norm === field.key.toLowerCase() || field.aliases.includes(inc.norm)
    );
    mapping[field.key] = match ? match.raw : '';
  }
  return mapping;
}

export interface WizardRowIssue {
  row: number;
  field: string;
  severity: 'error' | 'duplicate' | 'reference';
  message: string;
  rawSummary: string;
}

export interface WizardValidationResult<T = Record<string, unknown>> {
  validRecords: T[];
  issues: WizardRowIssue[];
  totalRows: number;
  duplicateCount: number;
  invalidCount: number;
  referenceErrorCount: number;
}

const deptRowSchema = z.object({
  code: z.string().min(2, 'Code must be 2–8 characters').max(8).toUpperCase(),
  name: z.string().min(4, 'Department name is required'),
  buildingBlock: z.string().min(2, 'Building block is required'),
  headOfDepartment: z.string().min(3, 'Head of Department is required'),
  status: z.enum(['active', 'archived']).optional().default('active'),
});

const studentRowSchema = z.object({
  rollNumber: z.string().min(4, 'Roll number must be at least 4 characters').toUpperCase(),
  name: z.string().min(2, 'Full name is required'),
  email: z.union([z.string().email('Invalid email format'), z.literal('')]).optional().default(''),
  departmentId: z.string().min(1),
  semesterId: z.string().min(1),
  status: z.enum(['active', 'detained', 'deferred']).optional().default('active'),
  accessibilityNeed: z
    .enum([
      'none',
      'wheelchair-ground-floor',
      'extra-time-30m',
      'scribe-required',
      'large-print',
      'medical-isolation',
    ])
    .optional()
    .default('none'),
});

const courseRowSchema = z.object({
  code: z.string().min(4, 'Course code must be at least 4 characters').toUpperCase(),
  title: z.string().min(3, 'Course title is required'),
  departmentId: z.string().min(1),
  semesterId: z.string().min(1),
  credits: z.coerce.number().min(1).max(8),
  durationMinutes: z.coerce.number().min(30).max(360).optional().default(180),
  examType: z.enum(['theory', 'practical', 'open-elective']).optional().default('theory'),
  category: z.enum(['Core', 'Elective', 'Lab', 'Open Elective']).optional().default('Core'),
});

const facultyRowSchema = z.object({
  employeeCode: z.string().min(4, 'Employee code required').toUpperCase(),
  name: z.string().min(3, 'Faculty name required'),
  email: z.string().email('Valid faculty email required'),
  departmentId: z.string().min(1),
  designation: z
    .enum(['Professor', 'Associate Professor', 'Assistant Professor'])
    .optional()
    .default('Assistant Professor'),
  maxInvigilationDuties: z.coerce.number().min(1).max(20).optional().default(6),
});

export function validateMappedImportRows(params: {
  entity: ImportEntityType;
  rawRows: Record<string, unknown>[];
  columnMap: Record<string, string>;
  context: {
    departments: Department[];
    semesters: Semester[];
    students: Student[];
    courses: Course[];
    registrations: Registration[];
    faculty: Faculty[];
  };
}): WizardValidationResult {
  const { entity, rawRows, columnMap, context } = params;

  const deptByIdOrCode = new Map<string, Department>();
  for (const d of context.departments) {
    deptByIdOrCode.set(d.id.toLowerCase(), d);
    deptByIdOrCode.set(d.code.toLowerCase(), d);
  }
  const semByIdOrCode = new Map<string, Semester>();
  for (const s of context.semesters) {
    semByIdOrCode.set(s.id.toLowerCase(), s);
    semByIdOrCode.set(s.code.toLowerCase(), s);
    semByIdOrCode.set(s.code.replace(/[^a-z0-9]/gi, '').toLowerCase(), s);
    semByIdOrCode.set(`sem${s.number}`, s);
    semByIdOrCode.set(String(s.number), s);
  }
  const studentByIdOrRoll = new Map<string, Student>();
  for (const st of context.students) {
    studentByIdOrRoll.set(st.id.toLowerCase(), st);
    studentByIdOrRoll.set(st.rollNumber.toLowerCase(), st);
  }
  const courseByIdOrCode = new Map<string, Course>();
  for (const c of context.courses) {
    courseByIdOrCode.set(c.id.toLowerCase(), c);
    courseByIdOrCode.set(c.code.toLowerCase(), c);
  }

  const existingKeys = new Set<string>();
  if (entity === 'departments') {
    context.departments.forEach((d) => existingKeys.add(d.code.toUpperCase()));
  } else if (entity === 'students') {
    context.students.forEach((s) => existingKeys.add(s.rollNumber.toUpperCase()));
  } else if (entity === 'courses') {
    context.courses.forEach((c) => existingKeys.add(c.code.toUpperCase()));
  } else if (entity === 'registrations') {
    context.registrations.forEach((r) => existingKeys.add(`${r.studentId}::${r.courseId}`));
  } else if (entity === 'faculty') {
    context.faculty.forEach((f) => existingKeys.add(f.employeeCode.toUpperCase()));
  }

  const seenKeys = new Set(existingKeys);
  const validRecords: Record<string, unknown>[] = [];
  const issues: WizardRowIssue[] = [];
  let duplicateCount = 0;
  let invalidCount = 0;
  let referenceErrorCount = 0;

  const pick = (row: Record<string, unknown>, fieldKey: string): string => {
    const incomingCol = columnMap[fieldKey];
    if (!incomingCol) return '';
    const v = row[incomingCol];
    return v === null || v === undefined ? '' : String(v).trim();
  };

  rawRows.forEach((rawRow, idx) => {
    const rowNum = idx + 1;
    const rawSummary = JSON.stringify(rawRow).slice(0, 120);

    if (entity === 'departments') {
      const mapped = {
        code: pick(rawRow, 'code'),
        name: pick(rawRow, 'name'),
        buildingBlock: pick(rawRow, 'buildingBlock'),
        headOfDepartment: pick(rawRow, 'headOfDepartment'),
        status: pick(rawRow, 'status') || undefined,
      };
      const parsed = deptRowSchema.safeParse(mapped);
      if (!parsed.success) {
        invalidCount++;
        parsed.error.issues.forEach((iss) =>
          issues.push({
            row: rowNum,
            field: iss.path.join('.') || 'record',
            severity: 'error',
            message: iss.message,
            rawSummary,
          })
        );
        return;
      }
      if (seenKeys.has(parsed.data.code)) {
        duplicateCount++;
        issues.push({
          row: rowNum,
          field: 'code',
          severity: 'duplicate',
          message: `Duplicate department code "${parsed.data.code}".`,
          rawSummary,
        });
        return;
      }
      seenKeys.add(parsed.data.code);
      validRecords.push(parsed.data);
      return;
    }

    if (entity === 'students') {
      const deptVal = pick(rawRow, 'department');
      const semVal = pick(rawRow, 'semester');
      const resolvedDept = deptByIdOrCode.get(deptVal.toLowerCase());
      const resolvedSem = semByIdOrCode.get(semVal.toLowerCase());

      if (!resolvedDept || !resolvedSem) {
        referenceErrorCount++;
        if (!resolvedDept) {
          issues.push({
            row: rowNum,
            field: 'department',
            severity: 'reference',
            message: `Unknown department reference "${deptVal || '(empty)'}".`,
            rawSummary,
          });
        }
        if (!resolvedSem) {
          issues.push({
            row: rowNum,
            field: 'semester',
            severity: 'reference',
            message: `Unknown semester reference "${semVal || '(empty)'}".`,
            rawSummary,
          });
        }
        return;
      }

      const mapped = {
        rollNumber: pick(rawRow, 'rollNumber'),
        name: pick(rawRow, 'name'),
        email: pick(rawRow, 'email'),
        departmentId: resolvedDept.id,
        semesterId: resolvedSem.id,
        status: (pick(rawRow, 'status').toLowerCase() || undefined) as 'active' | 'detained' | 'deferred' | undefined,
        accessibilityNeed: (pick(rawRow, 'accessibilityNeed') || undefined) as Student['accessibilityNeed'] | undefined,
      };

      const parsed = studentRowSchema.safeParse(mapped);
      if (!parsed.success) {
        invalidCount++;
        parsed.error.issues.forEach((iss) =>
          issues.push({
            row: rowNum,
            field: iss.path.join('.') || 'record',
            severity: 'error',
            message: iss.message,
            rawSummary,
          })
        );
        return;
      }
      if (seenKeys.has(parsed.data.rollNumber)) {
        duplicateCount++;
        issues.push({
          row: rowNum,
          field: 'rollNumber',
          severity: 'duplicate',
          message: `Duplicate student roll number "${parsed.data.rollNumber}".`,
          rawSummary,
        });
        return;
      }
      seenKeys.add(parsed.data.rollNumber);
      validRecords.push(parsed.data);
      return;
    }

    if (entity === 'courses') {
      const deptVal = pick(rawRow, 'department');
      const semVal = pick(rawRow, 'semester');
      const resolvedDept = deptByIdOrCode.get(deptVal.toLowerCase());
      const resolvedSem = semByIdOrCode.get(semVal.toLowerCase());

      if (!resolvedDept || !resolvedSem) {
        referenceErrorCount++;
        if (!resolvedDept) {
          issues.push({
            row: rowNum,
            field: 'department',
            severity: 'reference',
            message: `Unknown department reference "${deptVal || '(empty)'}".`,
            rawSummary,
          });
        }
        if (!resolvedSem) {
          issues.push({
            row: rowNum,
            field: 'semester',
            severity: 'reference',
            message: `Unknown semester reference "${semVal || '(empty)'}".`,
            rawSummary,
          });
        }
        return;
      }

      const mapped = {
        code: pick(rawRow, 'code'),
        title: pick(rawRow, 'title'),
        departmentId: resolvedDept.id,
        semesterId: resolvedSem.id,
        credits: pick(rawRow, 'credits'),
        durationMinutes: pick(rawRow, 'durationMinutes') || undefined,
        examType: pick(rawRow, 'examType') || undefined,
        category: pick(rawRow, 'category') || undefined,
      };
      const parsed = courseRowSchema.safeParse(mapped);
      if (!parsed.success) {
        invalidCount++;
        parsed.error.issues.forEach((iss) =>
          issues.push({
            row: rowNum,
            field: iss.path.join('.') || 'record',
            severity: 'error',
            message: iss.message,
            rawSummary,
          })
        );
        return;
      }
      if (seenKeys.has(parsed.data.code)) {
        duplicateCount++;
        issues.push({
          row: rowNum,
          field: 'code',
          severity: 'duplicate',
          message: `Duplicate course code "${parsed.data.code}".`,
          rawSummary,
        });
        return;
      }
      seenKeys.add(parsed.data.code);
      validRecords.push(parsed.data);
      return;
    }

    if (entity === 'registrations') {
      const stVal = pick(rawRow, 'student');
      const cVal = pick(rawRow, 'course');
      const resolvedStudent = studentByIdOrRoll.get(stVal.toLowerCase());
      const resolvedCourse = courseByIdOrCode.get(cVal.toLowerCase());

      if (!resolvedStudent || !resolvedCourse) {
        referenceErrorCount++;
        if (!resolvedStudent) {
          issues.push({
            row: rowNum,
            field: 'student',
            severity: 'reference',
            message: `Student "${stVal || '(empty)'}" not found in registry.`,
            rawSummary,
          });
        }
        if (!resolvedCourse) {
          issues.push({
            row: rowNum,
            field: 'course',
            severity: 'reference',
            message: `Course "${cVal || '(empty)'}" not found in catalogue.`,
            rawSummary,
          });
        }
        return;
      }

      const pairKey = `${resolvedStudent.id}::${resolvedCourse.id}`;
      if (seenKeys.has(pairKey)) {
        duplicateCount++;
        issues.push({
          row: rowNum,
          field: 'registration',
          severity: 'duplicate',
          message: `Duplicate registration: ${resolvedStudent.rollNumber} is already enrolled in ${resolvedCourse.code}.`,
          rawSummary,
        });
        return;
      }

      const regTypeRaw = pick(rawRow, 'registrationType').toLowerCase();
      const registrationType: Registration['registrationType'] =
        regTypeRaw === 'backlog' || regTypeRaw === 'audit' ? regTypeRaw : 'regular';
      const verifiedRaw = pick(rawRow, 'verified').toLowerCase();
      const verified = verifiedRaw === 'false' || verifiedRaw === '0' ? false : true;

      seenKeys.add(pairKey);
      validRecords.push({
        studentId: resolvedStudent.id,
        courseId: resolvedCourse.id,
        semesterId: resolvedStudent.semesterId,
        registrationType,
        verified,
        studentRoll: resolvedStudent.rollNumber,
        courseCode: resolvedCourse.code,
      });
      return;
    }

    if (entity === 'faculty') {
      const deptVal = pick(rawRow, 'department');
      const resolvedDept = deptByIdOrCode.get(deptVal.toLowerCase());
      if (!resolvedDept) {
        referenceErrorCount++;
        issues.push({
          row: rowNum,
          field: 'department',
          severity: 'reference',
          message: `Unknown department reference "${deptVal || '(empty)'}".`,
          rawSummary,
        });
        return;
      }
      const mapped = {
        employeeCode: pick(rawRow, 'employeeCode'),
        name: pick(rawRow, 'name'),
        email: pick(rawRow, 'email'),
        departmentId: resolvedDept.id,
        designation: pick(rawRow, 'designation') || undefined,
        maxInvigilationDuties: pick(rawRow, 'maxInvigilationDuties') || undefined,
      };
      const parsed = facultyRowSchema.safeParse(mapped);
      if (!parsed.success) {
        invalidCount++;
        parsed.error.issues.forEach((iss) =>
          issues.push({
            row: rowNum,
            field: iss.path.join('.') || 'record',
            severity: 'error',
            message: iss.message,
            rawSummary,
          })
        );
        return;
      }
      if (seenKeys.has(parsed.data.employeeCode)) {
        duplicateCount++;
        issues.push({
          row: rowNum,
          field: 'employeeCode',
          severity: 'duplicate',
          message: `Duplicate employee code "${parsed.data.employeeCode}".`,
          rawSummary,
        });
        return;
      }
      seenKeys.add(parsed.data.employeeCode);
      validRecords.push(parsed.data);
    }
  });

  return {
    validRecords,
    issues,
    totalRows: rawRows.length,
    duplicateCount,
    invalidCount,
    referenceErrorCount,
  };
}

export function buildImportErrorReportCsv(issues: WizardRowIssue[]): string {
  return serializeToCsv(issues, ['row', 'field', 'severity', 'message', 'rawSummary']);
}
