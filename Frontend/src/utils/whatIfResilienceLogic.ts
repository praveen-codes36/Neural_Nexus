import type {
  Course,
  DataMode,
  Department,
  ExaminationSlot,
  Faculty,
  FacultyAssignment,
  Policy,
  Registration,
  Room,
  RoomAllocation,
  Seat,
  SeatAllocation,
  Student,
  TAAssignment,
  TeachingAssistant,
  Timetable,
  ValidationReport,
} from '../types/domain';
import { runSchedulingPipeline, type SchedulingOutput } from './schedulerEngine';
import {
  runIndependentValidationAudit,
  type IndependentValidationResult,
  type ValidationCheckStatus,
} from './validationAnalysisLogic';

export type ScenarioDisruptionType =
  | 'faculty-unavailable'
  | 'ta-unavailable'
  | 'room-unavailable'
  | 'room-capacity-change'
  | 'session-unavailable';

export interface ScenarioDisruptionConfig {
  type: ScenarioDisruptionType;
  targetId: string;
  targetLabel: string;
  newRoomCapacity?: number;
  simMinGapDays?: number;
  simEnforceInterleaving?: boolean;
}

export interface ScenarioImpactSummary {
  disruptionSummary: string;
  affectedCoursesCount: number;
  affectedCourseCodes: string[];
  affectedRoomsCount: number;
  affectedRoomCodes: string[];
  affectedFacultyCount: number;
  affectedFacultyNames: string[];
  affectedTasCount: number;
  affectedTaNames: string[];
  affectedStudentsCount: number;
  impactedConstraints: string[];
  hasDirectImpact: boolean;
}

export interface ScenarioEntityChange {
  id: string;
  entityType: 'course-slot' | 'room-allocation' | 'faculty-duty' | 'ta-duty' | 'unscheduled';
  changeKind: 'removed' | 'added' | 'reassigned' | 'unscheduled';
  subjectCode: string;
  beforeValue: string;
  afterValue: string;
}

export interface ScenarioMetricsComparison {
  scheduledCourses: number;
  unscheduledCourses: number;
  roomsUsed: number;
  facultyDuties: number;
  taDuties: number;
  hardViolations: number;
  softWarnings: number;
  validationStatus: ValidationCheckStatus;
}

export interface ScenarioRepairResponse {
  scenarioId: string;
  originalGenerationId: string;
  executedAt: string;
  mode: DataMode;
  disruption: ScenarioDisruptionConfig;
  repairStatus: 'REPAIRED_VALID' | 'PARTIAL_OR_WARNINGS' | 'INFEASIBLE';
  repairSummary: string;
  beforeMetrics: ScenarioMetricsComparison;
  afterMetrics: ScenarioMetricsComparison;
  entityChanges: ScenarioEntityChange[];
  remainingShortages: string[];
  repairedOutput: SchedulingOutput;
  repairedValidation: IndependentValidationResult;
}

export interface ScenarioLocalContext {
  examinationId: string;
  originalGenerationId: string;
  students: Student[];
  courses: Course[];
  departments: Department[];
  registrations: Registration[];
  rooms: Room[];
  seats: Seat[];
  slots: ExaminationSlot[];
  faculty: Faculty[];
  teachingAssistants: TeachingAssistant[];
  policy: Policy;
  baselineTimetable: Timetable | null;
  baselineRoomAllocations: RoomAllocation[];
  baselineSeatAllocations: SeatAllocation[];
  baselineFacultyAssignments: FacultyAssignment[];
  baselineTaAssignments: TAAssignment[];
  baselineValidationReport: ValidationReport | null;
}

