import type {
  Course,
  Department,
  ExaminationSlot,
  Faculty,
  FacultyAssignment,
  Policy,
  Registration,
  Room,
  Semester,
  Student,
  TAAssignment,
  TeachingAssistant,
  Timetable,
} from '../types/domain';

export interface EnrichedTimetableEvent {
  id: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  departmentId: string;
  deptCode: string;
  deptName: string;
  semesterId: string;
  semesterName: string;
  semesterNumber: number;
  slotId: string;
  dayIndex: number;
  date: string;
  session: 'FN' | 'AN';
  startTime: string;
  endTime: string;
  timeRange: string;
  durationMinutes: number;
  enrolledCount: number;
  roomsSummary: string;
  allocatedRooms: Array<{
    roomId: string;
    roomCode: string;
    roomName: string;
    building: string;
    floor: number;
    courseStudentCount: number;
    assignedStudentCount: number;
    roomCapacity: number;
    utilizationPercent: number;
  }>;
  assignedFaculty: Array<{
    facultyId: string;
    name: string;
    designation: string;
    role: FacultyAssignment['role'];
    roomCode: string;
  }>;
  assignedTAs: Array<{
    taId: string;
    name: string;
    program: TeachingAssistant['program'];
    role: TAAssignment['role'];
    roomCode: string;
  }>;
  schedulingStatus: 'Scheduled' | 'Conflict' | 'Under-Allocated';
  conflicts: TimetableCourseConflict[];
}

export interface TimetableCourseConflict {
  id: string;
  severity: 'error' | 'warning';
  type: 'direct-clash' | 'same-day-prohibited' | 'preparation-gap-tight';
  courseId: string;
  courseCode: string;
  conflictingCourseId: string;
  conflictingCourseCode: string;
  slotLabel: string;
  conflictingSlotLabel: string;
  affectedStudents: Array<{
    studentId: string;
    rollNumber: string;
    name: string;
    registrationId: string;
  }>;
  description: string;
}

export interface TimetableConflictSummary {
  totalConflictRecords: number;
  directClashesCount: number;
  sameDayViolationsCount: number;
  gapTightnessCount: number;
  affectedCourseIds: Set<string>;
  conflictsByCourseId: Map<string, TimetableCourseConflict[]>;
  allConflicts: TimetableCourseConflict[];
  hardConflicts: TimetableCourseConflict[];
  softAdvisories: TimetableCourseConflict[];
}

