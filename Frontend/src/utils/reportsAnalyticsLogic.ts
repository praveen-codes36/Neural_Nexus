import type {
  Course,
  DataMode,
  Department,
  ExaminationSlot,
  Faculty,
  FacultyAssignment,
  Institution,
  Policy,
  Registration,
  Room,
  RoomAllocation,
  SeatAllocation,
  Student,
  TAAssignment,
  TeachingAssistant,
  Timetable,
  ValidationReport,
} from '../types/domain';
import type { ScheduleRunRecord } from '../store/useSchedulingStore';
import type { SolverStatusSnapshot } from '../services/solverAdapter';
import { analyzeFacultyWorkloads, analyzeTaWorkloads } from './dutyRosterLogic';
import { analyzeStudentPreparationGaps } from './preparationGapLogic';
import { sanitizeCsvCell } from './csvJsonIO';

export interface ReportFilterState {
  departmentId: string;
  session: 'all' | 'FN' | 'AN';
  roomId: string;
}

export interface ReportMetadataEnvelope {
  institutionName: string;
  institutionCode: string;
  academicSession: string;
  reportTitle: string;
  generatedAt: string;
  dataSource: 'Development Seed' | 'Live API';
  activeFiltersSummary: string;
  validationStatusSummary: string;
}

export interface InstitutionalOverviewSummary {
  totalStudents: number;
  activeStudents: number;
  scheduledCoursesCount: number;
  totalCoursesCount: number;
  unscheduledCoursesCount: number;
  totalSessionsUsed: number;
  totalSessionsAvailable: number;
  roomsUtilizedCount: number;
  totalRoomsAvailable: number;
  meanSeatUtilizationPercent: number;
  facultyDutiesCount: number;
  taDutiesCount: number;
  validationStatus: string;
  hardViolationsCount: number;
  softWarningsCount: number;
}

export interface RoomUtilizationRow {
  roomCode: string;
  roomName: string;
  building: string;
  floor: number;
  capacity: number;
  slotAppearances: number;
  totalSeatsOccupied: number;
  meanUtilizationPercent: number;
  accessible: boolean;
}

export interface DeptExamSummaryRow {
  deptCode: string;
  deptName: string;
  studentCount: number;
  courseCount: number;
  scheduledCourseCount: number;
  seatAllocationsCount: number;
}

export interface OptimizationMetricsReport {
  latestRunId: string | null;
  generatedAt: string | null;
  policyVersion: string | null;
  solverState: string;
  scheduledRatioText: string;
  hardViolationsCount: number | null;
  softWarningsCount: number | null;
  meanRoomUtilizationPercent: number | null;
  solverDurationMs: number | null;
  objectiveScore: number | null;
  notes: string;
}

export interface FullReportsDataset {
  overview: InstitutionalOverviewSummary;
  roomUtilization: RoomUtilizationRow[];
  facultyWorkloads: Array<{
    employeeCode: string;
    name: string;
    designation: string;
    deptCode: string;
    regularDuties: number;
    reserveDuties: number;
    totalDuties: number;
    quotaCap: number;
  }>;
  taWorkloads: Array<{
    rollCode: string;
    name: string;
    program: string;
    deptCode: string;
    dutyCount: number;
    maxDuties: number;
  }>;
  departmentExams: DeptExamSummaryRow[];
  accessibilityAllocations: Array<{
    rollNumber: string;
    name: string;
    deptCode: string;
    accommodation: string;
    allocatedRooms: string;
  }>;
  timetableRows: Array<{
    courseCode: string;
    courseTitle: string;
    deptCode: string;
    date: string;
    session: string;
    slotLabel: string;
    enrolledCount: number;
    rooms: string;
  }>;
  sessionDistribution: Array<{
    slotLabel: string;
    date: string;
    session: string;
    coursesCount: number;
    seatsOccupied: number;
  }>;
  preparationGapRows: Array<{
    deptCode: string;
    deptName: string;
    studentCount: number;
    tightGapStudents: number;
    minCalendarGapObserved: string;
    meanCalendarGap: string;
  }>;
  optimization: OptimizationMetricsReport;
}