export function analyzeScenarioImpact(
  disruption: ScenarioDisruptionConfig,
  ctx: ScenarioLocalContext
): ScenarioImpactSummary {
  const courseById = new Map(ctx.courses.map((c) => [c.id, c]));
  const roomById = new Map(ctx.rooms.map((r) => [r.id, r]));
  const facById = new Map(ctx.faculty.map((f) => [f.id, f]));
  const taById = new Map(ctx.teachingAssistants.map((t) => [t.id, t]));

  const affectedCourseIds = new Set<string>();
  const affectedRoomIds = new Set<string>();
  const affectedFacultyIds = new Set<string>();
  const affectedTaIds = new Set<string>();
  const affectedStudentIds = new Set<string>();
  const impactedConstraints = new Set<string>();
  let disruptionSummary = '';

  if (disruption.type === 'room-unavailable') {
    const rm = roomById.get(disruption.targetId);
    disruptionSummary = `Simulate complete closure of room ${rm?.code ?? disruption.targetId} (${rm?.capacity ?? 0} seats).`;
    affectedRoomIds.add(disruption.targetId);
    for (const ra of ctx.baselineRoomAllocations) {
      if (ra.roomId === disruption.targetId) {
        ra.courseIds.forEach((cid) => affectedCourseIds.add(cid));
      }
    }
    for (const sa of ctx.baselineSeatAllocations) {
      if (sa.roomId === disruption.targetId) {
        affectedStudentIds.add(sa.studentId);
      }
    }
    for (const fa of ctx.baselineFacultyAssignments) {
      if (fa.roomId === disruption.targetId) affectedFacultyIds.add(fa.facultyId);
    }
    for (const ta of ctx.baselineTaAssignments) {
      if (ta.roomId === disruption.targetId) affectedTaIds.add(ta.taId);
    }
    impactedConstraints.add('Room Availability & Seat Capacity Ceiling');
    if (rm?.accessible) impactedConstraints.add('Ground-Floor Accessibility Capacity');
    if (rm?.isSickRoom) impactedConstraints.add('Dedicated Sick-Room Coverage');
  } else if (disruption.type === 'room-capacity-change') {
    const rm = roomById.get(disruption.targetId);
    const nextCap = Math.max(0, disruption.newRoomCapacity ?? Math.floor((rm?.capacity ?? 40) / 2));
    disruptionSummary = `Reduce usable capacity of ${rm?.code ?? disruption.targetId} from ${rm?.capacity ?? 0} to ${nextCap} seats.`;
    affectedRoomIds.add(disruption.targetId);
    for (const ra of ctx.baselineRoomAllocations) {
      if (ra.roomId === disruption.targetId && ra.assignedStudentCount > nextCap) {
        ra.courseIds.forEach((cid) => affectedCourseIds.add(cid));
      }
    }
    for (const sa of ctx.baselineSeatAllocations) {
      if (sa.roomId === disruption.targetId) {
        affectedStudentIds.add(sa.studentId);
      }
    }
    impactedConstraints.add('Room Capacity Ceiling & Seat Overflow');
  } else if (disruption.type === 'faculty-unavailable') {
    const fac = facById.get(disruption.targetId);
    disruptionSummary = `Mark faculty member ${fac?.name ?? disruption.targetId} (${fac?.designation ?? ''}) unavailable for invigilation.`;
    affectedFacultyIds.add(disruption.targetId);
    for (const fa of ctx.baselineFacultyAssignments) {
      if (fa.facultyId === disruption.targetId) {
        affectedRoomIds.add(fa.roomId);
        const ra = ctx.baselineRoomAllocations.find(
          (r) => r.roomId === fa.roomId && r.slotId === fa.slotId
        );
        ra?.courseIds.forEach((cid) => affectedCourseIds.add(cid));
      }
    }
    impactedConstraints.add('Faculty Invigilator Coverage & Quota Balance');
  } else if (disruption.type === 'ta-unavailable') {
    const ta = taById.get(disruption.targetId);
    disruptionSummary = `Mark Teaching Assistant ${ta?.name ?? disruption.targetId} (${ta?.program ?? ''}) unavailable.`;
    affectedTaIds.add(disruption.targetId);
    for (const a of ctx.baselineTaAssignments) {
      if (a.taId === disruption.targetId) {
        affectedRoomIds.add(a.roomId);
      }
    }
    impactedConstraints.add('TA Staffing Ratio & Max Workload Spread');
  } else if (disruption.type === 'session-unavailable') {
    const slot = ctx.slots.find((s) => s.id === disruption.targetId);
    disruptionSummary = `Declare session ${slot?.label ?? disruption.targetId} unavailable (emergency holiday/maintenance).`;
    for (const entry of ctx.baselineTimetable?.entries ?? []) {
      if (entry.slotId === disruption.targetId) {
        affectedCourseIds.add(entry.courseId);
      }
    }
    for (const sa of ctx.baselineSeatAllocations) {
      if (sa.slotId === disruption.targetId) {
        affectedStudentIds.add(sa.studentId);
        affectedRoomIds.add(sa.roomId);
      }
    }
    for (const fa of ctx.baselineFacultyAssignments) {
      if (fa.slotId === disruption.targetId) affectedFacultyIds.add(fa.facultyId);
    }
    for (const ta of ctx.baselineTaAssignments) {
      if (ta.slotId === disruption.targetId) affectedTaIds.add(ta.taId);
    }
    impactedConstraints.add('Timetable Slot Availability & Student Conflict Graph');
  }

  return {
    disruptionSummary,
    affectedCoursesCount: affectedCourseIds.size,
    affectedCourseCodes: Array.from(affectedCourseIds).map((cid) => courseById.get(cid)?.code ?? cid),
    affectedRoomsCount: affectedRoomIds.size,
    affectedRoomCodes: Array.from(affectedRoomIds).map((rid) => roomById.get(rid)?.code ?? rid),
    affectedFacultyCount: affectedFacultyIds.size,
    affectedFacultyNames: Array.from(affectedFacultyIds).map((fid) => facById.get(fid)?.name ?? fid),
    affectedTasCount: affectedTaIds.size,
    affectedTaNames: Array.from(affectedTaIds).map((tid) => taById.get(tid)?.name ?? tid),
    affectedStudentsCount: affectedStudentIds.size,
    impactedConstraints: Array.from(impactedConstraints),
    hasDirectImpact:
      affectedCourseIds.size > 0 ||
      affectedRoomIds.size > 0 ||
      affectedFacultyIds.size > 0 ||
      affectedTaIds.size > 0,
  };
}

