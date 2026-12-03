import type {
  Course,
  Department,
  ExaminationSlot,
  Policy,
  Registration,
  Semester,
  Student,
  Timetable,
} from '../types/domain';

export interface StudentScheduledExam {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  slotId: string;
  dayIndex: number;
  date: string;
  session: 'FN' | 'AN';
  startTime: string;
  endTime: string;
}

export interface ExamTransitionGap {
  id: string;
  fromCourseCode: string;
  toCourseCode: string;
  fromDate: string;
  toDate: string;
  fromSession: 'FN' | 'AN';
  toSession: 'FN' | 'AN';
  /** Difference in calendar dates: nextDate - prevDate (in days). */
  calendarDayGap: number;
  /** Number of completely exam-free calendar days strictly between the two dates. */
  fullFreeDays: number;
  /** Actual elapsed hours from previous exam endTime to next exam startTime. */
  hoursBetweenExams: number;
  meetsMinGapPolicy: boolean;
}

export interface StudentPreparationAnalysis {
  student: Student;
  deptCode: string;
  deptName: string;
  semesterName: string;
  exams: StudentScheduledExam[];
  transitions: ExamTransitionGap[];
  minCalendarDayGap: number | null;
  minFullFreeDays: number | null;
  minHoursBetweenExams: number | null;
  meanCalendarDayGap: number | null;
  meetsPolicyMinGap: boolean;
}

export interface DepartmentGapSummary {
  departmentId: string;
  deptCode: string;
  deptName: string;
  studentCount: number;
  scheduledExamCount: number;
  tightGapStudentCount: number;
  minCalendarGapObserved: number | null;
  meanCalendarGap: number | null;
  meanHoursBetweenExams: number | null;
}

export interface SlotCongestionPoint {
  slotId: string;
  label: string;
  date: string;
  session: 'FN' | 'AN';
  dayIndex: number;
  examCount: number;
  candidateCount: number;
}

function parseDateTimeMs(dateStr: string, timeStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  if (!y || !m || !d || Number.isNaN(hh) || Number.isNaN(mm)) {
    return 0;
  }
  return Date.UTC(y, m - 1, d, hh, mm, 0, 0);
}

function computeCalendarDaysDiff(fromDate: string, toDate: string): number {
  const fromMs = parseDateTimeMs(fromDate, '00:00');
  const toMs = parseDateTimeMs(toDate, '00:00');
  if (!fromMs || !toMs) return 0;
  return Math.round((toMs - fromMs) / (1000 * 60 * 60 * 24));
}

