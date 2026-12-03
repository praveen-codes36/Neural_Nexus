import type {
  Department,
  ExaminationSlot,
  Faculty,
  FacultyAssignment,
  Policy,
  Room,
  TAAssignment,
  TeachingAssistant,
} from '../types/domain';

export type DutyCategory = 'Regular' | 'Reserve' | 'Sick-room';

export interface FacultyDutyDetail {
  assignmentId: string;
  slotId: string;
  slotLabel: string;
  date: string;
  session: 'FN' | 'AN';
  dayIndex: number;
  roomId: string;
  roomCode: string;
  roomName: string;
  role: FacultyAssignment['role'];
  dutyType: DutyCategory;
  isUnavailabilityConflict: boolean;
}

export interface FacultyWorkloadSummary {
  faculty: Faculty;
  deptCode: string;
  deptName: string;
  regularDuties: number;
  reserveDuties: number;
  sickRoomDuties: number;
  totalDuties: number;
  designationRegularQuota: number | null;
  designationReserveQuota: number | null;
  effectiveQuotaCap: number;
  remainingQuota: number;
  exceedsQuota: boolean;
  unavailabilityConflicts: number;
  consecutiveDutyConflicts: number;
  policyViolations: string[];
  assignments: FacultyDutyDetail[];
}

export interface TaWorkloadSummary {
  ta: TeachingAssistant;
  deptCode: string;
  deptName: string;
  dutyCount: number;
  maxDuties: number;
  remainingCapacity: number;
  exceedsLimit: boolean;
  unavailabilityConflicts: number;
  policyViolations: string[];
  assignments: Array<{
    assignmentId: string;
    slotId: string;
    slotLabel: string;
    date: string;
    session: 'FN' | 'AN';
    roomCode: string;
    role: TAAssignment['role'];
  }>;
}

export interface FairnessEvaluation {
  facultySpread: number;
  facultyMin: number;
  facultyMax: number;
  taSpread: number;
  taMin: number;
  taMax: number;
  configuredTaThreshold: number;
  taRuleSatisfied: boolean;
  facultyOverLimitCount: number;
  taOverLimitCount: number;
}

export interface DutyHeatmapCell {
  date: string;
  dayIndex: number;
  fnCount: number;
  anCount: number;
  reserveCount: number;
  hasConsecutiveWarning: boolean;
}

export interface DutyHeatmapPersonRow {
  personId: string;
  personCode: string;
  personName: string;
  cadre: 'Faculty' | 'TA';
  deptCode: string;
  totalDuties: number;
  cellsByDate: Map<string, DutyHeatmapCell>;
}

export function classifyFacultyDutyType(
  role: FacultyAssignment['role'],
  room: Room | undefined
): DutyCategory {
  if (role === 'Relief Squad') return 'Reserve';
  if (room?.isSickRoom) return 'Sick-room';
  return 'Regular';
}

