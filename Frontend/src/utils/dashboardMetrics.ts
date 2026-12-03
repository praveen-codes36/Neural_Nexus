import type {
  Course,
  DataMode,
  Department,
  ExaminationSlot,
  Faculty,
  FacultyAssignment,
  GenerationJob,
  HistoricalBaselineSnapshot,
  Policy,
  Registration,
  Room,
  RoomAllocation,
  SystemHealthState,
  TAAssignment,
  TeachingAssistant,
  Timetable,
  ValidationReport,
  Student,
} from '../types/domain';
import type { BackendProbeResult } from '../store/useActivityStore';

export type ReadinessStatus = 'Ready' | 'Attention' | 'Pending' | 'Failed';

export interface ReadinessItem {
  id:
    | 'dataset'
    | 'policy'
    | 'rooms'
    | 'faculty'
    | 'scheduling'
    | 'validation';
  label: string;
  status: ReadinessStatus;
  summary: string;
  targetRoute: string;
}

export interface KpiComparison {
  delta: number;
  label: string;
}

export function computeHistoricalComparison(
  currentValue: number,
  baseline: HistoricalBaselineSnapshot | null,
  field: keyof Omit<HistoricalBaselineSnapshot, 'capturedAt'>
): KpiComparison | null {
  if (!baseline) return null;
  const previous = baseline[field];
  const delta = currentValue - previous;
  const sign = delta > 0 ? '+' : '';
  return {
    delta,
    label:
      delta === 0
        ? 'No change vs prior snapshot'
        : `${sign}${delta} vs prior snapshot`,
  };
}