export function analyzeStudentPreparationGaps(params: {
  students: Student[];
  courses: Course[];
  departments: Department[];
  semesters: Semester[];
  registrations: Registration[];
  timetable: Timetable | null;
  slots: ExaminationSlot[];
  policy: Policy;
}): {
  studentAnalyses: StudentPreparationAnalysis[];
  departmentSummaries: DepartmentGapSummary[];
  gapDistribution: Array<{ calendarDays: number; label: string; transitions: number }>;
  congestionPoints: SlotCongestionPoint[];
  hasExplicitPolicyScoringFormula: boolean;
} {
  const {
    students,
    courses,
    departments,
    semesters,
    registrations,
    timetable,
    slots,
    policy,
  } = params;

  const slotById = new Map(slots.map((s) => [s.id, s]));
  const courseById = new Map(courses.map((c) => [c.id, c]));
  const deptById = new Map(departments.map((d) => [d.id, d]));
  const semById = new Map(semesters.map((s) => [s.id, s]));
  const courseToSlotId = new Map((timetable?.entries ?? []).map((e) => [e.courseId, e.slotId]));

  const regsByStudent = new Map<string, string[]>();
  for (const r of registrations) {
    const list = regsByStudent.get(r.studentId) ?? [];
    if (!list.includes(r.courseId)) {
      list.push(r.courseId);
    }
    regsByStudent.set(r.studentId, list);
  }

  const gapBuckets = new Map<number, number>();
  const studentAnalyses: StudentPreparationAnalysis[] = [];

  for (const st of students) {
    const dept = deptById.get(st.departmentId);
    const sem = semById.get(st.semesterId);
    const cIds = regsByStudent.get(st.id) ?? [];

    const exams: StudentScheduledExam[] = [];
    for (const cid of cIds) {
      const slotId = courseToSlotId.get(cid);
      if (!slotId) continue;
      const slot = slotById.get(slotId);
      const course = courseById.get(cid);
      if (!slot || !course) continue;
      exams.push({
        courseId: cid,
        courseCode: course.code,
        courseTitle: course.title,
        slotId: slot.id,
        dayIndex: slot.dayIndex,
        date: slot.date,
        session: slot.session,
        startTime: slot.startTime,
        endTime: slot.endTime,
      });
    }

    exams.sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.dayIndex - b.dayIndex ||
        (a.session === b.session ? a.courseCode.localeCompare(b.courseCode) : a.session === 'FN' ? -1 : 1)
    );

    const transitions: ExamTransitionGap[] = [];
    for (let i = 1; i < exams.length; i++) {
      const prev = exams[i - 1];
      const curr = exams[i];
      const calendarDayGap = Math.max(0, computeCalendarDaysDiff(prev.date, curr.date));
      const fullFreeDays = Math.max(0, calendarDayGap - 1);
      const prevEndMs = parseDateTimeMs(prev.date, prev.endTime);
      const currStartMs = parseDateTimeMs(curr.date, curr.startTime);
      const hoursBetweenExams = Math.max(
        0,
        Number(((currStartMs - prevEndMs) / (1000 * 60 * 60)).toFixed(1))
      );

      const meetsMinGapPolicy = calendarDayGap > policy.minPreparationGapDays;
      gapBuckets.set(calendarDayGap, (gapBuckets.get(calendarDayGap) ?? 0) + 1);

      transitions.push({
        id: `${st.id}-${prev.courseCode}-${curr.courseCode}`,
        fromCourseCode: prev.courseCode,
        toCourseCode: curr.courseCode,
        fromDate: prev.date,
        toDate: curr.date,
        fromSession: prev.session,
        toSession: curr.session,
        calendarDayGap,
        fullFreeDays,
        hoursBetweenExams,
        meetsMinGapPolicy,
      });
    }

    const minCalendarDayGap =
      transitions.length > 0
        ? Math.min(...transitions.map((t) => t.calendarDayGap))
        : null;
    const minFullFreeDays =
      transitions.length > 0
        ? Math.min(...transitions.map((t) => t.fullFreeDays))
        : null;
    const minHoursBetweenExams =
      transitions.length > 0
        ? Math.min(...transitions.map((t) => t.hoursBetweenExams))
        : null;
    const meanCalendarDayGap =
      transitions.length > 0
        ? Number(
            (
              transitions.reduce((sum, t) => sum + t.calendarDayGap, 0) /
              transitions.length
            ).toFixed(1)
          )
        : null;

    studentAnalyses.push({
      student: st,
      deptCode: dept?.code ?? 'GEN',
      deptName: dept?.name ?? 'General',
      semesterName: sem?.name ?? st.semesterId,
      exams,
      transitions,
      minCalendarDayGap,
      minFullFreeDays,
      minHoursBetweenExams,
      meanCalendarDayGap,
      meetsPolicyMinGap: transitions.every((t) => t.meetsMinGapPolicy),
    });
  }

  const departmentSummaries: DepartmentGapSummary[] = departments.map((dept) => {
    const deptRows = studentAnalyses.filter((a) => a.student.departmentId === dept.id);
    const allTransitions = deptRows.flatMap((r) => r.transitions);
    const scheduledExamCount = deptRows.reduce((s, r) => s + r.exams.length, 0);
    const tightGapStudentCount = deptRows.filter((r) => !r.meetsPolicyMinGap).length;

    return {
      departmentId: dept.id,
      deptCode: dept.code,
      deptName: dept.name,
      studentCount: deptRows.length,
      scheduledExamCount,
      tightGapStudentCount,
      minCalendarGapObserved:
        allTransitions.length > 0
          ? Math.min(...allTransitions.map((t) => t.calendarDayGap))
          : null,
      meanCalendarGap:
        allTransitions.length > 0
          ? Number(
              (
                allTransitions.reduce((s, t) => s + t.calendarDayGap, 0) /
                allTransitions.length
              ).toFixed(1)
            )
          : null,
      meanHoursBetweenExams:
        allTransitions.length > 0
          ? Number(
              (
                allTransitions.reduce((s, t) => s + t.hoursBetweenExams, 0) /
                allTransitions.length
              ).toFixed(1)
            )
          : null,
    };
  });

  const gapDistribution = Array.from(gapBuckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([calendarDays, transitions]) => ({
      calendarDays,
      label: `${calendarDays} cal day${calendarDays === 1 ? '' : 's'}`,
      transitions,
    }));

  const congestionMap = new Map<string, { examCount: number; candidateCount: number }>();
  for (const entry of timetable?.entries ?? []) {
    const existing = congestionMap.get(entry.slotId) ?? { examCount: 0, candidateCount: 0 };
    existing.examCount += 1;
    existing.candidateCount += entry.enrolledCount;
    congestionMap.set(entry.slotId, existing);
  }

  const congestionPoints: SlotCongestionPoint[] = slots
    .map((sl) => {
      const counts = congestionMap.get(sl.id) ?? { examCount: 0, candidateCount: 0 };
      return {
        slotId: sl.id,
        label: `D${sl.dayIndex} ${sl.session}`,
        date: sl.date,
        session: sl.session,
        dayIndex: sl.dayIndex,
        examCount: counts.examCount,
        candidateCount: counts.candidateCount,
      };
    })
    .sort((a, b) => a.dayIndex - b.dayIndex || (a.session === 'FN' ? -1 : 1));

  // Institutional policy currently defines minPreparationGapDays, not an aggregate quality score formula.
  return {
    studentAnalyses,
    departmentSummaries,
    gapDistribution,
    congestionPoints,
    hasExplicitPolicyScoringFormula: false,
  };
}