export function analyzeFacultyWorkloads(params: {
  faculty: Faculty[];
  facultyAssignments: FacultyAssignment[];
  slots: ExaminationSlot[];
  rooms: Room[];
  departments: Department[];
  policy: Policy;
}): FacultyWorkloadSummary[] {
  const { faculty, facultyAssignments, slots, rooms, departments, policy } = params;
  const slotById = new Map(slots.map((s) => [s.id, s]));
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const deptById = new Map(departments.map((d) => [d.id, d]));

  return faculty.map((member) => {
    const dept = deptById.get(member.departmentId);
    const quotaRule = policy.facultyQuotas.find(
      (q) => q.designation.toLowerCase() === member.designation.toLowerCase()
    );
    const designationRegularQuota = quotaRule?.regularDutyQuota ?? null;
    const designationReserveQuota = quotaRule?.reserveDutyQuota ?? null;

    const policyQuotaSum =
      designationRegularQuota !== null
        ? designationRegularQuota + (designationReserveQuota ?? 0)
        : member.maxInvigilationDuties;
    const effectiveQuotaCap = Math.min(member.maxInvigilationDuties, policyQuotaSum);

    const unavailableSet = new Set([
      ...(member.unavailableDates ?? []),
      ...(member.leaveDates ?? []),
    ]);

    const memberAssignments = facultyAssignments
      .filter((fa) => fa.facultyId === member.id)
      .map((fa): FacultyDutyDetail => {
        const slot = slotById.get(fa.slotId);
        const room = roomById.get(fa.roomId);
        const date = slot?.date ?? '';
        const isUnavailabilityConflict = !member.available || (date ? unavailableSet.has(date) : false);
        return {
          assignmentId: fa.id,
          slotId: fa.slotId,
          slotLabel: slot?.label ?? fa.slotId,
          date,
          session: slot?.session ?? 'FN',
          dayIndex: slot?.dayIndex ?? 0,
          roomId: fa.roomId,
          roomCode: room?.code ?? fa.roomId,
          roomName: room?.name ?? fa.roomId,
          role: fa.role,
          dutyType: classifyFacultyDutyType(fa.role, room),
          isUnavailabilityConflict,
        };
      })
      .sort(
        (a, b) =>
          a.dayIndex - b.dayIndex || (a.session === b.session ? 0 : a.session === 'FN' ? -1 : 1)
      );

    let regularDuties = 0;
    let reserveDuties = 0;
    let sickRoomDuties = 0;
    let unavailabilityConflicts = 0;

    for (const a of memberAssignments) {
      if (a.dutyType === 'Reserve') reserveDuties++;
      else if (a.dutyType === 'Sick-room') sickRoomDuties++;
      else regularDuties++;
      if (a.isUnavailabilityConflict) unavailabilityConflicts++;
    }

    // Check consecutive duties across sorted slot sequence (same day FN+AN or consecutive days exceeding maxConsecutiveDutiesPerFaculty)
    let consecutiveDutyConflicts = 0;
    let streak = memberAssignments.length > 0 ? 1 : 0;
    for (let i = 1; i < memberAssignments.length; i++) {
      const prev = memberAssignments[i - 1];
      const curr = memberAssignments[i];
      const isBackToBack =
        (prev.dayIndex === curr.dayIndex && prev.session !== curr.session) ||
        curr.dayIndex - prev.dayIndex === 1;
      if (isBackToBack) {
        streak++;
        if (streak > policy.maxConsecutiveDutiesPerFaculty) {
          consecutiveDutyConflicts++;
        }
      } else {
        streak = 1;
      }
    }

    const totalDuties = memberAssignments.length;
    const exceedsQuota =
      totalDuties > effectiveQuotaCap ||
      (designationRegularQuota !== null &&
        regularDuties + sickRoomDuties > designationRegularQuota) ||
      (designationReserveQuota !== null && reserveDuties > designationReserveQuota);

    const policyViolations: string[] = [];
    if (exceedsQuota) {
      policyViolations.push(
        `Assigned ${totalDuties} duties exceeds configured cap (${effectiveQuotaCap}).`
      );
    }
    if (unavailabilityConflicts > 0) {
      policyViolations.push(
        `${unavailabilityConflicts} assignment(s) fall on unavailable/leave dates.`
      );
    }
    if (consecutiveDutyConflicts > 0) {
      policyViolations.push(
        `Exceeds consecutive duty limit (${policy.maxConsecutiveDutiesPerFaculty}).`
      );
    }
    if (quotaRule && !quotaRule.eligible && totalDuties > 0) {
      policyViolations.push(`Designation "${member.designation}" is marked ineligible in policy.`);
    }

    return {
      faculty: member,
      deptCode: dept?.code ?? 'GEN',
      deptName: dept?.name ?? 'General',
      regularDuties,
      reserveDuties,
      sickRoomDuties,
      totalDuties,
      designationRegularQuota,
      designationReserveQuota,
      effectiveQuotaCap,
      remainingQuota: Math.max(0, effectiveQuotaCap - totalDuties),
      exceedsQuota,
      unavailabilityConflicts,
      consecutiveDutyConflicts,
      policyViolations,
      assignments: memberAssignments,
    };
  });
}

export function analyzeTaWorkloads(params: {
  teachingAssistants: TeachingAssistant[];
  taAssignments: TAAssignment[];
  slots: ExaminationSlot[];
  rooms: Room[];
  departments: Department[];
  policy: Policy;
}): TaWorkloadSummary[] {
  const { teachingAssistants, taAssignments, slots, rooms, departments, policy } = params;
  const slotById = new Map(slots.map((s) => [s.id, s]));
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const deptById = new Map(departments.map((d) => [d.id, d]));

  return teachingAssistants.map((ta) => {
    const dept = deptById.get(ta.departmentId);
    const unavailableSet = new Set(ta.unavailableDates ?? []);

    const assignments = taAssignments
      .filter((a) => a.taId === ta.id)
      .map((a) => {
        const slot = slotById.get(a.slotId);
        const room = roomById.get(a.roomId);
        return {
          assignmentId: a.id,
          slotId: a.slotId,
          slotLabel: slot?.label ?? a.slotId,
          date: slot?.date ?? '',
          session: slot?.session ?? ('FN' as const),
          dayIndex: slot?.dayIndex ?? 0,
          roomCode: room?.code ?? a.roomId,
          role: a.role,
        };
      })
      .sort((a, b) => a.dayIndex - b.dayIndex);

    let unavailabilityConflicts = 0;
    for (const a of assignments) {
      if (!ta.available || (a.date && unavailableSet.has(a.date))) {
        unavailabilityConflicts++;
      }
    }

    const dutyCount = assignments.length;
    const exceedsLimit = dutyCount > ta.maxDuties;
    const programEligible = policy.taConfig.eligiblePrograms.includes(ta.program);

    const policyViolations: string[] = [];
    if (exceedsLimit) {
      policyViolations.push(`Assigned ${dutyCount} shifts exceeds TA limit (${ta.maxDuties}).`);
    }
    if (unavailabilityConflicts > 0) {
      policyViolations.push(`${unavailabilityConflicts} assignment(s) on unavailable date(s).`);
    }
    if (!programEligible && dutyCount > 0) {
      policyViolations.push(`Program ${ta.program} is excluded in active TA policy.`);
    }

    return {
      ta,
      deptCode: dept?.code ?? 'GEN',
      deptName: dept?.name ?? 'General',
      dutyCount,
      maxDuties: ta.maxDuties,
      remainingCapacity: Math.max(0, ta.maxDuties - dutyCount),
      exceedsLimit,
      unavailabilityConflicts,
      policyViolations,
      assignments: assignments.map(({ dayIndex: _ignored, ...rest }) => rest),
    };
  });
}