export function buildReportMetadata(params: {
  institution: Institution;
  reportTitle: string;
  dataMode: DataMode;
  filters: ReportFilterState;
  departments: Department[];
  rooms: Room[];
  validationReport: ValidationReport | null;
}): ReportMetadataEnvelope {
  const deptLabel =
    params.filters.departmentId === 'all'
      ? 'All Departments'
      : params.departments.find((d) => d.id === params.filters.departmentId)?.code ??
        params.filters.departmentId;
  const sessionLabel =
    params.filters.session === 'all' ? 'All Sessions (FN + AN)' : `${params.filters.session} Only`;
  const roomLabel =
    params.filters.roomId === 'all'
      ? 'All Rooms'
      : params.rooms.find((r) => r.id === params.filters.roomId)?.code ?? params.filters.roomId;

  return {
    institutionName: params.institution.name,
    institutionCode: params.institution.code,
    academicSession: params.institution.academicSession,
    reportTitle: params.reportTitle,
    generatedAt: new Date().toISOString(),
    dataSource: params.dataMode === 'live-api' ? 'Live API' : 'Development Seed',
    activeFiltersSummary: `Department: ${deptLabel} | Session: ${sessionLabel} | Room: ${roomLabel}`,
    validationStatusSummary: params.validationReport
      ? `${params.validationReport.status.toUpperCase()} (${params.validationReport.hardViolationsCount} hard violations, ${params.validationReport.softWarningsCount} warnings)`
      : 'NOT_CHECKED (No validation run yet)',
  };
}