export function computeReadinessChecks(params: {
  departments: Department[];
  students: Student[];
  courses: Course[];
  registrations: Registration[];
  rooms: Room[];
  faculty: Faculty[];
  policy: Policy;
  timetable: Timetable | null;
  roomAllocations: RoomAllocation[];
  generationJob: GenerationJob;
  validationReport: ValidationReport | null;
}): ReadinessItem[] {
  const {
    departments,
    students,
    courses,
    registrations,
    rooms,
    faculty,
    policy,
    timetable,
    roomAllocations,
    generationJob,
    validationReport,
  } = params;

  const hasDataset =
    departments.length > 0 &&
    students.length > 0 &&
    courses.length > 0 &&
    registrations.length > 0;

  const datasetItem: ReadinessItem = {
    id: 'dataset',
    label: 'Dataset import status',
    status: hasDataset ? 'Ready' : students.length > 0 || courses.length > 0 ? 'Attention' : 'Pending',
    summary: hasDataset
      ? `${students.length} students · ${courses.length} courses · ${registrations.length} registrations`
      : 'Institutional dataset incomplete; import students, courses, and registrations.',
    targetRoute: '/students',
  };

  const policyValid =
    policy.invigilatorsPerRoom >= 1 &&
    policy.maxExamsPerDayPerStudent >= 1 &&
    policy.minPreparationGapDays >= 0;

  const policyItem: ReadinessItem = {
    id: 'policy',
    label: 'Policy configuration status',
    status: policyValid ? 'Ready' : 'Attention',
    summary: `Gap ≥ ${policy.minPreparationGapDays}d · ${policy.invigilatorsPerRoom} invigilators/room · Interleaving ${policy.enforceDepartmentInterleaving ? 'On' : 'Off'}`,
    targetRoute: '/policies',
  };

  const regularRooms = rooms.filter((r) => !r.isSickRoom);
  const sickRooms = rooms.filter((r) => r.isSickRoom);
  const accessibleRooms = rooms.filter((r) => r.accessible);
  const totalRegularCap = regularRooms.reduce((sum, r) => sum + r.capacity, 0);

  const roomStatus: ReadinessStatus =
    regularRooms.length === 0
      ? 'Failed'
      : accessibleRooms.length === 0 || sickRooms.length === 0
        ? 'Attention'
        : 'Ready';

  const roomsItem: ReadinessItem = {
    id: 'rooms',
    label: 'Room readiness',
    status: roomStatus,
    summary: `${regularRooms.length} regular halls (${totalRegularCap} seats) · ${accessibleRooms.length} accessible · ${sickRooms.length} sick room`,
    targetRoute: '/infrastructure',
  };

  const availableFaculty = faculty.filter((f) => f.available);
  const roomsUsedPerSlot = new Map<string, number>();
  for (const ra of roomAllocations) {
    roomsUsedPerSlot.set(ra.slotId, (roomsUsedPerSlot.get(ra.slotId) ?? 0) + 1);
  }
  const peakRoomsInSlot =
    roomsUsedPerSlot.size > 0 ? Math.max(...roomsUsedPerSlot.values()) : Math.min(regularRooms.length, 4);
  const requiredInPeakSlot = peakRoomsInSlot * policy.invigilatorsPerRoom;
  const facultySufficient =
    availableFaculty.length > 0 && availableFaculty.length >= requiredInPeakSlot;

  const facultyItem: ReadinessItem = {
    id: 'faculty',
    label: 'Faculty availability',
    status: availableFaculty.length === 0 ? 'Failed' : facultySufficient ? 'Ready' : 'Attention',
    summary: `${availableFaculty.length} of ${faculty.length} available · Peak slot needs ${requiredInPeakSlot}`,
    targetRoute: '/faculty',
  };

  let schedulingStatus: ReadinessStatus = 'Pending';
  let schedulingSummary = 'Schedule has not been generated yet.';
  if (generationJob.status === 'failed') {
    schedulingStatus = 'Failed';
    schedulingSummary = generationJob.errorMessage ?? 'Last generation run failed.';
  } else if (timetable) {
    if (timetable.unscheduledCourseIds.length === 0 && timetable.entries.length > 0) {
      schedulingStatus = 'Ready';
      schedulingSummary = `${timetable.entries.length} of ${courses.length} active courses placed`;
    } else {
      schedulingStatus = 'Attention';
      schedulingSummary = `${timetable.entries.length} placed · ${timetable.unscheduledCourseIds.length} unscheduled`;
    }
  }

  const schedulingItem: ReadinessItem = {
    id: 'scheduling',
    label: 'Scheduling status',
    status: schedulingStatus,
    summary: schedulingSummary,
    targetRoute: '/scheduling',
  };

  let validationStatus: ReadinessStatus = 'Pending';
  let validationSummary = 'Run validation or schedule generation to audit constraints.';
  if (validationReport) {
    if (validationReport.hardViolationsCount > 0) {
      validationStatus = 'Failed';
      validationSummary = `${validationReport.hardViolationsCount} hard violations · ${validationReport.softWarningsCount} soft warnings`;
    } else if (validationReport.softWarningsCount > 0) {
      validationStatus = 'Attention';
      validationSummary = `0 hard violations · ${validationReport.softWarningsCount} soft warnings`;
    } else {
      validationStatus = 'Ready';
      validationSummary = `All ${validationReport.totalChecksRun} constraint checks passed`;
    }
  }

  const validationItem: ReadinessItem = {
    id: 'validation',
    label: 'Validation status',
    status: validationStatus,
    summary: validationSummary,
    targetRoute: '/validation',
  };

  return [
    datasetItem,
    policyItem,
    roomsItem,
    facultyItem,
    schedulingItem,
    validationItem,
  ];
}

export interface RoomUtilizationChartPoint {
  code: string;
  name: string;
  avgUtilization: number;
  occupiedSeatSlots: number;
  capacity: number;
}

export interface WorkloadBucketPoint {
  bucket: string;
  count: number;
  capacityLabel: string;
}

export interface DepartmentExamChartPoint {
  code: string;
  name: string;
  scheduledCourses: number;
  totalCourses: number;
  sittings: number;
}