export function detectTimetableConflicts(params: {
  timetable: Timetable | null;
  slots: ExaminationSlot[];
  courses: Course[];
  registrations: Registration[];
  students: Student[];
  policy: Policy;
}): TimetableConflictSummary {
  const { timetable, slots, courses, registrations, students, policy } = params;
  const conflictsByCourseId = new Map<string, TimetableCourseConflict[]>();
  const affectedCourseIds = new Set<string>();
  const allConflicts: TimetableCourseConflict[] = [];

  if (!timetable || timetable.entries.length === 0) {
    return {
      totalConflictRecords: 0,
      directClashesCount: 0,
      sameDayViolationsCount: 0,
      gapTightnessCount: 0,
      affectedCourseIds,
      conflictsByCourseId,
      allConflicts,
      hardConflicts: [],
      softAdvisories: [],
    };
  }

  const slotById = new Map(slots.map((s) => [s.id, s]));
  const courseById = new Map(courses.map((c) => [c.id, c]));
  const studentById = new Map(students.map((s) => [s.id, s]));
  const courseToSlotId = new Map(timetable.entries.map((e) => [e.courseId, e.slotId]));

  const regsByStudent = new Map<string, Registration[]>();
  for (const reg of registrations) {
    const st = studentById.get(reg.studentId);
    if (!st || st.status !== 'active') continue;
    if (!courseToSlotId.has(reg.courseId)) continue;
    const list = regsByStudent.get(reg.studentId) ?? [];
    list.push(reg);
    regsByStudent.set(reg.studentId, list);
  }

  // Group student conflicts by unordered course pair + type
  interface PairBucket {
    type: TimetableCourseConflict['type'];
    severity: 'error' | 'warning';
    cA: Course;
    cB: Course;
    slotA: ExaminationSlot;
    slotB: ExaminationSlot;
    students: Array<{
      studentId: string;
      rollNumber: string;
      name: string;
      registrationId: string;
    }>;
  }

  const buckets = new Map<string, PairBucket>();

  for (const [studentId, regs] of regsByStudent.entries()) {
    const student = studentById.get(studentId);
    if (!student) continue;

    for (let i = 0; i < regs.length; i++) {
      for (let j = i + 1; j < regs.length; j++) {
        const rA = regs[i];
        const rB = regs[j];
        if (rA.courseId === rB.courseId) continue;

        const sAId = courseToSlotId.get(rA.courseId);
        const sBId = courseToSlotId.get(rB.courseId);
        if (!sAId || !sBId) continue;

        const slotA = slotById.get(sAId);
        const slotB = slotById.get(sBId);
        const cA = courseById.get(rA.courseId);
        const cB = courseById.get(rB.courseId);
        if (!slotA || !slotB || !cA || !cB) continue;

        let conflictType: TimetableCourseConflict['type'] | null = null;
        let severity: 'error' | 'warning' = 'warning';

        if (slotA.id === slotB.id) {
          conflictType = 'direct-clash';
          severity = 'error';
        } else if (slotA.dayIndex === slotB.dayIndex && !policy.allowMorningAndAfternoonSameDay) {
          conflictType = 'same-day-prohibited';
          severity = 'error';
        } else {
          const dayDiff = Math.abs(slotA.dayIndex - slotB.dayIndex);
          if (dayDiff > 0 && dayDiff <= policy.minPreparationGapDays) {
            conflictType = 'preparation-gap-tight';
            severity = policy.mandatoryRules.enforceStrictPreparationGap ? 'error' : 'warning';
          }
        }

        if (!conflictType) continue;

        const orderedFirst = cA.id < cB.id ? cA : cB;
        const orderedSecond = cA.id < cB.id ? cB : cA;
        const orderedSlotA = cA.id < cB.id ? slotA : slotB;
        const orderedSlotB = cA.id < cB.id ? slotB : slotA;
        const key = `${conflictType}::${orderedFirst.id}::${orderedSecond.id}`;

        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = {
            type: conflictType,
            severity,
            cA: orderedFirst,
            cB: orderedSecond,
            slotA: orderedSlotA,
            slotB: orderedSlotB,
            students: [],
          };
          buckets.set(key, bucket);
        }
        if (!bucket.students.some((s) => s.studentId === student.id)) {
          bucket.students.push({
            studentId: student.id,
            rollNumber: student.rollNumber,
            name: student.name,
            registrationId: `${rA.id} / ${rB.id}`,
          });
        }
      }
    }
  }

  let directClashesCount = 0;
  let sameDayViolationsCount = 0;
  let gapTightnessCount = 0;

  for (const [key, b] of buckets.entries()) {
    if (b.type === 'direct-clash') directClashesCount += b.students.length;
    if (b.type === 'same-day-prohibited') sameDayViolationsCount += b.students.length;
    if (b.type === 'preparation-gap-tight') gapTightnessCount += b.students.length;

    const description =
      b.type === 'direct-clash'
        ? `${b.students.length} student(s) registered for both ${b.cA.code} and ${b.cB.code} in ${b.slotA.label}.`
        : b.type === 'same-day-prohibited'
        ? `${b.students.length} student(s) scheduled for FN and AN exams on Day ${b.slotA.dayIndex} (${b.slotA.date}).`
        : `${b.students.length} student(s) have ${b.cA.code} (${b.slotA.date}) and ${b.cB.code} (${b.slotB.date}) within ${policy.minPreparationGapDays}-day target gap.`;

    const conflictForA: TimetableCourseConflict = {
      id: `${key}-a`,
      severity: b.severity,
      type: b.type,
      courseId: b.cA.id,
      courseCode: b.cA.code,
      conflictingCourseId: b.cB.id,
      conflictingCourseCode: b.cB.code,
      slotLabel: b.slotA.label,
      conflictingSlotLabel: b.slotB.label,
      affectedStudents: b.students,
      description,
    };

    const conflictForB: TimetableCourseConflict = {
      id: `${key}-b`,
      severity: b.severity,
      type: b.type,
      courseId: b.cB.id,
      courseCode: b.cB.code,
      conflictingCourseId: b.cA.id,
      conflictingCourseCode: b.cA.code,
      slotLabel: b.slotB.label,
      conflictingSlotLabel: b.slotA.label,
      affectedStudents: b.students,
      description,
    };

    affectedCourseIds.add(b.cA.id);
    affectedCourseIds.add(b.cB.id);
    allConflicts.push(conflictForA);

    const listA = conflictsByCourseId.get(b.cA.id) ?? [];
    listA.push(conflictForA);
    conflictsByCourseId.set(b.cA.id, listA);

    const listB = conflictsByCourseId.get(b.cB.id) ?? [];
    listB.push(conflictForB);
    conflictsByCourseId.set(b.cB.id, listB);
  }

  return {
    totalConflictRecords: allConflicts.length,
    directClashesCount,
    sameDayViolationsCount,
    gapTightnessCount,
    affectedCourseIds,
    conflictsByCourseId,
    allConflicts,
    hardConflicts: allConflicts.filter((c) => c.severity === 'error'),
    softAdvisories: allConflicts.filter((c) => c.severity === 'warning'),
  };
}

