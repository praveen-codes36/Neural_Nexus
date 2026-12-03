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
} from '../types/domain';
import { applyRounding } from './policyEngine';
import { analyzeFacultyWorkloads, analyzeTaWorkloads, evaluateWorkloadFairness } from './dutyRosterLogic';
import { evaluateRoomAdjacency } from './seatingAnalysisLogic';
import { analyzeStudentPreparationGaps } from './preparationGapLogic';

export type ValidationCategoryCode = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';
export type ValidationCheckStatus = 'PASS' | 'FAIL' | 'WARNING' | 'NOT_CHECKED';
export type ValidationSeverityLevel = 'mandatory' | 'preference' | 'info';

export interface ValidationCheckItem {
  id: string;
  categoryCode: ValidationCategoryCode;
  categoryTitle: string;
  constraintName: string;
  description: string;
  status: ValidationCheckStatus;
  affectedCount: number;
  severity: ValidationSeverityLevel;
  lastValidatedAt: string;
  evidence: string;
  affectedEntityLabels: string[];
  targetRoute: string;
}

export interface ValidationCategorySummary {
  code: ValidationCategoryCode;
  title: string;
  subtitle: string;
  status: ValidationCheckStatus;
  totalChecks: number;
  passedCount: number;
  failedCount: number;
  warningCount: number;
  notCheckedCount: number;
  affectedRecordsCount: number;
}

export interface InfeasibilityDiagnosticItem {
  id: string;
  categoryCode: ValidationCategoryCode;
  affectedConstraint: string;
  isMandatoryPolicy: boolean;
  requiredCount: number;
  availableCount: number;
  shortageCount: number;
  unitLabel: string;
  calculationExplanation: string;
  relatedExamsAndSessions: string[];
  relevantDepartments: string[];
  sourceRecords: string[];
  fixSuggestions: Array<{
    title: string;
    detail: string;
    route: string;
    modifiesMandatoryRule: false;
  }>;
}

export type ConstraintGraphNodeType = 'policy' | 'exam' | 'room' | 'faculty' | 'ta';

export interface ConstraintGraphNode {
  id: string;
  type: ConstraintGraphNodeType;
  code: string;
  label: string;
  detail: string;
  status: ValidationCheckStatus;
  x: number;
  y: number;
  targetRoute: string;
  metadata: Record<string, string | number>;
}

export interface ConstraintGraphEdge {
  id: string;
  fromId: string;
  toId: string;
  kind: 'student-conflict' | 'room-assignment' | 'invigilation' | 'ta-support' | 'policy-violation';
  label: string;
  isConflict: boolean;
}

export interface ConstraintGraphData {
  nodes: ConstraintGraphNode[];
  edges: ConstraintGraphEdge[];
  activeConflictCount: number;
}

export interface IndependentValidationResult {
  id: string;
  validatedAt: string;
  sourceMode: DataMode;
  overallStatus: ValidationCheckStatus;
  categories: ValidationCategorySummary[];
  checks: ValidationCheckItem[];
  diagnostics: InfeasibilityDiagnosticItem[];
  graph: ConstraintGraphData;
  counts: {
    passed: number;
    failed: number;
    warnings: number;
    notChecked: number;
  };
}

export interface ValidationDatasetContext {
  mode: DataMode;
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
  timetable: Timetable | null;
  roomAllocations: RoomAllocation[];
  seatAllocations: SeatAllocation[];
  facultyAssignments: FacultyAssignment[];
  taAssignments: TAAssignment[];
  lastValidatedAt?: string;
}

export function deriveCategoryStatus(statuses: ValidationCheckStatus[]): ValidationCheckStatus {
  if (statuses.some((s) => s === 'FAIL')) return 'FAIL';
  if (statuses.some((s) => s === 'WARNING')) return 'WARNING';
  if (statuses.length === 0 || statuses.every((s) => s === 'NOT_CHECKED')) return 'NOT_CHECKED';
  if (statuses.some((s) => s === 'NOT_CHECKED')) return 'NOT_CHECKED';
  return 'PASS';
}