export function evaluateWorkloadFairness(params: {
  facultySummaries: FacultyWorkloadSummary[];
  taSummaries: TaWorkloadSummary[];
  policy: Policy;
  customThreshold?: number;
}): FairnessEvaluation {
  const { facultySummaries, taSummaries, policy, customThreshold } = params;
  const activeFac = facultySummaries.filter((f) => f.faculty.available);
  const facCounts = activeFac.map((f) => f.totalDuties);
  const facultyMin = facCounts.length > 0 ? Math.min(...facCounts) : 0;
  const facultyMax = facCounts.length > 0 ? Math.max(...facCounts) : 0;

  const activeTas = taSummaries.filter((t) => t.ta.available);
  const taCounts = activeTas.map((t) => t.dutyCount);
  const taMin = taCounts.length > 0 ? Math.min(...taCounts) : 0;
  const taMax = taCounts.length > 0 ? Math.max(...taCounts) : 0;

  const configuredTaThreshold = customThreshold ?? policy.taConfig.maxWorkloadDifference;
  const taSpread = taMax - taMin;
  const facultyOverLimitCount = facultySummaries.filter((f) => f.exceedsQuota).length;
  const taOverLimitCount = taSummaries.filter((t) => t.exceedsLimit).length;

  const taRuleSatisfied =
    activeTas.length > 0 &&
    taSpread <= configuredTaThreshold &&
    taOverLimitCount === 0 &&
    taSummaries.every((t) => t.policyViolations.length === 0);

  return {
    facultySpread: facultyMax - facultyMin,
    facultyMin,
    facultyMax,
    taSpread,
    taMin,
    taMax,
    configuredTaThreshold,
    taRuleSatisfied,
    facultyOverLimitCount,
    taOverLimitCount,
  };
}

export function buildDutyHeatmapMatrix(params: {
  slots: ExaminationSlot[];
  facultySummaries: FacultyWorkloadSummary[];
  taSummaries: TaWorkloadSummary[];
}): { dates: Array<{ date: string; dayIndex: number }>; rows: DutyHeatmapPersonRow[] } {
  const { slots, facultySummaries, taSummaries } = params;
  const dateMap = new Map<string, number>();
  for (const s of slots) {
    if (s.date && !dateMap.has(s.date)) {
      dateMap.set(s.date, s.dayIndex);
    }
  }
  const dates = Array.from(dateMap.entries())
    .map(([date, dayIndex]) => ({ date, dayIndex }))
    .sort((a, b) => a.dayIndex - b.dayIndex || a.date.localeCompare(b.date));

  const rows: DutyHeatmapPersonRow[] = [];

  for (const fs of facultySummaries) {
    const cellsByDate = new Map<string, DutyHeatmapCell>();
    for (const d of dates) {
      cellsByDate.set(d.date, {
        date: d.date,
        dayIndex: d.dayIndex,
        fnCount: 0,
        anCount: 0,
        reserveCount: 0,
        hasConsecutiveWarning: false,
      });
    }
    for (const a of fs.assignments) {
      const cell = cellsByDate.get(a.date);
      if (!cell) continue;
      if (a.session === 'FN') cell.fnCount++;
      else cell.anCount++;
      if (a.dutyType === 'Reserve') cell.reserveCount++;
      if (cell.fnCount > 0 && cell.anCount > 0) {
        cell.hasConsecutiveWarning = true;
      }
    }
    rows.push({
      personId: fs.faculty.id,
      personCode: fs.faculty.employeeCode,
      personName: fs.faculty.name,
      cadre: 'Faculty',
      deptCode: fs.deptCode,
      totalDuties: fs.totalDuties,
      cellsByDate,
    });
  }

  for (const ts of taSummaries) {
    const cellsByDate = new Map<string, DutyHeatmapCell>();
    for (const d of dates) {
      cellsByDate.set(d.date, {
        date: d.date,
        dayIndex: d.dayIndex,
        fnCount: 0,
        anCount: 0,
        reserveCount: 0,
        hasConsecutiveWarning: false,
      });
    }
    for (const a of ts.assignments) {
      const cell = cellsByDate.get(a.date);
      if (!cell) continue;
      if (a.session === 'FN') cell.fnCount++;
      else cell.anCount++;
      if (cell.fnCount > 0 && cell.anCount > 0) {
        cell.hasConsecutiveWarning = true;
      }
    }
    rows.push({
      personId: ts.ta.id,
      personCode: ts.ta.rollCode,
      personName: ts.ta.name,
      cadre: 'TA',
      deptCode: ts.deptCode,
      totalDuties: ts.dutyCount,
      cellsByDate,
    });
  }

  return { dates, rows };
}