export function buildReportsDataset(params: {
  departments: Department[];
  students: Student[];
  courses: Course[];
  registrations: Registration[];
  rooms: Room[];
  slots: ExaminationSlot[];
  faculty: Faculty[];
  teachingAssistants: TeachingAssistant[];
  policy: Policy;
  timetable: Timetable | null;
  roomAllocations: RoomAllocation[];
  seatAllocations: SeatAllocation[];
  facultyAssignments: FacultyAssignment[];
  taAssignments: TAAssignment[];
  validationReport: ValidationReport | null;
  pastRuns: ScheduleRunRecord[];
  solverStatus: SolverStatusSnapshot | null;
  filters: ReportFilterState;
}): FullReportsDataset {
  const {
    departments,
    students,
    courses,
    registrations,
    rooms,
    slots,
    faculty,
    teachingAssistants,
    policy,
    timetable,
    roomAllocations,
    seatAllocations,
    facultyAssignments,
    taAssignments,
    validationReport,
    pastRuns,
    solverStatus,
    filters,
  } = params;

  const deptById = new Map(departments.map((d) => [d.id, d]));
  const courseById = new Map(courses.map((c) => [c.id, c]));
  const slotById = new Map(slots.map((s) => [s.id, s]));
  const roomById = new Map(rooms.map((r) => [r.id, r]));

  const filteredCourses =
    filters.departmentId === 'all'
      ? courses
      : courses.filter((c) => c.departmentId === filters.departmentId);
  const filteredCourseIdSet = new Set(filteredCourses.map((c) => c.id));

  const filteredStudents =
    filters.departmentId === 'all'
      ? students
      : students.filter((s) => s.departmentId === filters.departmentId);

  const filteredSlotIds = new Set(
    slots
      .filter((s) => filters.session === 'all' || s.session === filters.session)
      .map((s) => s.id)
  );

  const filteredSeatAllocs = seatAllocations.filter((sa) => {
    if (filters.departmentId !== 'all' && sa.departmentId !== filters.departmentId) return false;
    if (!filteredSlotIds.has(sa.slotId)) return false;
    if (filters.roomId !== 'all' && sa.roomId !== filters.roomId) return false;
    return true;
  });

  const filteredRoomAllocs = roomAllocations.filter((ra) => {
    if (!filteredSlotIds.has(ra.slotId)) return false;
    if (filters.roomId !== 'all' && ra.roomId !== filters.roomId) return false;
    if (
      filters.departmentId !== 'all' &&
      !ra.courseIds.some((cid) => filteredCourseIdSet.has(cid))
    ) {
      return false;
    }
    return true;
  });

  const filteredEntries = (timetable?.entries ?? []).filter((e) => {
    if (!filteredCourseIdSet.has(e.courseId)) return false;
    if (!filteredSlotIds.has(e.slotId)) return false;
    if (filters.roomId !== 'all' && !e.roomAllocations.some((r) => r.roomId === filters.roomId)) {
      return false;
    }
    return true;
  });

  const meanUtil =
    filteredRoomAllocs.length > 0
      ? Math.round(
          filteredRoomAllocs.reduce((sum, r) => sum + r.utilizationPercent, 0) /
            filteredRoomAllocs.length
        )
      : 0;

  const overview: InstitutionalOverviewSummary = {
    totalStudents: filteredStudents.length,
    activeStudents: filteredStudents.filter((s) => s.status === 'active').length,
    scheduledCoursesCount: filteredEntries.length,
    totalCoursesCount: filteredCourses.length,
    unscheduledCoursesCount: (timetable?.unscheduledCourseIds ?? []).filter((cid) =>
      filteredCourseIdSet.has(cid)
    ).length,
    totalSessionsUsed: new Set(filteredEntries.map((e) => e.slotId)).size,
    totalSessionsAvailable: filteredSlotIds.size,
    roomsUtilizedCount: new Set(filteredRoomAllocs.map((r) => r.roomId)).size,
    totalRoomsAvailable: rooms.filter((r) => r.available ?? true).length,
    meanSeatUtilizationPercent: meanUtil,
    facultyDutiesCount: facultyAssignments.filter(
      (fa) =>
        filteredSlotIds.has(fa.slotId) &&
        (filters.roomId === 'all' || fa.roomId === filters.roomId)
    ).length,
    taDutiesCount: taAssignments.filter(
      (ta) =>
        filteredSlotIds.has(ta.slotId) &&
        (filters.roomId === 'all' || ta.roomId === filters.roomId)
    ).length,
    validationStatus: validationReport ? validationReport.status.toUpperCase() : 'NOT_CHECKED',
    hardViolationsCount: validationReport?.hardViolationsCount ?? 0,
    softWarningsCount: validationReport?.softWarningsCount ?? 0,
  };

  // Room Utilization
  const roomUtilization: RoomUtilizationRow[] = rooms
    .filter((r) => filters.roomId === 'all' || r.id === filters.roomId)
    .map((r) => {
      const allocs = filteredRoomAllocs.filter((ra) => ra.roomId === r.id);
      const totalOccupied = allocs.reduce((s, a) => s + a.assignedStudentCount, 0);
      const avgU =
        allocs.length > 0
          ? Math.round(allocs.reduce((s, a) => s + a.utilizationPercent, 0) / allocs.length)
          : 0;
      return {
        roomCode: r.code,
        roomName: r.name,
        building: r.building,
        floor: r.floor,
        capacity: r.capacity,
        slotAppearances: allocs.length,
        totalSeatsOccupied: totalOccupied,
        meanUtilizationPercent: avgU,
        accessible: r.accessible,
      };
    });

  // Faculty & TA Workloads
  const facSummaries = analyzeFacultyWorkloads({
    faculty:
      filters.departmentId === 'all'
        ? faculty
        : faculty.filter((f) => f.departmentId === filters.departmentId),
    facultyAssignments: facultyAssignments.filter((fa) => filteredSlotIds.has(fa.slotId)),
    slots,
    rooms,
    departments,
    policy,
  });

  const facultyWorkloads = facSummaries.map((w) => ({
    employeeCode: w.faculty.employeeCode,
    name: w.faculty.name,
    designation: w.faculty.designation,
    deptCode: w.deptCode,
    regularDuties: w.regularDuties + w.sickRoomDuties,
    reserveDuties: w.reserveDuties,
    totalDuties: w.totalDuties,
    quotaCap: w.effectiveQuotaCap,
  }));

  const taSummaries = analyzeTaWorkloads({
    teachingAssistants:
      filters.departmentId === 'all'
        ? teachingAssistants
        : teachingAssistants.filter((t) => t.departmentId === filters.departmentId),
    taAssignments: taAssignments.filter((t) => filteredSlotIds.has(t.slotId)),
    slots,
    rooms,
    departments,
    policy,
  });

  const taWorkloads = taSummaries.map((t) => ({
    rollCode: t.ta.rollCode,
    name: t.ta.name,
    program: t.ta.program,
    deptCode: t.deptCode,
    dutyCount: t.dutyCount,
    maxDuties: t.maxDuties,
  }));

  // Department Exams
  const departmentExams: DeptExamSummaryRow[] = departments
    .filter((d) => filters.departmentId === 'all' || d.id === filters.departmentId)
    .map((d) => {
      const deptCourses = courses.filter((c) => c.departmentId === d.id);
      const deptCourseIds = new Set(deptCourses.map((c) => c.id));
      return {
        deptCode: d.code,
        deptName: d.name,
        studentCount: students.filter((s) => s.departmentId === d.id).length,
        courseCount: deptCourses.length,
        scheduledCourseCount: filteredEntries.filter((e) => deptCourseIds.has(e.courseId)).length,
        seatAllocationsCount: filteredSeatAllocs.filter((sa) => sa.departmentId === d.id).length,
      };
    });

  // Accessibility Allocations
  const accessibilityAllocations = filteredStudents
    .filter((st) => st.accessibilityNeed !== 'none')
    .map((st) => {
      const allocs = filteredSeatAllocs.filter((sa) => sa.studentId === st.id);
      const roomStrings = Array.from(
        new Set(
          allocs.map((sa) => {
            const rm = roomById.get(sa.roomId);
            return rm ? `${rm.code} (Floor ${rm.floor}, Seat ${sa.seatLabel})` : sa.roomId;
          })
        )
      );
      return {
        rollNumber: st.rollNumber,
        name: st.name,
        deptCode: deptById.get(st.departmentId)?.code ?? st.departmentId,
        accommodation: st.accessibilityNeed,
        allocatedRooms: roomStrings.length > 0 ? roomStrings.join('; ') : 'Pending allocation',
      };
    });

  // Timetable Rows
  const timetableRows = filteredEntries.map((entry) => {
    const course = courseById.get(entry.courseId);
    const slot = slotById.get(entry.slotId);
    return {
      courseCode: course?.code ?? entry.courseId,
      courseTitle: course?.title ?? 'Course',
      deptCode: course ? deptById.get(course.departmentId)?.code ?? course.departmentId : '-',
      date: slot?.date ?? '-',
      session: slot?.session ?? '-',
      slotLabel: slot?.label ?? entry.slotId,
      enrolledCount: entry.enrolledCount,
      rooms: entry.roomAllocations
        .map((ra) => roomById.get(ra.roomId)?.code ?? ra.roomId)
        .join(', '),
    };
  });

  // Session Distribution
  const sessionDistribution = slots
    .filter((sl) => filteredSlotIds.has(sl.id))
    .map((sl) => {
      const coursesInSlot = filteredEntries.filter((e) => e.slotId === sl.id);
      const seatsInSlot = filteredSeatAllocs.filter((sa) => sa.slotId === sl.id);
      return {
        slotLabel: sl.label,
        date: sl.date,
        session: sl.session,
        coursesCount: coursesInSlot.length,
        seatsOccupied: seatsInSlot.length,
      };
    });

  // Preparation Gap Rows
  const gapRes = analyzeStudentPreparationGaps({
    students: filteredStudents,
    courses,
    departments:
      filters.departmentId === 'all'
        ? departments
        : departments.filter((d) => d.id === filters.departmentId),
    semesters: [],
    registrations,
    timetable,
    slots,
    policy,
  });

  const preparationGapRows = gapRes.departmentSummaries.map((ds) => ({
    deptCode: ds.deptCode,
    deptName: ds.deptName,
    studentCount: ds.studentCount,
    tightGapStudents: ds.tightGapStudentCount,
    minCalendarGapObserved:
      ds.minCalendarGapObserved !== null ? `${ds.minCalendarGapObserved} day(s)` : 'N/A',
    meanCalendarGap: ds.meanCalendarGap !== null ? `${ds.meanCalendarGap} day(s)` : 'N/A',
  }));

  // Honest Optimization Report — never fabricates solver duration or objective scores
  const latestRun = pastRuns[0] ?? null;
  let solverDurationMs: number | null = null;
  if (solverStatus?.startedAt && solverStatus.updatedAt && solverStatus.state === 'COMPLETED') {
    const diff =
      new Date(solverStatus.updatedAt).getTime() - new Date(solverStatus.startedAt).getTime();
    if (Number.isFinite(diff) && diff > 0) solverDurationMs = diff;
  }

  const optimization: OptimizationMetricsReport = {
    latestRunId: latestRun?.id ?? null,
    generatedAt: latestRun?.generatedAt ?? timetable?.generatedAt ?? null,
    policyVersion: latestRun?.policyVersion ?? timetable?.policyVersion ?? null,
    solverState: solverStatus?.state ?? (timetable ? 'COMPLETED' : 'NOT_RUN'),
    scheduledRatioText: timetable
      ? `${timetable.entries.length} / ${courses.length}`
      : `0 / ${courses.length}`,
    hardViolationsCount: validationReport ? validationReport.hardViolationsCount : null,
    softWarningsCount: validationReport ? validationReport.softWarningsCount : null,
    meanRoomUtilizationPercent: validationReport ? validationReport.averageRoomUtilization : null,
    solverDurationMs,
    objectiveScore: null, // Honest: active solver does not emit a scalar objective score
    notes:
      'Objective value is omitted because the active solver adapter reports constraint feasibility and room utilization rather than a weighted scalar objective.',
  };

  return {
    overview,
    roomUtilization,
    facultyWorkloads,
    taWorkloads,
    departmentExams,
    accessibilityAllocations,
    timetableRows,
    sessionDistribution,
    preparationGapRows,
    optimization,
  };
}

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildExcelCompatibleSpreadsheet<T extends object>(params: {
  meta: ReportMetadataEnvelope;
  records: T[];
  columns: Array<{ key: keyof T; label: string }>;
}): string {
  const { meta, records, columns } = params;
  const headerRows = `
    <tr><th colspan="${columns.length}" style="text-align:left;font-size:14pt;">${escapeHtml(meta.institutionName)} (${escapeHtml(meta.institutionCode)})</th></tr>
    <tr><td colspan="${columns.length}"><strong>Report:</strong> ${escapeHtml(meta.reportTitle)} | <strong>Session:</strong> ${escapeHtml(meta.academicSession)}</td></tr>
    <tr><td colspan="${columns.length}"><strong>Generated:</strong> ${escapeHtml(meta.generatedAt)} | <strong>Data Source:</strong> ${escapeHtml(meta.dataSource)}</td></tr>
    <tr><td colspan="${columns.length}"><strong>Filters:</strong> ${escapeHtml(meta.activeFiltersSummary)} | <strong>Validation:</strong> ${escapeHtml(meta.validationStatusSummary)}</td></tr>
    <tr><td colspan="${columns.length}"></td></tr>
  `;
  const thead = `<tr>${columns
    .map((c) => `<th style="background:#0B2545;color:#ffffff;">${escapeHtml(c.label)}</th>`)
    .join('')}</tr>`;
  const tbody = records
    .map(
      (row) =>
        `<tr>${columns
          .map((c) => {
            const raw = row[c.key];
            const safeText = sanitizeCsvCell(raw);
            return `<td>${escapeHtml(safeText)}</td>`;
          })
          .join('')}</tr>`
    )
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8" /></head><body><table border="1">${headerRows}${thead}${tbody}</table></body></html>`;
}

export function buildCsvWithMetadataHeader<T extends object>(params: {
  meta: ReportMetadataEnvelope;
  records: T[];
  columns: Array<keyof T>;
}): string {
  const { meta, records, columns } = params;
  const metaLines = [
    `# Institution,${sanitizeCsvCell(`${meta.institutionName} (${meta.institutionCode})`)}`,
    `# Report,${sanitizeCsvCell(meta.reportTitle)}`,
    `# Generated,${sanitizeCsvCell(meta.generatedAt)}`,
    `# DataSource,${sanitizeCsvCell(meta.dataSource)}`,
    `# Filters,${sanitizeCsvCell(meta.activeFiltersSummary)}`,
    `# ValidationStatus,${sanitizeCsvCell(meta.validationStatusSummary)}`,
    '',
  ];
  const headerLine = columns.map((k) => sanitizeCsvCell(String(k))).join(',');
  const dataLines = records.map((row) => columns.map((k) => sanitizeCsvCell(row[k])).join(','));
  return [...metaLines, headerLine, ...dataLines].join('\n');
}

export function buildJsonReportEnvelope<T>(meta: ReportMetadataEnvelope, data: T): string {
  return JSON.stringify({ metadata: meta, data }, null, 2);
}