export function executeLocalScenarioRepair(params: {
  disruption: ScenarioDisruptionConfig;
  context: ScenarioLocalContext;
}): ScenarioRepairResponse {
  const { disruption, context } = params;
  const executedAt = new Date().toISOString();

  // Mutate ONLY isolated shallow-cloned copies
  let nextRooms = context.rooms.map((r) => ({ ...r }));
  let nextSeats = context.seats.map((s) => ({ ...s }));
  let nextFaculty = context.faculty.map((f) => ({ ...f }));
  let nextTas = context.teachingAssistants.map((t) => ({ ...t }));
  let nextSlots = context.slots.map((s) => ({ ...s }));
  const nextPolicy: Policy = {
    ...context.policy,
    minPreparationGapDays:
      disruption.simMinGapDays !== undefined
        ? disruption.simMinGapDays
        : context.policy.minPreparationGapDays,
    enforceDepartmentInterleaving:
      disruption.simEnforceInterleaving !== undefined
        ? disruption.simEnforceInterleaving
        : context.policy.enforceDepartmentInterleaving,
  };

  if (disruption.type === 'room-unavailable') {
    nextRooms = nextRooms.filter((r) => r.id !== disruption.targetId);
    nextSeats = nextSeats.filter((s) => s.roomId !== disruption.targetId);
  } else if (disruption.type === 'room-capacity-change') {
    const targetCap = Math.max(0, disruption.newRoomCapacity ?? 20);
    nextRooms = nextRooms.map((r) =>
      r.id === disruption.targetId ? { ...r, capacity: targetCap } : r
    );
    const roomSeatIds = nextSeats
      .filter((s) => s.roomId === disruption.targetId)
      .sort((a, b) => a.row - b.row || a.column - b.column);
    let usableBudget = targetCap;
    const updatedSet = new Map<string, boolean>();
    for (const s of roomSeatIds) {
      if (usableBudget > 0) {
        updatedSet.set(s.id, true);
        usableBudget--;
      } else {
        updatedSet.set(s.id, false);
      }
    }
    nextSeats = nextSeats.map((s) =>
      s.roomId === disruption.targetId ? { ...s, usable: updatedSet.get(s.id) ?? false } : s
    );
  } else if (disruption.type === 'faculty-unavailable') {
    nextFaculty = nextFaculty.map((f) =>
      f.id === disruption.targetId ? { ...f, available: false } : f
    );
  } else if (disruption.type === 'ta-unavailable') {
    nextTas = nextTas.map((t) =>
      t.id === disruption.targetId ? { ...t, available: false } : t
    );
  } else if (disruption.type === 'session-unavailable') {
    nextSlots = nextSlots.filter((s) => s.id !== disruption.targetId);
  }

  const repairedOutput = runSchedulingPipeline({
    examinationId: `${context.examinationId}-repair`,
    mode: 'development-seed',
    students: context.students,
    courses: context.courses,
    registrations: context.registrations,
    rooms: nextRooms,
    seats: nextSeats,
    slots: nextSlots,
    faculty: nextFaculty,
    teachingAssistants: nextTas,
    policy: nextPolicy,
  });

  const repairedValidation = runIndependentValidationAudit({
    mode: 'development-seed',
    students: context.students,
    courses: context.courses,
    departments: context.departments,
    registrations: context.registrations,
    rooms: nextRooms,
    seats: nextSeats,
    slots: nextSlots,
    faculty: nextFaculty,
    teachingAssistants: nextTas,
    policy: nextPolicy,
    timetable: repairedOutput.timetable,
    roomAllocations: repairedOutput.roomAllocations,
    seatAllocations: repairedOutput.seatAllocations,
    facultyAssignments: repairedOutput.facultyAssignments,
    taAssignments: repairedOutput.taAssignments,
    lastValidatedAt: executedAt,
  });

  const baselineValidation = runIndependentValidationAudit({
    mode: 'development-seed',
    students: context.students,
    courses: context.courses,
    departments: context.departments,
    registrations: context.registrations,
    rooms: context.rooms,
    seats: context.seats,
    slots: context.slots,
    faculty: context.faculty,
    teachingAssistants: context.teachingAssistants,
    policy: context.policy,
    timetable: context.baselineTimetable,
    roomAllocations: context.baselineRoomAllocations,
    seatAllocations: context.baselineSeatAllocations,
    facultyAssignments: context.baselineFacultyAssignments,
    taAssignments: context.baselineTaAssignments,
    lastValidatedAt: executedAt,
  });

  // Compute structured before/after diffs
  const entityChanges: ScenarioEntityChange[] = [];
  const courseById = new Map(context.courses.map((c) => [c.id, c]));
  const slotById = new Map(context.slots.map((s) => [s.id, s]));
  const roomById = new Map(context.rooms.map((r) => [r.id, r]));
  const facById = new Map(context.faculty.map((f) => [f.id, f]));
  const taById = new Map(context.teachingAssistants.map((t) => [t.id, t]));

  const baseCourseSlot = new Map(
    (context.baselineTimetable?.entries ?? []).map((e) => [e.courseId, e.slotId])
  );
  const nextCourseSlot = new Map(
    repairedOutput.timetable.entries.map((e) => [e.courseId, e.slotId])
  );

  for (const c of context.courses) {
    const bSlot = baseCourseSlot.get(c.id);
    const nSlot = nextCourseSlot.get(c.id);
    if (bSlot && !nSlot) {
      entityChanges.push({
        id: `chg-course-${c.id}`,
        entityType: 'unscheduled',
        changeKind: 'unscheduled',
        subjectCode: c.code,
        beforeValue: slotById.get(bSlot)?.label ?? bSlot,
        afterValue: 'Unscheduled (Infeasible)',
      });
    } else if (bSlot !== nSlot) {
      entityChanges.push({
        id: `chg-course-${c.id}`,
        entityType: 'course-slot',
        changeKind: 'reassigned',
        subjectCode: c.code,
        beforeValue: bSlot ? slotById.get(bSlot)?.label ?? bSlot : 'Unscheduled',
        afterValue: nSlot ? slotById.get(nSlot)?.label ?? nSlot : 'Unscheduled',
      });
    }
  }

  // Room changes per course
  const baseCourseRooms = new Map<string, string>();
  for (const e of context.baselineTimetable?.entries ?? []) {
    baseCourseRooms.set(
      e.courseId,
      e.roomAllocations
        .map((r) => roomById.get(r.roomId)?.code ?? r.roomId)
        .sort()
        .join(', ')
    );
  }
  const nextCourseRooms = new Map<string, string>();
  for (const e of repairedOutput.timetable.entries) {
    nextCourseRooms.set(
      e.courseId,
      e.roomAllocations
        .map((r) => roomById.get(r.roomId)?.code ?? r.roomId)
        .sort()
        .join(', ')
    );
  }
  for (const c of context.courses) {
    const br = baseCourseRooms.get(c.id) ?? '';
    const nr = nextCourseRooms.get(c.id) ?? '';
    if (br !== nr && (br || nr)) {
      entityChanges.push({
        id: `chg-room-${c.id}`,
        entityType: 'room-allocation',
        changeKind: nr ? 'reassigned' : 'removed',
        subjectCode: c.code,
        beforeValue: br || 'None',
        afterValue: nr || 'None',
      });
    }
  }

  // Faculty duty diffs by slot+room
  const baseFacMap = new Map<string, string[]>();
  for (const fa of context.baselineFacultyAssignments) {
    const k = `${fa.slotId}::${fa.roomId}`;
    const arr = baseFacMap.get(k) ?? [];
    arr.push(facById.get(fa.facultyId)?.name ?? fa.facultyId);
    baseFacMap.set(k, arr);
  }
  const nextFacMap = new Map<string, string[]>();
  for (const fa of repairedOutput.facultyAssignments) {
    const k = `${fa.slotId}::${fa.roomId}`;
    const arr = nextFacMap.get(k) ?? [];
    arr.push(facById.get(fa.facultyId)?.name ?? fa.facultyId);
    nextFacMap.set(k, arr);
  }
  const allFacKeys = new Set([...baseFacMap.keys(), ...nextFacMap.keys()]);
  for (const key of allFacKeys) {
    const beforeStr = (baseFacMap.get(key) ?? []).sort().join(', ');
    const afterStr = (nextFacMap.get(key) ?? []).sort().join(', ');
    if (beforeStr !== afterStr) {
      const [slotId, roomId] = key.split('::');
      entityChanges.push({
        id: `chg-fac-${key}`,
        entityType: 'faculty-duty',
        changeKind: !afterStr ? 'removed' : !beforeStr ? 'added' : 'reassigned',
        subjectCode: `${roomById.get(roomId)?.code ?? roomId} (${slotById.get(slotId)?.label ?? slotId})`,
        beforeValue: beforeStr || 'Unassigned',
        afterValue: afterStr || 'Unassigned',
      });
    }
  }

  // TA duty diffs by slot+room
  const baseTaMap = new Map<string, string[]>();
  for (const ta of context.baselineTaAssignments) {
    const k = `${ta.slotId}::${ta.roomId}`;
    const arr = baseTaMap.get(k) ?? [];
    arr.push(taById.get(ta.taId)?.name ?? ta.taId);
    baseTaMap.set(k, arr);
  }
  const nextTaMap = new Map<string, string[]>();
  for (const ta of repairedOutput.taAssignments) {
    const k = `${ta.slotId}::${ta.roomId}`;
    const arr = nextTaMap.get(k) ?? [];
    arr.push(taById.get(ta.taId)?.name ?? ta.taId);
    nextTaMap.set(k, arr);
  }
  const allTaKeys = new Set([...baseTaMap.keys(), ...nextTaMap.keys()]);
  for (const key of allTaKeys) {
    const beforeStr = (baseTaMap.get(key) ?? []).sort().join(', ');
    const afterStr = (nextTaMap.get(key) ?? []).sort().join(', ');
    if (beforeStr !== afterStr) {
      const [slotId, roomId] = key.split('::');
      entityChanges.push({
        id: `chg-ta-${key}`,
        entityType: 'ta-duty',
        changeKind: !afterStr ? 'removed' : !beforeStr ? 'added' : 'reassigned',
        subjectCode: `${roomById.get(roomId)?.code ?? roomId} (${slotById.get(slotId)?.label ?? slotId})`,
        beforeValue: beforeStr || 'Unassigned',
        afterValue: afterStr || 'Unassigned',
      });
    }
  }

  const remainingShortages = repairedValidation.diagnostics.map((d) => d.calculationExplanation);
  const hasHardFails =
    repairedOutput.timetable.unscheduledCourseIds.length > 0 ||
    repairedOutput.validationReport.hardViolationsCount > 0 ||
    repairedValidation.counts.failed > 0;

  const repairStatus: ScenarioRepairResponse['repairStatus'] = hasHardFails
    ? 'INFEASIBLE'
    : repairedValidation.counts.warnings > 0
      ? 'PARTIAL_OR_WARNINGS'
      : 'REPAIRED_VALID';

  const repairSummary =
    repairStatus === 'REPAIRED_VALID'
      ? `Repair succeeded with 0 hard violations across ${entityChanges.length} modified assignment(s). Baseline schedule remains untouched.`
      : repairStatus === 'PARTIAL_OR_WARNINGS'
        ? `Repair avoided hard violations with ${repairedValidation.counts.warnings} soft warning(s) across ${entityChanges.length} updated assignment(s).`
        : `Repair could not satisfy all mandatory constraints (${repairedOutput.timetable.unscheduledCourseIds.length} unscheduled course(s), ${repairedValidation.counts.failed} failed validation check(s)).`;

  const beforeMetrics: ScenarioMetricsComparison = {
    scheduledCourses: context.baselineTimetable?.entries.length ?? 0,
    unscheduledCourses: context.baselineTimetable?.unscheduledCourseIds.length ?? 0,
    roomsUsed: new Set(context.baselineRoomAllocations.map((r) => r.roomId)).size,
    facultyDuties: context.baselineFacultyAssignments.length,
    taDuties: context.baselineTaAssignments.length,
    hardViolations: context.baselineValidationReport?.hardViolationsCount ?? 0,
    softWarnings: context.baselineValidationReport?.softWarningsCount ?? 0,
    validationStatus: baselineValidation.overallStatus,
  };

  const afterMetrics: ScenarioMetricsComparison = {
    scheduledCourses: repairedOutput.timetable.entries.length,
    unscheduledCourses: repairedOutput.timetable.unscheduledCourseIds.length,
    roomsUsed: new Set(repairedOutput.roomAllocations.map((r) => r.roomId)).size,
    facultyDuties: repairedOutput.facultyAssignments.length,
    taDuties: repairedOutput.taAssignments.length,
    hardViolations: repairedOutput.validationReport.hardViolationsCount,
    softWarnings: repairedOutput.validationReport.softWarningsCount,
    validationStatus: repairedValidation.overallStatus,
  };

  void courseById;

  return {
    scenarioId: `scen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    originalGenerationId: context.originalGenerationId,
    executedAt,
    mode: 'development-seed',
    disruption,
    repairStatus,
    repairSummary,
    beforeMetrics,
    afterMetrics,
    entityChanges,
    remainingShortages,
    repairedOutput,
    repairedValidation,
  };
}