export function computeResourceUtilizationCharts(params: {
  departments: Department[];
  courses: Course[];
  registrations: Registration[];
  rooms: Room[];
  faculty: Faculty[];
  teachingAssistants: TeachingAssistant[];
  slots: ExaminationSlot[];
  timetable: Timetable | null;
  roomAllocations: RoomAllocation[];
  facultyAssignments: FacultyAssignment[];
  taAssignments: TAAssignment[];
  departmentFilter: string; // 'all' or deptId
  sessionFilter: 'all' | 'FN' | 'AN';
}) {
  const {
    departments,
    courses,
    registrations,
    rooms,
    faculty,
    teachingAssistants,
    slots,
    timetable,
    roomAllocations,
    facultyAssignments,
    taAssignments,
    departmentFilter,
    sessionFilter,
  } = params;

  const slotMap = new Map(slots.map((s) => [s.id, s]));
  const courseMap = new Map(courses.map((c) => [c.id, c]));

  const matchingSlotIds = new Set(
    slots
      .filter((s) => sessionFilter === 'all' || s.session === sessionFilter)
      .map((s) => s.id)
  );

  // 1. Classroom capacity utilization (filtered by session & optionally department courses present)
  const filteredAllocations = roomAllocations.filter((ra) => {
    if (!matchingSlotIds.has(ra.slotId)) return false;
    if (departmentFilter !== 'all') {
      return ra.courseIds.some((cid) => courseMap.get(cid)?.departmentId === departmentFilter);
    }
    return true;
  });

  const classroomUtilization: RoomUtilizationChartPoint[] = rooms.map((rm) => {
    const allocs = filteredAllocations.filter((ra) => ra.roomId === rm.id);
    const avgUtil =
      allocs.length > 0
        ? Math.round(allocs.reduce((s, a) => s + a.utilizationPercent, 0) / allocs.length)
        : 0;
    const occupiedSeatSlots = allocs.reduce((s, a) => s + a.assignedStudentCount, 0);
    return {
      code: rm.code,
      name: rm.name,
      avgUtilization: avgUtil,
      occupiedSeatSlots,
      capacity: rm.capacity,
    };
  });

  // 2. Faculty workload distribution (duties per faculty, filtered by department & session)
  const facFiltered = faculty.filter(
    (f) => departmentFilter === 'all' || f.departmentId === departmentFilter
  );
  const facDutyCounts = new Map<string, number>();
  for (const fa of facultyAssignments) {
    if (!matchingSlotIds.has(fa.slotId)) continue;
    facDutyCounts.set(fa.facultyId, (facDutyCounts.get(fa.facultyId) ?? 0) + 1);
  }
  const facultyBuckets = [
    { bucket: '0 duties', min: 0, max: 0, capacityLabel: 'Reserve pool' },
    { bucket: '1–2 duties', min: 1, max: 2, capacityLabel: 'Light load' },
    { bucket: '3–4 duties', min: 3, max: 4, capacityLabel: 'Balanced' },
    { bucket: '5+ duties', min: 5, max: 999, capacityLabel: 'Peak load' },
  ];
  const facultyWorkload: WorkloadBucketPoint[] = facultyBuckets.map((b) => ({
    bucket: b.bucket,
    capacityLabel: b.capacityLabel,
    count: facFiltered.filter((f) => {
      const c = facDutyCounts.get(f.id) ?? 0;
      return c >= b.min && c <= b.max;
    }).length,
  }));

  // 3. TA workload distribution
  const taFiltered = teachingAssistants.filter(
    (t) => departmentFilter === 'all' || t.departmentId === departmentFilter
  );
  const taDutyCounts = new Map<string, number>();
  for (const ta of taAssignments) {
    if (!matchingSlotIds.has(ta.slotId)) continue;
    taDutyCounts.set(ta.taId, (taDutyCounts.get(ta.taId) ?? 0) + 1);
  }
  const taBuckets = [
    { bucket: '0 duties', min: 0, max: 0, capacityLabel: 'Unassigned' },
    { bucket: '1–2 duties', min: 1, max: 2, capacityLabel: 'Standard' },
    { bucket: '3–4 duties', min: 3, max: 4, capacityLabel: 'Active' },
    { bucket: '5+ duties', min: 5, max: 999, capacityLabel: 'High load' },
  ];
  const taWorkload: WorkloadBucketPoint[] = taBuckets.map((b) => ({
    bucket: b.bucket,
    capacityLabel: b.capacityLabel,
    count: taFiltered.filter((t) => {
      const c = taDutyCounts.get(t.id) ?? 0;
      return c >= b.min && c <= b.max;
    }).length,
  }));

  // 4. Department-wise examination distribution
  const regsByCourse = new Map<string, number>();
  for (const r of registrations) {
    regsByCourse.set(r.courseId, (regsByCourse.get(r.courseId) ?? 0) + 1);
  }

  const scheduledEntries = (timetable?.entries ?? []).filter((entry) => {
    const sl = slotMap.get(entry.slotId);
    if (!sl) return false;
    return sessionFilter === 'all' || sl.session === sessionFilter;
  });

  const deptPool =
    departmentFilter === 'all'
      ? departments
      : departments.filter((d) => d.id === departmentFilter);

  const departmentDistribution: DepartmentExamChartPoint[] = deptPool.map((d) => {
    const deptCourses = courses.filter((c) => c.departmentId === d.id);
    const deptEntries = scheduledEntries.filter(
      (e) => courseMap.get(e.courseId)?.departmentId === d.id
    );
    const sittings = deptEntries.reduce(
      (sum, e) => sum + (regsByCourse.get(e.courseId) ?? e.enrolledCount),
      0
    );
    return {
      code: d.code,
      name: d.name,
      scheduledCourses: deptEntries.length,
      totalCourses: deptCourses.length,
      sittings,
    };
  });

  return {
    classroomUtilization,
    facultyWorkload,
    taWorkload,
    departmentDistribution,
  };
}