export function runIndependentValidationAudit(
  ctx: ValidationDatasetContext
): IndependentValidationResult {
  const validatedAt = ctx.lastValidatedAt ?? new Date().toISOString();
  const hasSchedule = Boolean(ctx.timetable && ctx.timetable.entries.length > 0);
  const hasSeating = ctx.seatAllocations.length > 0;
  const hasRooms = ctx.roomAllocations.length > 0;

  const deptById = new Map(ctx.departments.map((d) => [d.id, d]));
  const courseById = new Map(ctx.courses.map((c) => [c.id, c]));
  const slotById = new Map(ctx.slots.map((s) => [s.id, s]));
  const roomById = new Map(ctx.rooms.map((r) => [r.id, r]));
  const studentById = new Map(ctx.students.map((s) => [s.id, s]));
  const facById = new Map(ctx.faculty.map((f) => [f.id, f]));
  const taById = new Map(ctx.teachingAssistants.map((t) => [t.id, t]));

  const checks: ValidationCheckItem[] = [];
  const diagnostics: InfeasibilityDiagnosticItem[] = [];

  // =========================================================================
  // A. STUDENT CONFLICTS
  // =========================================================================
  const courseToSlotId = new Map((ctx.timetable?.entries ?? []).map((e) => [e.courseId, e.slotId]));
  const studentRegs = new Map<string, string[]>();
  for (const r of ctx.registrations) {
    const arr = studentRegs.get(r.studentId) ?? [];
    if (!arr.includes(r.courseId)) arr.push(r.courseId);
    studentRegs.set(r.studentId, arr);
  }

  let clashInstances = 0;
  const clashLabels: string[] = [];
  const clashDeptSet = new Set<string>();
  const clashCourseIds = new Set<string>();

  if (hasSchedule) {
    for (const [stId, cIds] of studentRegs.entries()) {
      const st = studentById.get(stId);
      if (!st || st.status !== 'active') continue;
      const slotGrouped = new Map<string, string[]>();
      for (const cid of cIds) {
        const sid = courseToSlotId.get(cid);
        if (!sid) continue;
        const arr = slotGrouped.get(sid) ?? [];
        arr.push(cid);
        slotGrouped.set(sid, arr);
      }
      for (const [sid, collidedCourses] of slotGrouped.entries()) {
        if (collidedCourses.length > 1) {
          clashInstances++;
          const slot = slotById.get(sid);
          const courseNames = collidedCourses.map((c) => courseById.get(c)?.code ?? c).join(' & ');
          clashLabels.push(`${st.rollNumber} (${courseNames} in ${slot?.label ?? sid})`);
          clashDeptSet.add(deptById.get(st.departmentId)?.code ?? st.departmentId);
          collidedCourses.forEach((cid) => clashCourseIds.add(cid));
        }
      }
    }
  }

  const unscheduledIds = ctx.timetable?.unscheduledCourseIds ?? [];
  checks.push({
    id: 'chk-a-student-overlap',
    categoryCode: 'A',
    categoryTitle: 'Student Conflicts',
    constraintName: 'Zero Overlapping Student Examinations',
    description: 'No active student may be scheduled for two courses in the same examination slot.',
    status: !hasSchedule ? 'NOT_CHECKED' : clashInstances > 0 ? 'FAIL' : 'PASS',
    affectedCount: clashInstances,
    severity: 'mandatory',
    lastValidatedAt: validatedAt,
    evidence: !hasSchedule
      ? 'No active timetable generated; student overlap check cannot be completed.'
      : clashInstances === 0
        ? `Audited ${ctx.registrations.length} registrations across ${ctx.timetable?.entries.length ?? 0} scheduled courses with 0 clashes.`
        : `${clashInstances} student-slot overlap conflict(s) detected.`,
    affectedEntityLabels: clashLabels.slice(0, 10),
    targetRoute: '/timetable',
  });

  if (hasSchedule && unscheduledIds.length > 0) {
    checks.push({
      id: 'chk-a-unscheduled',
      categoryCode: 'A',
      categoryTitle: 'Student Conflicts',
      constraintName: 'Complete Course Coverage',
      description: 'All registered courses must be assigned to a valid examination slot.',
      status: 'FAIL',
      affectedCount: unscheduledIds.length,
      severity: 'mandatory',
      lastValidatedAt: validatedAt,
      evidence: `${unscheduledIds.length} registered course(s) remain unscheduled.`,
      affectedEntityLabels: unscheduledIds
        .slice(0, 10)
        .map((cid) => courseById.get(cid)?.code ?? cid),
      targetRoute: '/scheduling',
    });

    diagnostics.push({
      id: 'diag-unscheduled-courses',
      categoryCode: 'A',
      affectedConstraint: 'Complete Course Coverage & Non-Overlapping Slot Assignment',
      isMandatoryPolicy: true,
      requiredCount: ctx.courses.length,
      availableCount: ctx.timetable?.entries.length ?? 0,
      shortageCount: unscheduledIds.length,
      unitLabel: 'course slots',
      calculationExplanation: `${ctx.courses.length} active courses require conflict-free slots, but only ${ctx.timetable?.entries.length ?? 0} courses could be placed (${unscheduledIds.length} unscheduled).`,
      relatedExamsAndSessions: unscheduledIds.slice(0, 6).map((cid) => courseById.get(cid)?.code ?? cid),
      relevantDepartments: Array.from(
        new Set(
          unscheduledIds
            .map((cid) => courseById.get(cid)?.departmentId)
            .filter((d): d is string => Boolean(d))
            .map((did) => deptById.get(did)?.code ?? did)
        )
      ),
      sourceRecords: unscheduledIds.slice(0, 6).map((cid) => courseById.get(cid)?.title ?? cid),
      fixSuggestions: [
        {
          title: 'Extend Examination Calendar Window',
          detail: 'Increase active examination dates or add a second daily session in Policies.',
          route: '/policies',
          modifiesMandatoryRule: false,
        },
        {
          title: 'Expand Concurrent Hall Capacity',
          detail: 'Enable additional rooms in Rooms & Infrastructure to absorb concurrent cohorts.',
          route: '/infrastructure',
          modifiesMandatoryRule: false,
        },
      ],
    });
  }

  // Gap subcheck in A for visibility
  const gapAnalysis = hasSchedule
    ? analyzeStudentPreparationGaps({
        students: ctx.students,
        courses: ctx.courses,
        departments: ctx.departments,
        semesters: [],
        registrations: ctx.registrations,
        timetable: ctx.timetable,
        slots: ctx.slots,
        policy: ctx.policy,
      })
    : null;
  const tightStudents = gapAnalysis
    ? gapAnalysis.studentAnalyses.filter((a) => !a.meetsPolicyMinGap)
    : [];
  const isStrictGap = ctx.policy.mandatoryRules.enforceStrictPreparationGap;
  checks.push({
    id: 'chk-a-prep-gap',
    categoryCode: 'A',
    categoryTitle: 'Student Conflicts',
    constraintName: `Minimum Preparation Gap (${ctx.policy.minPreparationGapDays} day(s))`,
    description: 'Measures whether consecutive exams respect the configured minimum preparation gap.',
    status: !hasSchedule
      ? 'NOT_CHECKED'
      : tightStudents.length === 0
        ? 'PASS'
        : isStrictGap
          ? 'FAIL'
          : 'WARNING',
    affectedCount: tightStudents.length,
    severity: isStrictGap ? 'mandatory' : 'preference',
    lastValidatedAt: validatedAt,
    evidence: !hasSchedule
      ? 'Awaiting timetable generation.'
      : tightStudents.length === 0
        ? `All students satisfy minimum ${ctx.policy.minPreparationGapDays}-day calendar preparation gap.`
        : `${tightStudents.length} student(s) have transitions tighter than ${ctx.policy.minPreparationGapDays} day(s).`,
    affectedEntityLabels: tightStudents.slice(0, 8).map((s) => s.student.rollNumber),
    targetRoute: '/preparation-gap',
  });

  // =========================================================================
  // B. SEATING ADJACENCY (Horizontal, Vertical, Department Separation)
  // =========================================================================
  let horizViolations = 0;
  let vertViolations = 0;
  const horizLabels: string[] = [];
  const vertLabels: string[] = [];
  const allocsBySlotRoom = new Map<string, SeatAllocation[]>();

  for (const sa of ctx.seatAllocations) {
    const key = `${sa.slotId}::${sa.roomId}`;
    const arr = allocsBySlotRoom.get(key) ?? [];
    arr.push(sa);
    allocsBySlotRoom.set(key, arr);
  }

  for (const [key, allocs] of allocsBySlotRoom.entries()) {
    const [slotId, roomId] = key.split('::');
    const rm = roomById.get(roomId);
    const audit = evaluateRoomAdjacency({
      room: rm,
      seats: ctx.seats.filter((s) => s.roomId === roomId),
      allocations: allocs,
      departments: ctx.departments,
      policy: ctx.policy,
    });
    horizViolations += audit.horizontalViolations.length;
    vertViolations += audit.verticalViolations.length;
    if (audit.horizontalViolations.length > 0) {
      horizLabels.push(
        `${rm?.code ?? roomId} (${slotById.get(slotId)?.label ?? slotId}): ${audit.horizontalViolations.length} pair(s)`
      );
    }
    if (audit.verticalViolations.length > 0) {
      vertLabels.push(
        `${rm?.code ?? roomId} (${slotById.get(slotId)?.label ?? slotId}): ${audit.verticalViolations.length} pair(s)`
      );
    }
  }

  const strictAdj = ctx.policy.mandatoryRules.enforceStrictSeatAdjacency;
  checks.push({
    id: 'chk-b-horizontal',
    categoryCode: 'B',
    categoryTitle: 'Seating Adjacency',
    constraintName: 'Horizontal Same-Department Separation',
    description: 'Adjacent side-by-side seats in a row should belong to different departments.',
    status: !hasSeating
      ? 'NOT_CHECKED'
      : horizViolations === 0
        ? 'PASS'
        : strictAdj
          ? 'FAIL'
          : 'WARNING',
    affectedCount: horizViolations,
    severity: strictAdj ? 'mandatory' : 'preference',
    lastValidatedAt: validatedAt,
    evidence: !hasSeating
      ? 'No seat matrix generated yet.'
      : horizViolations === 0
        ? 'Zero horizontal same-department pairs across all active rooms.'
        : `${horizViolations} horizontal same-department pair(s) found (usually single-department slot saturation).`,
    affectedEntityLabels: horizLabels.slice(0, 8),
    targetRoute: '/seating',
  });

  checks.push({
    id: 'chk-b-vertical',
    categoryCode: 'B',
    categoryTitle: 'Seating Adjacency',
    constraintName: 'Vertical Same-Department Separation',
    description: 'Front-to-back column neighbors should avoid matching departments when mixed cohorts exist.',
    status: !hasSeating
      ? 'NOT_CHECKED'
      : vertViolations === 0
        ? 'PASS'
        : strictAdj
          ? 'FAIL'
          : 'WARNING',
    affectedCount: vertViolations,
    severity: strictAdj ? 'mandatory' : 'preference',
    lastValidatedAt: validatedAt,
    evidence: !hasSeating
      ? 'No seat matrix generated yet.'
      : vertViolations === 0
        ? 'Zero vertical same-department pairs detected.'
        : `${vertViolations} vertical same-department column pair(s) detected.`,
    affectedEntityLabels: vertLabels.slice(0, 8),
    targetRoute: '/seating',
  });

  // =========================================================================
  // C. DEPARTMENT MIXING
  // =========================================================================
  let singleDeptRoomsCount = 0;
  const singleDeptLabels: string[] = [];
  if (hasSeating) {
    for (const [key, allocs] of allocsBySlotRoom.entries()) {
      const [slotId, roomId] = key.split('::');
      const rm = roomById.get(roomId);
      if (rm?.isSickRoom || allocs.length < 4) continue;
      const depts = new Set(allocs.map((a) => a.departmentId));
      if (depts.size < 2) {
        singleDeptRoomsCount++;
        singleDeptLabels.push(`${rm?.code ?? roomId} (${slotById.get(slotId)?.label ?? slotId})`);
      }
    }
  }
  const strictMixing = ctx.policy.mandatoryRules.enforceStrictDepartmentMixing;
  checks.push({
    id: 'chk-c-dept-mixing',
    categoryCode: 'C',
    categoryTitle: 'Department Mixing',
    constraintName: 'Multi-Department Interleaving per Active Room',
    description: 'Regular rooms with >= 4 seated candidates should mix multiple departments when cohort diversity allows.',
    status: !hasSeating
      ? 'NOT_CHECKED'
      : singleDeptRoomsCount === 0
        ? 'PASS'
        : strictMixing
          ? 'FAIL'
          : 'WARNING',
    affectedCount: singleDeptRoomsCount,
    severity: strictMixing ? 'mandatory' : 'preference',
    lastValidatedAt: validatedAt,
    evidence: !hasSeating
      ? 'No seat allocations present to inspect room mixing.'
      : singleDeptRoomsCount === 0
        ? 'All active regular rooms achieved multi-department interleaving.'
        : `${singleDeptRoomsCount} room-slot(s) contain candidates from only one department.`,
    affectedEntityLabels: singleDeptLabels.slice(0, 8),
    targetRoute: '/seating',
  });

  // =========================================================================
  // D. FACULTY QUOTAS (Regular, Reserve, Designation Eligibility)
  // =========================================================================
  const facWorkloads = analyzeFacultyWorkloads({
    faculty: ctx.faculty,
    facultyAssignments: ctx.facultyAssignments,
    slots: ctx.slots,
    rooms: ctx.rooms,
    departments: ctx.departments,
    policy: ctx.policy,
  });

  const hasFacultyDuties = ctx.facultyAssignments.length > 0;
  const quotaByDesig = new Map(
    ctx.policy.facultyQuotas.map((q) => [q.designation.trim().toLowerCase(), q])
  );

  const regularQuotaBreaches = facWorkloads.filter(
    (w) => w.designationRegularQuota !== null && w.regularDuties + w.sickRoomDuties > w.designationRegularQuota
  );
  const reserveQuotaBreaches = facWorkloads.filter(
    (w) => w.designationReserveQuota !== null && w.reserveDuties > w.designationReserveQuota
  );
  const eligibilityBreaches = facWorkloads.filter((w) => {
    const q = quotaByDesig.get(w.faculty.designation.trim().toLowerCase());
    const policyIneligible = q ? !q.eligible || !q.active : false;
    return w.totalDuties > 0 && (w.faculty.eligibleForInvigilation === false || policyIneligible);
  });

  const requiredFacDuties = ctx.roomAllocations.length * ctx.policy.invigilatorsPerRoom;
  const totalEligibleFacCapacity = ctx.faculty
    .filter((f) => {
      if (!f.available || f.eligibleForInvigilation === false) return false;
      const q = quotaByDesig.get(f.designation.trim().toLowerCase());
      if (q && (!q.eligible || !q.active)) return false;
      return true;
    })
    .reduce((sum, f) => {
      const q = quotaByDesig.get(f.designation.trim().toLowerCase());
      return sum + Math.min(f.maxInvigilationDuties, q?.regularDutyQuota ?? f.maxInvigilationDuties);
    }, 0);

  checks.push({
    id: 'chk-d-regular-quota',
    categoryCode: 'D',
    categoryTitle: 'Faculty Quotas',
    constraintName: 'Regular & Sick-Room Duty Quota Ceiling',
    description: 'Assigned regular invigilation duties must stay within each faculty designation cap.',
    status: !hasRooms
      ? 'NOT_CHECKED'
      : regularQuotaBreaches.length > 0 || (hasRooms && ctx.facultyAssignments.length < requiredFacDuties)
        ? ctx.policy.mandatoryRules.enforceFacultyQuotaCaps
          ? 'FAIL'
          : 'WARNING'
        : 'PASS',
    affectedCount:
      regularQuotaBreaches.length > 0
        ? regularQuotaBreaches.length
        : Math.max(0, requiredFacDuties - ctx.facultyAssignments.length),
    severity: ctx.policy.mandatoryRules.enforceFacultyQuotaCaps ? 'mandatory' : 'preference',
    lastValidatedAt: validatedAt,
    evidence: !hasRooms
      ? 'No active room allocations exist to audit invigilator staffing.'
      : regularQuotaBreaches.length > 0
        ? `${regularQuotaBreaches.length} faculty member(s) exceed designation regular quota.`
        : ctx.facultyAssignments.length < requiredFacDuties
          ? `${requiredFacDuties} faculty invigilation duties required, but only ${ctx.facultyAssignments.length} assigned.`
          : `All ${ctx.facultyAssignments.length} invigilation assignments fall within regular quota limits.`,
    affectedEntityLabels: regularQuotaBreaches.map((w) => `${w.faculty.name} (${w.regularDuties}/${w.designationRegularQuota})`),
    targetRoute: '/duties',
  });

  checks.push({
    id: 'chk-d-reserve-quota',
    categoryCode: 'D',
    categoryTitle: 'Faculty Quotas',
    constraintName: 'Reserve / Relief Duty Quota Compliance',
    description: 'Reserve and relief squad duties must not exceed designation reserve duty caps.',
    status: !hasFacultyDuties ? 'NOT_CHECKED' : reserveQuotaBreaches.length > 0 ? 'FAIL' : 'PASS',
    affectedCount: reserveQuotaBreaches.length,
    severity: 'mandatory',
    lastValidatedAt: validatedAt,
    evidence: !hasFacultyDuties
      ? 'No faculty duty assignments recorded.'
      : reserveQuotaBreaches.length === 0
        ? 'All reserve duty counts satisfy designation reserve caps.'
        : `${reserveQuotaBreaches.length} faculty member(s) exceed reserve duty limit.`,
    affectedEntityLabels: reserveQuotaBreaches.map((w) => w.faculty.name),
    targetRoute: '/duties',
  });

  checks.push({
    id: 'chk-d-eligibility',
    categoryCode: 'D',
    categoryTitle: 'Faculty Quotas',
    constraintName: 'Designation-Based Invigilation Eligibility',
    description: 'Only faculty with eligible designations and verified invigilation clearance may be rostered.',
    status: !hasFacultyDuties ? 'NOT_CHECKED' : eligibilityBreaches.length > 0 ? 'FAIL' : 'PASS',
    affectedCount: eligibilityBreaches.length,
    severity: 'mandatory',
    lastValidatedAt: validatedAt,
    evidence: !hasFacultyDuties
      ? 'Awaiting faculty roster allocation.'
      : eligibilityBreaches.length === 0
        ? '100% of assigned invigilators satisfy designation and eligibility rules.'
        : `${eligibilityBreaches.length} ineligible faculty assignment(s) detected.`,
    affectedEntityLabels: eligibilityBreaches.map((w) => w.faculty.name),
    targetRoute: '/faculty',
  });

  if (hasRooms && ctx.facultyAssignments.length < requiredFacDuties) {
    diagnostics.push({
      id: 'diag-faculty-shortage',
      categoryCode: 'D',
      affectedConstraint: 'Faculty Invigilation Staffing vs Designation Quotas',
      isMandatoryPolicy: ctx.policy.mandatoryRules.enforceFacultyQuotaCaps,
      requiredCount: requiredFacDuties,
      availableCount: ctx.facultyAssignments.length,
      shortageCount: requiredFacDuties - ctx.facultyAssignments.length,
      unitLabel: 'faculty duties',
      calculationExplanation: `${requiredFacDuties} faculty invigilation duties are required (${ctx.roomAllocations.length} active room-slots × ${ctx.policy.invigilatorsPerRoom} invigilators/room), while ${ctx.facultyAssignments.length} eligible assignments are scheduled (cumulative eligible capacity: ${totalEligibleFacCapacity}).`,
      relatedExamsAndSessions: ctx.roomAllocations
        .slice(0, 5)
        .map((ra) => `${roomById.get(ra.roomId)?.code ?? ra.roomId} · ${slotById.get(ra.slotId)?.label ?? ra.slotId}`),
      relevantDepartments: Array.from(new Set(ctx.departments.map((d) => d.code))).slice(0, 6),
      sourceRecords: ['Faculty Roster', 'Policies -> Faculty Quotas'],
      fixSuggestions: [
        {
          title: 'Restore Faculty Availability / Update Leave Dates',
          detail: 'Verify whether unavailable faculty can be cleared for examination dates.',
          route: '/faculty',
          modifiesMandatoryRule: false,
        },
        {
          title: 'Consolidate Room-Slots',
          detail: 'Reduce active concurrent rooms where partial capacity sits unused.',
          route: '/seating',
          modifiesMandatoryRule: false,
        },
      ],
    });
  }

  // =========================================================================
  // E. TA FAIRNESS (Staffing, Workload Distribution, Max Workload Difference)
  // =========================================================================
  const taWorkloads = analyzeTaWorkloads({
    teachingAssistants: ctx.teachingAssistants,
    taAssignments: ctx.taAssignments,
    slots: ctx.slots,
    rooms: ctx.rooms,
    departments: ctx.departments,
    policy: ctx.policy,
  });
  const fairness = evaluateWorkloadFairness({
    facultySummaries: facWorkloads,
    taSummaries: taWorkloads,
    policy: ctx.policy,
  });

  let requiredTaDuties = 0;
  for (const ra of ctx.roomAllocations) {
    const rm = roomById.get(ra.roomId);
    const ratioNeed =
      rm && rm.capacity > 0
        ? applyRounding(
            rm.capacity / Math.max(1, ctx.policy.taConfig.seatsPerTa),
            ctx.policy.taConfig.roundingMethod
          )
        : ctx.policy.taPerRoom;
    requiredTaDuties += Math.max(ctx.policy.taPerRoom, ratioNeed);
  }

  const taShortage = Math.max(0, requiredTaDuties - ctx.taAssignments.length);
  const taOverLimit = taWorkloads.filter((t) => t.exceedsLimit);
  const strictTaFairness = ctx.policy.mandatoryRules.enforceTaWorkloadFairness;

  checks.push({
    id: 'chk-e-ta-staffing',
    categoryCode: 'E',
    categoryTitle: 'TA Fairness',
    constraintName: `TA Ratio Staffing (1 TA per ${ctx.policy.taConfig.seatsPerTa} seats, ${ctx.policy.taConfig.roundingMethod})`,
    description: 'Every active room-slot must meet the policy TA staffing requirement.',
    status: !hasRooms
      ? 'NOT_CHECKED'
      : taShortage > 0
        ? strictTaFairness
          ? 'FAIL'
          : 'WARNING'
        : 'PASS',
    affectedCount: taShortage,
    severity: strictTaFairness ? 'mandatory' : 'preference',
    lastValidatedAt: validatedAt,
    evidence: !hasRooms
      ? 'No active room allocations to compute TA staffing demand.'
      : taShortage === 0
        ? `${ctx.taAssignments.length} TA shifts meet all ${requiredTaDuties} required room-slot duties.`
        : `${requiredTaDuties} TA duties are required, but only ${ctx.taAssignments.length} eligible assignments are available.`,
    affectedEntityLabels: taShortage > 0 ? [`Shortage: ${taShortage} TA duty shift(s)`] : [],
    targetRoute: '/teaching-assistants',
  });

  if (hasRooms && taShortage > 0) {
    diagnostics.push({
      id: 'diag-ta-shortage',
      categoryCode: 'E',
      affectedConstraint: 'TA Ratio Staffing & Maximum Duty Cap',
      isMandatoryPolicy: strictTaFairness,
      requiredCount: requiredTaDuties,
      availableCount: ctx.taAssignments.length,
      shortageCount: taShortage,
      unitLabel: 'TA duties',
      calculationExplanation: `${requiredTaDuties} TA duties are required, but only ${ctx.taAssignments.length} eligible assignments are available.`,
      relatedExamsAndSessions: ctx.roomAllocations
        .slice(0, 5)
        .map((ra) => `${roomById.get(ra.roomId)?.code ?? ra.roomId} · ${slotById.get(ra.slotId)?.label ?? ra.slotId}`),
      relevantDepartments: Array.from(new Set(ctx.departments.map((d) => d.code))).slice(0, 6),
      sourceRecords: [
        `${ctx.teachingAssistants.filter((t) => t.available).length} available TAs`,
        `Policy TA ratio 1:${ctx.policy.taConfig.seatsPerTa} (${ctx.policy.taConfig.roundingMethod})`,
      ],
      fixSuggestions: [
        {
          title: 'Onboard / Clear Additional Teaching Assistants',
          detail: 'Enable additional PhD/MTech TAs or verify availability dates in Teaching Assistants.',
          route: '/teaching-assistants',
          modifiesMandatoryRule: false,
        },
        {
          title: 'Adjust TA Ratio Preference (Non-Mandatory Parameter)',
          detail: 'Review seats-per-TA ratio or reserve rounding policy in Policies.',
          route: '/policies',
          modifiesMandatoryRule: false,
        },
      ],
    });
  }

  checks.push({
    id: 'chk-e-ta-spread',
    categoryCode: 'E',
    categoryTitle: 'TA Fairness',
    constraintName: `Maximum TA Workload Difference (<= ${fairness.configuredTaThreshold})`,
    description: 'Difference between highest and lowest assigned shifts across active eligible TAs must stay within policy bound.',
    status:
      ctx.taAssignments.length === 0
        ? 'NOT_CHECKED'
        : fairness.taSpread <= fairness.configuredTaThreshold && taOverLimit.length === 0
          ? 'PASS'
          : strictTaFairness
            ? 'FAIL'
            : 'WARNING',
    affectedCount:
      taOverLimit.length > 0
        ? taOverLimit.length
        : Math.max(0, fairness.taSpread - fairness.configuredTaThreshold),
    severity: strictTaFairness ? 'mandatory' : 'preference',
    lastValidatedAt: validatedAt,
    evidence:
      ctx.taAssignments.length === 0
        ? 'No TA assignments available to compute spread.'
        : `Observed TA shift spread: min ${fairness.taMin}, max ${fairness.taMax} (diff = ${fairness.taSpread}, limit = ${fairness.configuredTaThreshold}).`,
    affectedEntityLabels: taOverLimit.map((t) => `${t.ta.name} (${t.dutyCount}/${t.maxDuties})`),
    targetRoute: '/duties',
  });

  // =========================================================================
  // F. AVAILABILITY (Faculty, TA, Room)
  // =========================================================================
  const facUnavailConflicts = facWorkloads.filter((w) => w.unavailabilityConflicts > 0);
  const taUnavailConflicts = taWorkloads.filter((w) => w.unavailabilityConflicts > 0);
  const roomUnavailConflicts = ctx.roomAllocations.filter(
    (ra) => roomById.get(ra.roomId)?.available === false
  );

  checks.push({
    id: 'chk-f-faculty-avail',
    categoryCode: 'F',
    categoryTitle: 'Availability',
    constraintName: 'Faculty Availability & Leave Calendar',
    description: 'No faculty member may be scheduled on declared leave or unavailable dates.',
    status: !hasFacultyDuties ? 'NOT_CHECKED' : facUnavailConflicts.length > 0 ? 'FAIL' : 'PASS',
    affectedCount: facUnavailConflicts.length,
    severity: 'mandatory',
    lastValidatedAt: validatedAt,
    evidence: !hasFacultyDuties
      ? 'No faculty assignments generated.'
      : facUnavailConflicts.length === 0
        ? 'Zero faculty duty assignments overlap leave or unavailability dates.'
        : `${facUnavailConflicts.length} faculty member(s) assigned while unavailable.`,
    affectedEntityLabels: facUnavailConflicts.map((w) => w.faculty.name),
    targetRoute: '/faculty',
  });

  checks.push({
    id: 'chk-f-ta-avail',
    categoryCode: 'F',
    categoryTitle: 'Availability',
    constraintName: 'Teaching Assistant Availability',
    description: 'No TA may be assigned on unavailable dates or when marked inactive.',
    status:
      ctx.taAssignments.length === 0 ? 'NOT_CHECKED' : taUnavailConflicts.length > 0 ? 'FAIL' : 'PASS',
    affectedCount: taUnavailConflicts.length,
    severity: 'mandatory',
    lastValidatedAt: validatedAt,
    evidence:
      ctx.taAssignments.length === 0
        ? 'No TA assignments generated.'
        : taUnavailConflicts.length === 0
          ? 'Zero TA assignments fall on unavailable dates.'
          : `${taUnavailConflicts.length} TA(s) assigned on unavailable dates.`,
    affectedEntityLabels: taUnavailConflicts.map((t) => t.ta.name),
    targetRoute: '/teaching-assistants',
  });

  checks.push({
    id: 'chk-f-room-avail',
    categoryCode: 'F',
    categoryTitle: 'Availability',
    constraintName: 'Room & Hall Availability',
    description: 'Every allocated room-slot must use an active, available examination room within capacity.',
    status: !hasRooms
      ? 'NOT_CHECKED'
      : roomUnavailConflicts.length > 0 ||
          ctx.roomAllocations.some((r) => r.assignedStudentCount > r.roomCapacity)
        ? 'FAIL'
        : 'PASS',
    affectedCount:
      roomUnavailConflicts.length +
      ctx.roomAllocations.filter((r) => r.assignedStudentCount > r.roomCapacity).length,
    severity: 'mandatory',
    lastValidatedAt: validatedAt,
    evidence: !hasRooms
      ? 'No room allocations present.'
      : roomUnavailConflicts.length === 0
        ? `All ${ctx.roomAllocations.length} room-slot allocations use available halls within capacity.`
        : `${roomUnavailConflicts.length} allocation(s) reference unavailable rooms.`,
    affectedEntityLabels: roomUnavailConflicts.map((ra) => roomById.get(ra.roomId)?.code ?? ra.roomId),
    targetRoute: '/infrastructure',
  });

  // =========================================================================
  // G. ACCESSIBILITY (Ground-floor allocation, Required accessible capacity)
  // =========================================================================
  const wheelchairStudents = ctx.students.filter(
    (s) => s.status === 'active' && s.accessibilityNeed === 'wheelchair-ground-floor'
  );
  const groundAccessibleCap = ctx.rooms
    .filter((r) => r.accessible && r.floor === 1 && (r.available ?? true))
    .reduce((sum, r) => sum + r.capacity, 0);

  const groundFloorViolations: string[] = [];
  if (hasSeating) {
    for (const sa of ctx.seatAllocations) {
      const st = studentById.get(sa.studentId);
      const rm = roomById.get(sa.roomId);
      if (st?.accessibilityNeed === 'wheelchair-ground-floor' && (!rm?.accessible || rm.floor !== 1)) {
        groundFloorViolations.push(`${st.rollNumber} in ${rm?.code ?? sa.roomId} (Floor ${rm?.floor ?? '?'})`);
      }
    }
  }

  checks.push({
    id: 'chk-g-ground-floor',
    categoryCode: 'G',
    categoryTitle: 'Accessibility',
    constraintName: 'Ground-Floor Step-Free Allocation',
    description: 'Candidates with wheelchair accessibility needs must be seated in ground-floor step-free halls.',
    status: !hasSeating
      ? 'NOT_CHECKED'
      : groundFloorViolations.length > 0
        ? 'FAIL'
        : 'PASS',
    affectedCount: groundFloorViolations.length,
    severity: 'mandatory',
    lastValidatedAt: validatedAt,
    evidence: !hasSeating
      ? 'No seat allocations generated.'
      : groundFloorViolations.length === 0
        ? `All ${wheelchairStudents.length} wheelchair-access candidate(s) accommodated in ground-floor step-free halls.`
        : `${groundFloorViolations.length} ground-floor wheelchair accommodation violation(s).`,
    affectedEntityLabels: groundFloorViolations.slice(0, 8),
    targetRoute: '/accessibility',
  });

  checks.push({
    id: 'chk-g-accessible-capacity',
    categoryCode: 'G',
    categoryTitle: 'Accessibility',
    constraintName: 'Accessible Hall Capacity vs Demand',
    description: 'Combined ground-floor accessible capacity must exceed peak accessible candidate demand.',
    status:
      ctx.rooms.length === 0
        ? 'NOT_CHECKED'
        : groundAccessibleCap < wheelchairStudents.length
          ? 'FAIL'
          : 'PASS',
    affectedCount: Math.max(0, wheelchairStudents.length - groundAccessibleCap),
    severity: 'mandatory',
    lastValidatedAt: validatedAt,
    evidence: `Ground-floor accessible capacity: ${groundAccessibleCap} seats vs ${wheelchairStudents.length} registered wheelchair candidates.`,
    affectedEntityLabels:
      groundAccessibleCap < wheelchairStudents.length
        ? [`Shortfall: ${wheelchairStudents.length - groundAccessibleCap} accessible seat(s)`]
        : [],
    targetRoute: '/accessibility',
  });

  // =========================================================================
  // H. SICK-ROOM COVERAGE (Sick-room availability + On-call faculty)
  // =========================================================================
  const sickRooms = ctx.rooms.filter((r) => r.isSickRoom && (r.available ?? true));
  const medicalIsolationStudents = ctx.students.filter(
    (s) => s.status === 'active' && s.accessibilityNeed === 'medical-isolation'
  );
  const sickRoomAllocs = ctx.roomAllocations.filter((ra) => roomById.get(ra.roomId)?.isSickRoom);
  const sickRoomsWithoutOnCall = sickRoomAllocs.filter(
    (ra) =>
      !ctx.facultyAssignments.some((fa) => fa.slotId === ra.slotId && fa.roomId === ra.roomId)
  );

  const sickRoomRequired =
    ctx.policy.mandatoryRules.requireDedicatedSickRoom || medicalIsolationStudents.length > 0;

  checks.push({
    id: 'chk-h-sick-room-avail',
    categoryCode: 'H',
    categoryTitle: 'Sick-Room Coverage',
    constraintName: 'Dedicated Sick Room Availability',
    description: 'At least one available isolation/sick room must be designated when required by policy or candidates.',
    status: !sickRoomRequired
      ? 'PASS'
      : sickRooms.length === 0
        ? 'FAIL'
        : 'PASS',
    affectedCount: sickRoomRequired && sickRooms.length === 0 ? 1 : 0,
    severity: 'mandatory',
    lastValidatedAt: validatedAt,
    evidence:
      sickRooms.length > 0
        ? `${sickRooms.length} dedicated sick room(s) available (${sickRooms.reduce((s, r) => s + r.capacity, 0)} isolation seats).`
        : 'No available sick room configured in Rooms & Infrastructure.',
    affectedEntityLabels: sickRooms.length === 0 ? ['Missing Sick Room'] : [],
    targetRoute: '/infrastructure',
  });

  checks.push({
    id: 'chk-h-on-call-faculty',
    categoryCode: 'H',
    categoryTitle: 'Sick-Room Coverage',
    constraintName: 'On-Call Faculty Allocation for Sick Rooms',
    description: 'Every active sick-room session must have dedicated on-call faculty supervision assigned.',
    status:
      sickRoomAllocs.length === 0
        ? hasSchedule
          ? 'PASS'
          : 'NOT_CHECKED'
        : sickRoomsWithoutOnCall.length > 0
          ? 'FAIL'
          : 'PASS',
    affectedCount: sickRoomsWithoutOnCall.length,
    severity: 'mandatory',
    lastValidatedAt: validatedAt,
    evidence:
      sickRoomAllocs.length === 0
        ? hasSchedule
          ? 'No active medical-isolation sessions scheduled; sick room remains on standby.'
          : 'Awaiting schedule generation.'
        : sickRoomsWithoutOnCall.length === 0
          ? `All ${sickRoomAllocs.length} active sick-room session(s) have assigned faculty supervision.`
          : `${sickRoomsWithoutOnCall.length} active sick-room session(s) lack on-call faculty.`,
    affectedEntityLabels: sickRoomsWithoutOnCall.map(
      (ra) => `${roomById.get(ra.roomId)?.code ?? ra.roomId} · ${slotById.get(ra.slotId)?.label ?? ra.slotId}`
    ),
    targetRoute: '/duties',
  });

  // =========================================================================
  // AGGREGATE CATEGORIES & OVERALL STATUS
  // =========================================================================
  const categoryMeta: Array<{ code: ValidationCategoryCode; title: string; subtitle: string }> = [
    { code: 'A', title: 'Student Conflicts', subtitle: 'Overlap, completeness & prep gap' },
    { code: 'B', title: 'Seating Adjacency', subtitle: 'Horizontal & vertical dept separation' },
    { code: 'C', title: 'Department Mixing', subtitle: 'Multi-dept interleaving per hall' },
    { code: 'D', title: 'Faculty Quotas', subtitle: 'Regular, reserve & eligibility' },
    { code: 'E', title: 'TA Fairness', subtitle: 'Ratio staffing & max workload spread' },
    { code: 'F', title: 'Availability', subtitle: 'Faculty, TA & hall active dates' },
    { code: 'G', title: 'Accessibility', subtitle: 'Ground-floor & accessible capacity' },
    { code: 'H', title: 'Sick-Room Coverage', subtitle: 'Isolation hall & on-call faculty' },
  ];

  const categories: ValidationCategorySummary[] = categoryMeta.map((m) => {
    const catChecks = checks.filter((c) => c.categoryCode === m.code);
    return {
      code: m.code,
      title: m.title,
      subtitle: m.subtitle,
      status: deriveCategoryStatus(catChecks.map((c) => c.status)),
      totalChecks: catChecks.length,
      passedCount: catChecks.filter((c) => c.status === 'PASS').length,
      failedCount: catChecks.filter((c) => c.status === 'FAIL').length,
      warningCount: catChecks.filter((c) => c.status === 'WARNING').length,
      notCheckedCount: catChecks.filter((c) => c.status === 'NOT_CHECKED').length,
      affectedRecordsCount: catChecks.reduce((s, c) => s + c.affectedCount, 0),
    };
  });

  const overallStatus = deriveCategoryStatus(checks.map((c) => c.status));

  // =========================================================================
  // INTERACTIVE CONSTRAINT GRAPH (SVG Coordinates in 900x480 Canvas)
  // =========================================================================
  const nodes: ConstraintGraphNode[] = [];
  const edges: ConstraintGraphEdge[] = [];

  // Column 1 (x=110): Top Policy Constraints
  categories.forEach((cat, idx) => {
    const nodeId = `pol-${cat.code}`;
    nodes.push({
      id: nodeId,
      type: 'policy',
      code: `POL-${cat.code}`,
      label: `${cat.code}. ${cat.title}`,
      detail: `${cat.passedCount}/${cat.totalChecks} checks passing · ${cat.affectedRecordsCount} affected`,
      status: cat.status,
      x: 115,
      y: 44 + idx * 54,
      targetRoute: checks.find((c) => c.categoryCode === cat.code)?.targetRoute ?? '/validation',
      metadata: {
        category: cat.title,
        status: cat.status,
        affectedRecords: cat.affectedRecordsCount,
      },
    });
  });

  // Column 2 (x=370): Top 8 Scheduled or Unscheduled Exams
  const sampleExams = ctx.courses
    .filter((c) => courseToSlotId.has(c.id) || clashCourseIds.has(c.id) || unscheduledIds.includes(c.id))
    .slice(0, 8);
  const examNodesToShow = sampleExams.length > 0 ? sampleExams : ctx.courses.slice(0, 6);

  examNodesToShow.forEach((course, idx) => {
    const slotId = courseToSlotId.get(course.id);
    const slot = slotId ? slotById.get(slotId) : undefined;
    const isUnscheduled = unscheduledIds.includes(course.id);
    const hasClash = clashCourseIds.has(course.id);
    const status: ValidationCheckStatus = !hasSchedule
      ? 'NOT_CHECKED'
      : isUnscheduled || hasClash
        ? 'FAIL'
        : 'PASS';

    const nodeId = `exam-${course.id}`;
    nodes.push({
      id: nodeId,
      type: 'exam',
      code: course.code,
      label: course.title,
      detail: isUnscheduled
        ? 'Unscheduled course — slot conflict or capacity limit'
        : slot
          ? `${slot.label} (${slot.startTime}–${slot.endTime})`
          : 'Pending schedule generation',
      status,
      x: 375,
      y: 52 + idx * 54,
      targetRoute: '/timetable',
      metadata: {
        courseCode: course.code,
        slot: slot?.label ?? 'Unscheduled',
        credits: course.credits,
      },
    });

    if (isUnscheduled || hasClash) {
      edges.push({
        id: `edge-polA-${nodeId}`,
        fromId: 'pol-A',
        toId: nodeId,
        kind: 'policy-violation',
        label: isUnscheduled ? 'Unscheduled conflict' : 'Student overlap clash',
        isConflict: true,
      });
    }
  });

  // Add student conflict edges between displayed exams sharing students
  const displayedExamIds = new Set(examNodesToShow.map((c) => c.id));
  const sharedPairs = new Set<string>();
  for (const [, cIds] of studentRegs.entries()) {
    const filtered = cIds.filter((cid) => displayedExamIds.has(cid));
    for (let i = 0; i < filtered.length; i++) {
      for (let j = i + 1; j < filtered.length; j++) {
        const pair = [filtered[i], filtered[j]].sort().join('::');
        if (!sharedPairs.has(pair) && sharedPairs.size < 10) {
          sharedPairs.add(pair);
          const slotI = courseToSlotId.get(filtered[i]);
          const slotJ = courseToSlotId.get(filtered[j]);
          const isSameSlot = Boolean(slotI && slotJ && slotI === slotJ);
          edges.push({
            id: `edge-sc-${pair}`,
            fromId: `exam-${filtered[i]}`,
            toId: `exam-${filtered[j]}`,
            kind: 'student-conflict',
            label: isSameSlot ? 'ACTIVE SLOT CLASH' : 'Shared enrolled students',
            isConflict: isSameSlot,
          });
        }
      }
    }
  }

  // Column 3 (x=630): Examination Rooms
  const shownRooms = ctx.rooms.slice(0, 7);
  shownRooms.forEach((rm, idx) => {
    const roomAllocs = ctx.roomAllocations.filter((ra) => ra.roomId === rm.id);
    const hasOverflow = roomAllocs.some((ra) => ra.assignedStudentCount > ra.roomCapacity);
    const isUnavailUsed = roomAllocs.length > 0 && rm.available === false;
    const status: ValidationCheckStatus = !hasRooms
      ? 'NOT_CHECKED'
      : hasOverflow || isUnavailUsed
        ? 'FAIL'
        : 'PASS';

    const nodeId = `room-${rm.id}`;
    nodes.push({
      id: nodeId,
      type: 'room',
      code: rm.code,
      label: rm.name,
      detail: `Cap ${rm.capacity} · Floor ${rm.floor} · ${roomAllocs.length} active slot(s)`,
      status,
      x: 635,
      y: 56 + idx * 60,
      targetRoute: '/seating',
      metadata: {
        capacity: rm.capacity,
        floor: rm.floor,
        accessible: rm.accessible ? 'Yes' : 'No',
        sickRoom: rm.isSickRoom ? 'Yes' : 'No',
      },
    });

    // Connect exams placed in this room
    const linkedCourseIds = new Set(roomAllocs.flatMap((ra) => ra.courseIds));
    for (const cid of linkedCourseIds) {
      if (displayedExamIds.has(cid)) {
        edges.push({
          id: `edge-rm-${cid}-${rm.id}`,
          fromId: `exam-${cid}`,
          toId: nodeId,
          kind: 'room-assignment',
          label: `Seated in ${rm.code}`,
          isConflict: hasOverflow || isUnavailUsed,
        });
      }
    }
  });

  // Column 4 (x=835): Faculty & TA Summary Representatives (top 4 Faculty + top 3 TAs)
  const shownFaculty = ctx.faculty.slice(0, 4);
  shownFaculty.forEach((fac, idx) => {
    const workload = facWorkloads.find((w) => w.faculty.id === fac.id);
    const hasIssue = (workload?.policyViolations.length ?? 0) > 0;
    const nodeId = `fac-${fac.id}`;
    nodes.push({
      id: nodeId,
      type: 'faculty',
      code: fac.employeeCode,
      label: fac.name,
      detail: `${fac.designation} · ${workload?.totalDuties ?? 0}/${workload?.effectiveQuotaCap ?? fac.maxInvigilationDuties} duties`,
      status: !hasFacultyDuties ? 'NOT_CHECKED' : hasIssue ? 'FAIL' : 'PASS',
      x: 840,
      y: 54 + idx * 54,
      targetRoute: '/duties',
      metadata: {
        designation: fac.designation,
        duties: workload?.totalDuties ?? 0,
        cap: workload?.effectiveQuotaCap ?? fac.maxInvigilationDuties,
      },
    });

    const facRoomIds = new Set(
      ctx.facultyAssignments.filter((fa) => fa.facultyId === fac.id).map((fa) => fa.roomId)
    );
    for (const rId of facRoomIds) {
      if (shownRooms.some((r) => r.id === rId)) {
        edges.push({
          id: `edge-fac-${fac.id}-${rId}`,
          fromId: `room-${rId}`,
          toId: nodeId,
          kind: 'invigilation',
          label: 'Invigilator duty',
          isConflict: hasIssue,
        });
      }
    }
  });

  const shownTas = ctx.teachingAssistants.slice(0, 3);
  shownTas.forEach((ta, idx) => {
    const workload = taWorkloads.find((t) => t.ta.id === ta.id);
    const hasIssue = (workload?.policyViolations.length ?? 0) > 0;
    const nodeId = `ta-${ta.id}`;
    nodes.push({
      id: nodeId,
      type: 'ta',
      code: ta.rollCode,
      label: ta.name,
      detail: `${ta.program} TA · ${workload?.dutyCount ?? 0}/${ta.maxDuties} shifts`,
      status: ctx.taAssignments.length === 0 ? 'NOT_CHECKED' : hasIssue ? 'FAIL' : 'PASS',
      x: 840,
      y: 288 + idx * 58,
      targetRoute: '/teaching-assistants',
      metadata: {
        program: ta.program,
        shifts: workload?.dutyCount ?? 0,
        maxDuties: ta.maxDuties,
      },
    });

    const taRoomIds = new Set(
      ctx.taAssignments.filter((a) => a.taId === ta.id).map((a) => a.roomId)
    );
    for (const rId of taRoomIds) {
      if (shownRooms.some((r) => r.id === rId)) {
        edges.push({
          id: `edge-ta-${ta.id}-${rId}`,
          fromId: `room-${rId}`,
          toId: nodeId,
          kind: 'ta-support',
          label: 'TA hall support',
          isConflict: hasIssue,
        });
      }
    }
  });

  return {
    id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    validatedAt,
    sourceMode: ctx.mode,
    overallStatus,
    categories,
    checks,
    diagnostics,
    graph: {
      nodes,
      edges,
      activeConflictCount: edges.filter((e) => e.isConflict).length,
    },
    counts: {
      passed: checks.filter((c) => c.status === 'PASS').length,
      failed: checks.filter((c) => c.status === 'FAIL').length,
      warnings: checks.filter((c) => c.status === 'WARNING').length,
      notChecked: checks.filter((c) => c.status === 'NOT_CHECKED').length,
    },
  };
}