export function buildEnrichedTimetableEvents(params: {
  timetable: Timetable | null;
  slots: ExaminationSlot[];
  courses: Course[];
  departments: Department[];
  semesters: Semester[];
  rooms: Room[];
  faculty: Faculty[];
  teachingAssistants: TeachingAssistant[];
  facultyAssignments: FacultyAssignment[];
  taAssignments: TAAssignment[];
  seatAllocations?: Array<{
    slotId: string;
    roomId: string;
    courseId: string;
  }>;
  conflictsByCourseId: Map<string, TimetableCourseConflict[]>;
}): EnrichedTimetableEvent[] {
  const {
    timetable,
    slots,
    courses,
    departments,
    semesters,
    rooms,
    faculty,
    teachingAssistants,
    facultyAssignments,
    taAssignments,
    seatAllocations = [],
    conflictsByCourseId,
  } = params;

  if (!timetable) return [];

  const slotMap = new Map(slots.map((s) => [s.id, s]));
  const courseMap = new Map(courses.map((c) => [c.id, c]));
  const deptMap = new Map(departments.map((d) => [d.id, d]));
  const semMap = new Map(semesters.map((s) => [s.id, s]));
  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  const facMap = new Map(faculty.map((f) => [f.id, f]));
  const taMap = new Map(teachingAssistants.map((t) => [t.id, t]));

  const courseRoomSeatCounts = new Map<string, number>();
  for (const sa of seatAllocations) {
    const k = `${sa.slotId}::${sa.roomId}::${sa.courseId}`;
    courseRoomSeatCounts.set(k, (courseRoomSeatCounts.get(k) ?? 0) + 1);
  }

  return timetable.entries
    .map((entry): EnrichedTimetableEvent => {
      const slot = slotMap.get(entry.slotId);
      const course = courseMap.get(entry.courseId);
      const dept = course ? deptMap.get(course.departmentId) : undefined;
      const sem = course ? semMap.get(course.semesterId) : undefined;
      const conflicts = conflictsByCourseId.get(entry.courseId) ?? [];

      const allocatedRooms = entry.roomAllocations.map((ra) => {
        const rm = roomMap.get(ra.roomId);
        const courseCount =
          courseRoomSeatCounts.get(`${entry.slotId}::${ra.roomId}::${entry.courseId}`) ??
          Math.min(entry.enrolledCount, ra.assignedStudentCount);
        return {
          roomId: ra.roomId,
          roomCode: rm?.code ?? ra.roomId,
          roomName: rm?.name ?? ra.roomId,
          building: rm?.building ?? 'Academic Complex',
          floor: rm?.floor ?? 0,
          courseStudentCount: courseCount,
          assignedStudentCount: ra.assignedStudentCount,
          roomCapacity: ra.roomCapacity,
          utilizationPercent: ra.utilizationPercent,
        };
      });

      const allocatedRoomIdSet = new Set(allocatedRooms.map((r) => r.roomId));

      const assignedFaculty = facultyAssignments
        .filter((fa) => fa.slotId === entry.slotId && allocatedRoomIdSet.has(fa.roomId))
        .map((fa) => {
          const member = facMap.get(fa.facultyId);
          const rm = roomMap.get(fa.roomId);
          return {
            facultyId: fa.facultyId,
            name: member?.name ?? fa.facultyId,
            designation: member?.designation ?? 'Faculty',
            role: fa.role,
            roomCode: rm?.code ?? fa.roomId,
          };
        });

      const assignedTAs = taAssignments
        .filter((ta) => ta.slotId === entry.slotId && allocatedRoomIdSet.has(ta.roomId))
        .map((ta) => {
          const scholar = taMap.get(ta.taId);
          const rm = roomMap.get(ta.roomId);
          return {
            taId: ta.taId,
            name: scholar?.name ?? ta.taId,
            program: scholar?.program ?? 'MTech',
            role: ta.role,
            roomCode: rm?.code ?? ta.roomId,
          };
        });

      const hasHardConflict = conflicts.some((c) => c.severity === 'error');
      const totalAssignedSeats = allocatedRooms.reduce(
        (sum, r) => sum + r.assignedStudentCount,
        0
      );

      let schedulingStatus: EnrichedTimetableEvent['schedulingStatus'] = 'Scheduled';
      if (hasHardConflict) {
        schedulingStatus = 'Conflict';
      } else if (allocatedRooms.length === 0 || totalAssignedSeats < entry.enrolledCount) {
        schedulingStatus = 'Under-Allocated';
      }

      return {
        id: entry.id,
        courseId: entry.courseId,
        courseCode: course?.code ?? entry.courseId,
        courseTitle: course?.title ?? 'Unknown Course',
        departmentId: course?.departmentId ?? '',
        deptCode: dept?.code ?? 'GEN',
        deptName: dept?.name ?? 'General',
        semesterId: course?.semesterId ?? '',
        semesterName: sem?.name ?? course?.semesterId ?? 'Semester',
        semesterNumber: sem?.number ?? 0,
        slotId: entry.slotId,
        dayIndex: slot?.dayIndex ?? 0,
        date: slot?.date ?? '',
        session: slot?.session ?? 'FN',
        startTime: slot?.startTime ?? '09:30',
        endTime: slot?.endTime ?? '12:30',
        timeRange: slot ? `${slot.startTime}–${slot.endTime}` : '09:30–12:30',
        durationMinutes: course?.durationMinutes ?? 180,
        enrolledCount: entry.enrolledCount,
        roomsSummary: allocatedRooms.map((r) => r.roomCode).join(', ') || 'Unassigned',
        allocatedRooms,
        assignedFaculty,
        assignedTAs,
        schedulingStatus,
        conflicts,
      };
    })
    .sort(
      (a, b) =>
        a.dayIndex - b.dayIndex ||
        (a.session === b.session ? a.courseCode.localeCompare(b.courseCode) : a.session === 'FN' ? -1 : 1)
    );
}

