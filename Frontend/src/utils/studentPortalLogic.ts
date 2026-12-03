import type {
  Course,
  Department,
  Examination,
  ExaminationSlot,
  Institution,
  Room,
  SeatAllocation,
  Semester,
  Student,
} from '../types/domain';

export type PublicLookupStatus =
  | 'FOUND'
  | 'INVALID_ID'
  | 'NOT_FOUND'
  | 'NO_EXAM_ASSIGNED'
  | 'NOT_PUBLISHED'
  | 'API_UNAVAILABLE'
  | 'UNAUTHORIZED';

export interface PublicExamSeatEntry {
  allocationId: string;
  courseCode: string;
  courseTitle: string;
  durationMinutes: number;
  date: string;
  session: 'FN' | 'AN';
  startTime: string;
  endTime: string;
  slotLabel: string;
  roomId: string;
  roomCode: string;
  roomName: string;
  building: string;
  floor: number;
  wing: Room['wing'];
  accessibleRoom: boolean;
  isSickRoom: boolean;
  seatLabel: string;
  row: number;
  column: number;
}

export interface PublicStudentProfile {
  rollNumber: string;
  fullName: string;
  departmentName: string;
  departmentCode: string;
  semesterName: string;
  accommodationSummary: string;
}

export interface PublicSeatLookupResponse {
  status: PublicLookupStatus;
  message: string;
  institutionName: string;
  institutionCode: string;
  academicSession: string;
  examinationName: string;
  publicationStatus: Examination['status'];
  cardTitle: 'Provisional Examination Seating Reference';
  isOfficialAdmitCard: false;
  verificationReference: string;
  lookedUpAt: string;
  student: PublicStudentProfile | null;
  exams: PublicExamSeatEntry[];
  matchedRooms: Room[];
}

export interface PublicPortalContext {
  institution: Institution;
  examination: Examination;
  departments: Department[];
  semesters: Semester[];
  students: Student[];
  courses: Course[];
  rooms: Room[];
  slots: ExaminationSlot[];
  seatAllocations: SeatAllocation[];
}

const VALID_ROLL_PATTERN = /^[A-Z0-9-]{4,20}$/;

export function validateRollNumberFormat(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = raw.trim().toUpperCase();
  if (!normalized) {
    return { valid: false, normalized, error: 'Enter your University Roll Number or Student ID.' };
  }
  if (!VALID_ROLL_PATTERN.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Roll Number must be 4–20 alphanumeric characters (letters, digits, or hyphens only).',
    };
  }
  return { valid: true, normalized };
}

export function performLocalPublicSeatLookup(params: {
  rollNumber: string;
  institutionCode?: string;
  context: PublicPortalContext;
}): PublicSeatLookupResponse {
  const { rollNumber, institutionCode, context } = params;
  const validation = validateRollNumberFormat(rollNumber);
  const lookedUpAt = new Date().toISOString();

  const baseEnvelope = {
    institutionName: context.institution.name,
    institutionCode: context.institution.code,
    academicSession: context.institution.academicSession,
    examinationName: context.examination.name,
    publicationStatus: context.examination.status,
    cardTitle: 'Provisional Examination Seating Reference' as const,
    isOfficialAdmitCard: false as const,
    verificationReference: `REF-${context.institution.code}-${validation.normalized || 'NONE'}`,
    lookedUpAt,
  };

  if (!validation.valid) {
    return {
      ...baseEnvelope,
      status: 'INVALID_ID',
      message: validation.error ?? 'Invalid Roll Number format.',
      student: null,
      exams: [],
      matchedRooms: [],
    };
  }

  if (institutionCode && institutionCode !== context.institution.code) {
    return {
      ...baseEnvelope,
      status: 'NOT_FOUND',
      message: `No examination record found under institution code "${institutionCode}".`,
      student: null,
      exams: [],
      matchedRooms: [],
    };
  }

  if (context.examination.status !== 'published') {
    return {
      ...baseEnvelope,
      status: 'NOT_PUBLISHED',
      message:
        'Examination seating allocations have not yet been published by the Controller of Examinations.',
      student: null,
      exams: [],
      matchedRooms: [],
    };
  }

  const matchedStudent =
    context.students.find((s) => s.rollNumber.toUpperCase() === validation.normalized) ?? null;

  if (!matchedStudent) {
    return {
      ...baseEnvelope,
      status: 'NOT_FOUND',
      message: `No registered candidate matched Roll Number "${validation.normalized}".`,
      student: null,
      exams: [],
      matchedRooms: [],
    };
  }

  const dept = context.departments.find((d) => d.id === matchedStudent.departmentId);
  const sem = context.semesters.find((s) => s.id === matchedStudent.semesterId);
  const courseMap = new Map(context.courses.map((c) => [c.id, c]));
  const slotMap = new Map(context.slots.map((sl) => [sl.id, sl]));
  const roomMap = new Map(context.rooms.map((r) => [r.id, r]));

  const studentAllocations = context.seatAllocations.filter(
    (sa) => sa.studentId === matchedStudent.id
  );

  const studentProfile: PublicStudentProfile = {
    rollNumber: matchedStudent.rollNumber,
    fullName: matchedStudent.name,
    departmentName: dept?.name ?? matchedStudent.departmentId,
    departmentCode: dept?.code ?? 'GEN',
    semesterName: sem?.name ?? matchedStudent.semesterId,
    accommodationSummary:
      matchedStudent.accessibilityNeed === 'none'
        ? 'Standard Hall Seating'
        : matchedStudent.accessibilityNeed,
  };

  if (studentAllocations.length === 0) {
    return {
      ...baseEnvelope,
      status: 'NO_EXAM_ASSIGNED',
      message: `Candidate ${matchedStudent.rollNumber} has no scheduled examination seat allocations in the active cycle.`,
      student: studentProfile,
      exams: [],
      matchedRooms: [],
    };
  }

  const exams: PublicExamSeatEntry[] = studentAllocations
    .map((sa) => {
      const course = courseMap.get(sa.courseId);
      const slot = slotMap.get(sa.slotId);
      const room = roomMap.get(sa.roomId);
      return {
        allocationId: sa.id,
        courseCode: course?.code ?? sa.courseId,
        courseTitle: course?.title ?? 'Course Title',
        durationMinutes: course?.durationMinutes ?? 180,
        date: slot?.date ?? 'TBD',
        session: slot?.session ?? 'FN',
        startTime: slot?.startTime ?? '09:30',
        endTime: slot?.endTime ?? '12:30',
        slotLabel: slot?.label ?? sa.slotId,
        roomId: sa.roomId,
        roomCode: room?.code ?? sa.roomId,
        roomName: room?.name ?? 'Examination Hall',
        building: room?.building ?? 'Main Examination Complex',
        floor: room?.floor ?? 1,
        wing: room?.wing ?? 'Center',
        accessibleRoom: room?.accessible ?? false,
        isSickRoom: room?.isSickRoom ?? false,
        seatLabel: sa.seatLabel,
        row: sa.row,
        column: sa.column,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || (a.session === b.session ? 0 : a.session === 'FN' ? -1 : 1));

  const matchedRooms = Array.from(
    new Map(
      exams
        .map((e) => roomMap.get(e.roomId))
        .filter((r): r is Room => Boolean(r))
        .map((r) => [r.id, r])
    ).values()
  );

  return {
    ...baseEnvelope,
    status: 'FOUND',
    message: `${exams.length} examination seat allocation(s) retrieved for ${matchedStudent.rollNumber}.`,
    student: studentProfile,
    exams,
    matchedRooms,
  };
}