export interface TimelineDaySummary {
  dayIndex: number;
  date: string;
  fnCourses: number;
  anCourses: number;
  totalCourses: number;
  totalCandidates: number;
  conflictsCount: number;
}

export function computeExaminationTimeline(params: {
  slots: ExaminationSlot[];
  courses: Course[];
  timetable: Timetable | null;
  roomAllocations: RoomAllocation[];
  departmentFilter: string;
  sessionFilter: 'all' | 'FN' | 'AN';
}): TimelineDaySummary[] {
  const { slots, courses, timetable, roomAllocations, departmentFilter, sessionFilter } = params;
  const courseMap = new Map(courses.map((c) => [c.id, c]));

  const daysMap = new Map<number, { date: string; fnSlotId?: string; anSlotId?: string }>();
  for (const sl of slots) {
    const existing = daysMap.get(sl.dayIndex) ?? { date: sl.date };
    if (sl.session === 'FN') existing.fnSlotId = sl.id;
    else existing.anSlotId = sl.id;
    daysMap.set(sl.dayIndex, existing);
  }

  const entriesBySlot = new Map<string, number>();
  for (const entry of timetable?.entries ?? []) {
    const course = courseMap.get(entry.courseId);
    if (departmentFilter !== 'all' && course?.departmentId !== departmentFilter) continue;
    entriesBySlot.set(entry.slotId, (entriesBySlot.get(entry.slotId) ?? 0) + 1);
  }

  const candidatesBySlot = new Map<string, number>();
  const overflowBySlot = new Map<string, number>();
  for (const ra of roomAllocations) {
    if (
      departmentFilter !== 'all' &&
      !ra.courseIds.some((cid) => courseMap.get(cid)?.departmentId === departmentFilter)
    ) {
      continue;
    }
    candidatesBySlot.set(ra.slotId, (candidatesBySlot.get(ra.slotId) ?? 0) + ra.assignedStudentCount);
    if (ra.assignedStudentCount > ra.roomCapacity) {
      overflowBySlot.set(ra.slotId, (overflowBySlot.get(ra.slotId) ?? 0) + 1);
    }
  }

  return Array.from(daysMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([dayIndex, info]) => {
      const fnCourses =
        sessionFilter === 'AN' || !info.fnSlotId ? 0 : (entriesBySlot.get(info.fnSlotId) ?? 0);
      const anCourses =
        sessionFilter === 'FN' || !info.anSlotId ? 0 : (entriesBySlot.get(info.anSlotId) ?? 0);

      const fnCandidates =
        sessionFilter === 'AN' || !info.fnSlotId ? 0 : (candidatesBySlot.get(info.fnSlotId) ?? 0);
      const anCandidates =
        sessionFilter === 'FN' || !info.anSlotId ? 0 : (candidatesBySlot.get(info.anSlotId) ?? 0);

      const fnConflicts = info.fnSlotId ? (overflowBySlot.get(info.fnSlotId) ?? 0) : 0;
      const anConflicts = info.anSlotId ? (overflowBySlot.get(info.anSlotId) ?? 0) : 0;

      return {
        dayIndex,
        date: info.date,
        fnCourses,
        anCourses,
        totalCourses: fnCourses + anCourses,
        totalCandidates: fnCandidates + anCandidates,
        conflictsCount: fnConflicts + anConflicts,
      };
    });
}