export interface WeekGroup {
  weekNumber: number;
  label: string;
  dates: string[];
  eventsByDate: Map<string, { FN: EnrichedTimetableEvent[]; AN: EnrichedTimetableEvent[] }>;
}

export function groupEventsIntoWeeks(
  events: EnrichedTimetableEvent[],
  slots: ExaminationSlot[]
): WeekGroup[] {
  const uniqueDates = Array.from(
    new Set([
      ...slots.map((s) => s.date).filter(Boolean),
      ...events.map((e) => e.date).filter(Boolean),
    ])
  ).sort();

  if (uniqueDates.length === 0) return [];

  const weeks: WeekGroup[] = [];
  for (let i = 0; i < uniqueDates.length; i += 7) {
    const slice = uniqueDates.slice(i, i + 7);
    const map = new Map<string, { FN: EnrichedTimetableEvent[]; AN: EnrichedTimetableEvent[] }>();
    for (const d of slice) {
      map.set(d, { FN: [], AN: [] });
    }
    for (const ev of events) {
      const bucket = map.get(ev.date);
      if (bucket) {
        bucket[ev.session].push(ev);
      }
    }
    weeks.push({
      weekNumber: Math.floor(i / 7) + 1,
      label: `Week ${Math.floor(i / 7) + 1} (${slice[0]} to ${slice[slice.length - 1]})`,
      dates: slice,
      eventsByDate: map,
    });
  }
  return weeks;
}