export function evaluateSystemHealth(params: {
  dataMode: DataMode;
  apiBaseUrl: string;
  isChecking: boolean;
  probeResult: BackendProbeResult | null;
  lastSyncedAt: string | null;
}): SystemHealthState {
  const { dataMode, apiBaseUrl, isChecking, probeResult, lastSyncedAt } = params;

  if (isChecking) {
    return {
      backendStatus: 'checking',
      backendMessage: `Probing ${apiBaseUrl}/health...`,
      databaseStatus: 'checking',
      databaseMessage: 'Awaiting backend health payload',
      optimizerStatus: 'checking',
      optimizerMessage: 'Awaiting optimization service status',
      lastSyncedAt,
    };
  }

  if (dataMode === 'development-seed') {
    return {
      backendStatus: 'standby-seed',
      backendMessage: `Development Seed Mode active (Live API ${apiBaseUrl} not connected)`,
      databaseStatus: 'standby-seed',
      databaseMessage: 'Local in-memory seed store (not persisted to database)',
      optimizerStatus: 'connected',
      optimizerMessage: 'Local TypeScript constraint solver available',
      lastSyncedAt,
    };
  }

  if (!probeResult) {
    return {
      backendStatus: 'unknown',
      backendMessage: `Live API selected (${apiBaseUrl}); connection not yet verified`,
      databaseStatus: 'unknown',
      databaseMessage: 'Database state unknown until health check runs',
      optimizerStatus: 'unknown',
      optimizerMessage: 'Optimization service state unknown until health check runs',
      lastSyncedAt,
    };
  }

  if (!probeResult.reachable) {
    return {
      backendStatus: 'unavailable',
      backendMessage: probeResult.detail,
      databaseStatus: 'unavailable',
      databaseMessage: 'Unavailable while backend API is unreachable',
      optimizerStatus: 'unavailable',
      optimizerMessage: 'Unavailable while backend API is unreachable',
      lastSyncedAt,
    };
  }

  return {
    backendStatus: 'connected',
    backendMessage: `Connected to ${apiBaseUrl}`,
    databaseStatus:
      probeResult.databaseConnected === true
        ? 'connected'
        : probeResult.databaseConnected === false
          ? 'unavailable'
          : 'unknown',
    databaseMessage:
      probeResult.databaseConnected === true
        ? 'Database connection verified'
        : probeResult.databaseConnected === false
          ? 'Backend reported database disconnected'
          : 'Health endpoint did not report database status',
    optimizerStatus:
      probeResult.optimizerConnected === true
        ? 'connected'
        : probeResult.optimizerConnected === false
          ? 'unavailable'
          : 'unknown',
    optimizerMessage:
      probeResult.optimizerConnected === true
        ? 'Optimization service ready'
        : probeResult.optimizerConnected === false
          ? 'Optimization service reported unavailable'
          : 'Health endpoint did not report optimizer status',
    lastSyncedAt,
  };
}
