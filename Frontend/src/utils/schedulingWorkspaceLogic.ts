import type {
  Course,
  Department,
  ExaminationSlot,
  Faculty,
  Policy,
  Registration,
  Room,
  Student,
  TeachingAssistant,
} from '../types/domain';
import {
  calculateTaStaffingRequirement,
  validateExaminationCalendar,
  validateFullPolicy,
} from './policyEngine';

export interface PreGenerationCheckItem {
  id:
    | 'students'
    | 'registrations'
    | 'dates'
    | 'rooms'
    | 'faculty'
    | 'tas'
    | 'policies';
  title: string;
  severity: 'blocker' | 'warning' | 'passed';
  summary: string;
  detail: string;
  remediationRoute: string;
  remediationLabel: string;
}

export interface PreGenerationChecklistResult {
  canGenerate: boolean;
  blockers: PreGenerationCheckItem[];
  warnings: PreGenerationCheckItem[];
  passed: PreGenerationCheckItem[];
  allItems: PreGenerationCheckItem[];
  scopedCourseCount: number;
  scopedRegistrationCount: number;
  totalUsableRegularSeats: number;
}

export function evaluatePreGenerationChecklist(params: {
  students: Student[];
  courses: Course[];
  registrations: Registration[];
  rooms: Room[];
  faculty: Faculty[];
  teachingAssistants: TeachingAssistant[];
  slots: ExaminationSlot[];
  policy: Policy;
  departments: Department[];
  selectedDepartmentIds: string[];
}): PreGenerationChecklistResult {
  const {
    students,
    courses,
    registrations,
    rooms,
    faculty,
    teachingAssistants,
    slots,
    policy,
    departments,
    selectedDepartmentIds,
  } = params;

  const deptSet = new Set(departments.map((d) => d.id));
  const selectedSet = new Set(selectedDepartmentIds);
  const scopedCourses =
    selectedSet.size > 0
      ? courses.filter((c) => selectedSet.has(c.departmentId))
      : courses;
  const scopedCourseIds = new Set(scopedCourses.map((c) => c.id));
  const scopedRegistrations = registrations.filter((r) => scopedCourseIds.has(r.courseId));

  const items: PreGenerationCheckItem[] = [];

  // 1. Student records valid
  const activeStudents = students.filter((s) => s.status === 'active');
  const rollCounts = new Map<string, number>();
  let invalidDeptRefs = 0;
  for (const s of students) {
    rollCounts.set(s.rollNumber, (rollCounts.get(s.rollNumber) ?? 0) + 1);
    if (!deptSet.has(s.departmentId)) invalidDeptRefs++;
  }
  const duplicateRolls = Array.from(rollCounts.values()).filter((c) => c > 1).length;

  if (activeStudents.length === 0) {
    items.push({
      id: 'students',
      title: 'Student Records',
      severity: 'blocker',
      summary: 'No active student records found',
      detail: 'Import or activate student records before running timetable generation.',
      remediationRoute: '/students',
      remediationLabel: 'Manage Students',
    });
  } else if (duplicateRolls > 0 || invalidDeptRefs > 0) {
    items.push({
      id: 'students',
      title: 'Student Records',
      severity: 'blocker',
      summary: `${duplicateRolls} duplicate roll(s) · ${invalidDeptRefs} invalid department reference(s)`,
      detail: 'Resolve duplicate roll numbers or broken department references in the student directory.',
      remediationRoute: '/students',
      remediationLabel: 'Fix Student Records',
    });
  } else {
    items.push({
      id: 'students',
      title: 'Student Records',
      severity: 'passed',
      summary: `${activeStudents.length} active student records validated`,
      detail: `${students.length} total enrolled · 0 duplicate roll identifiers.`,
      remediationRoute: '/students',
      remediationLabel: 'View Students',
    });
  }

  // 2. Course registrations available
  const unverifiedRegs = scopedRegistrations.filter((r) => !r.verified).length;
  if (scopedCourses.length === 0 || scopedRegistrations.length === 0) {
    items.push({
      id: 'registrations',
      title: 'Course Registrations',
      severity: 'blocker',
      summary: 'No student-course registrations in selected department scope',
      detail:
        scopedCourses.length === 0
          ? 'No courses exist for the selected department filter.'
          : '0 registrations exist for the selected courses.',
      remediationRoute: '/registrations',
      remediationLabel: 'Open Registrations',
    });
  } else if (unverifiedRegs > 0) {
    items.push({
      id: 'registrations',
      title: 'Course Registrations',
      severity: 'warning',
      summary: `${scopedRegistrations.length} registrations (${unverifiedRegs} pending verification)`,
      detail: 'Unverified registrations will still be included unless verified before final publication.',
      remediationRoute: '/registrations',
      remediationLabel: 'Verify Registrations',
    });
  } else {
    items.push({
      id: 'registrations',
      title: 'Course Registrations',
      severity: 'passed',
      summary: `${scopedRegistrations.length} verified registrations across ${scopedCourses.length} courses`,
      detail: '100% of scoped student-course pairs are verified.',
      remediationRoute: '/registrations',
      remediationLabel: 'View Registrations',
    });
  }

  // 3. Examination dates configured
  const calValidation = validateExaminationCalendar(policy.calendar);
  if (!calValidation.valid || slots.length === 0) {
    items.push({
      id: 'dates',
      title: 'Examination Calendar & Slots',
      severity: 'blocker',
      summary: `${calValidation.errors.filter((e) => e.severity === 'error').length || 1} calendar error(s)`,
      detail:
        calValidation.errors[0]?.message ??
        'No active examination session slots are configured.',
      remediationRoute: '/policies',
      remediationLabel: 'Fix Exam Calendar',
    });
  } else {
    items.push({
      id: 'dates',
      title: 'Examination Calendar & Slots',
      severity: 'passed',
      summary: `${calValidation.activeDates.length} active days · ${slots.length} session slots`,
      detail: `${policy.calendar.startDate} to ${policy.calendar.endDate} (${policy.calendar.sessionsPerDay} sessions/day).`,
      remediationRoute: '/policies',
      remediationLabel: 'View Calendar',
    });
  }

  // 4. Room data valid
  const regularRooms = rooms.filter((r) => !r.isSickRoom && (r.available ?? true));
  const sickRooms = rooms.filter((r) => r.isSickRoom && (r.available ?? true));
  const totalRegularSeats = regularRooms.reduce((sum, r) => sum + r.capacity, 0);

  const courseCounts = new Map<string, number>();
  const activeStudentSet = new Set(activeStudents.map((s) => s.id));
  for (const reg of scopedRegistrations) {
    if (!activeStudentSet.has(reg.studentId)) continue;
    courseCounts.set(reg.courseId, (courseCounts.get(reg.courseId) ?? 0) + 1);
  }
  const largestCourseSeats = Math.max(0, ...Array.from(courseCounts.values()));
  const hasMedicalStudents = activeStudents.some(
    (s) => s.accessibilityNeed === 'medical-isolation'
  );

  if (regularRooms.length === 0 || totalRegularSeats === 0) {
    items.push({
      id: 'rooms',
      title: 'Rooms & Infrastructure',
      severity: 'blocker',
      summary: 'No usable regular examination halls available',
      detail: 'Enable at least one regular examination room with usable seating capacity.',
      remediationRoute: '/infrastructure',
      remediationLabel: 'Configure Rooms',
    });
  } else if (largestCourseSeats > totalRegularSeats) {
    items.push({
      id: 'rooms',
      title: 'Rooms & Infrastructure',
      severity: 'blocker',
      summary: `Largest course (${largestCourseSeats}) exceeds total hall capacity (${totalRegularSeats})`,
      detail: 'Single-slot candidate count cannot fit across all regular examination halls.',
      remediationRoute: '/infrastructure',
      remediationLabel: 'Expand Capacity',
    });
  } else if (policy.mandatoryRules.requireDedicatedSickRoom && hasMedicalStudents && sickRooms.length === 0) {
    items.push({
      id: 'rooms',
      title: 'Rooms & Infrastructure',
      severity: 'warning',
      summary: `${regularRooms.length} halls (${totalRegularSeats} seats) · Dedicated sick room unavailable`,
      detail: 'Medical-isolation candidates are flagged, but no active sick room is configured.',
      remediationRoute: '/infrastructure',
      remediationLabel: 'Check Sick Room',
    });
  } else {
    items.push({
      id: 'rooms',
      title: 'Rooms & Infrastructure',
      severity: 'passed',
      summary: `${regularRooms.length} regular halls (${totalRegularSeats} seats) + ${sickRooms.length} sick room`,
      detail: `Largest scoped course requires ${largestCourseSeats} seats per slot.`,
      remediationRoute: '/infrastructure',
      remediationLabel: 'Inspect Halls',
    });
  }

  // 5. Faculty data available
  const quotaMap = new Map(
    policy.facultyQuotas.map((q) => [q.designation.trim().toLowerCase(), q])
  );
  const eligibleFaculty = faculty.filter((f) => {
    if (!f.available) return false;
    if (f.eligibleForInvigilation === false) return false;
    const q = quotaMap.get(f.designation.trim().toLowerCase());
    if (q && (!q.active || !q.eligible)) return false;
    return true;
  });
  const peakFacultyNeed = regularRooms.length * policy.invigilatorsPerRoom;

  if (eligibleFaculty.length < policy.invigilatorsPerRoom) {
    items.push({
      id: 'faculty',
      title: 'Faculty Invigilation Pool',
      severity: 'blocker',
      summary: `Only ${eligibleFaculty.length} eligible faculty available (min ${policy.invigilatorsPerRoom} required per room)`,
      detail: 'Cannot staff even a single examination room under active policy quota & eligibility rules.',
      remediationRoute: '/faculty',
      remediationLabel: 'Manage Faculty',
    });
  } else if (eligibleFaculty.length < peakFacultyNeed) {
    items.push({
      id: 'faculty',
      title: 'Faculty Invigilation Pool',
      severity: 'warning',
      summary: `${eligibleFaculty.length} eligible faculty vs. ${peakFacultyNeed} needed if all ${regularRooms.length} halls run simultaneously`,
      detail: 'Peak-slot rooms may report under-staffed invigilation warnings.',
      remediationRoute: '/faculty',
      remediationLabel: 'Review Faculty',
    });
  } else {
    items.push({
      id: 'faculty',
      title: 'Faculty Invigilation Pool',
      severity: 'passed',
      summary: `${eligibleFaculty.length} eligible faculty available (${policy.invigilatorsPerRoom}/room rule)`,
      detail: `Sufficient for concurrent peak demand of ${peakFacultyNeed} invigilators.`,
      remediationRoute: '/faculty',
      remediationLabel: 'View Faculty',
    });
  }

  // 6. TA data available
  const taReq = calculateTaStaffingRequirement({
    rooms,
    slots,
    taConfig: policy.taConfig,
    taPerRoom: policy.taPerRoom,
    teachingAssistants,
  });

  if (taReq.availableEligibleTasCount === 0 && taReq.totalTasNeededPerSlot > 0) {
    items.push({
      id: 'tas',
      title: 'Teaching Assistant Pool',
      severity: 'blocker',
      summary: 'Zero eligible TAs available while TA staffing is required',
      detail: 'Activate eligible PhD/MTech TAs or adjust TA staffing policy.',
      remediationRoute: '/teaching-assistants',
      remediationLabel: 'Manage TAs',
    });
  } else if (!taReq.isRegistrySufficientForPeakSlot) {
    items.push({
      id: 'tas',
      title: 'Teaching Assistant Pool',
      severity: 'warning',
      summary: `${taReq.availableEligibleTasCount} eligible TAs vs. ${taReq.totalTasNeededPerSlot} peak slot requirement`,
      detail: 'Additional TAs or adjusted TA-to-seat ratio recommended for peak slots.',
      remediationRoute: '/teaching-assistants',
      remediationLabel: 'Review TAs',
    });
  } else {
    items.push({
      id: 'tas',
      title: 'Teaching Assistant Pool',
      severity: 'passed',
      summary: `${taReq.availableEligibleTasCount} eligible TAs meet ${taReq.totalTasNeededPerSlot}/slot requirement`,
      detail: `Ratio 1:${policy.taConfig.seatsPerTa} (${policy.taConfig.roundingMethod}) + ${taReq.reserveTasPerSlot} reserve.`,
      remediationRoute: '/teaching-assistants',
      remediationLabel: 'View TAs',
    });
  }

  // 7. Mandatory policies configured
  const policyCheck = validateFullPolicy(policy);
  const policyErrors = policyCheck.issues.filter((i) => i.severity === 'error');
  if (!policyCheck.valid) {
    items.push({
      id: 'policies',
      title: 'Mandatory Policy Ruleset',
      severity: 'blocker',
      summary: `${policyErrors.length} mandatory policy configuration error(s)`,
      detail: policyErrors[0]?.message ?? 'Invalid examination policy parameters.',
      remediationRoute: '/policies',
      remediationLabel: 'Fix Policy Rules',
    });
  } else {
    items.push({
      id: 'policies',
      title: 'Mandatory Policy Ruleset',
      severity: 'passed',
      summary: `${policy.id} · v${policy.version} (${policy.status}) validated`,
      detail: `Gap ${policy.minPreparationGapDays}d (${policy.mandatoryRules.enforceStrictPreparationGap ? 'strict' : 'pref'}) · Max ${policy.maxExamsPerDayPerStudent} exam/day.`,
      remediationRoute: '/policies',
      remediationLabel: 'Inspect Policy',
    });
  }

  const blockers = items.filter((i) => i.severity === 'blocker');
  const warnings = items.filter((i) => i.severity === 'warning');
  const passed = items.filter((i) => i.severity === 'passed');

  return {
    canGenerate: blockers.length === 0,
    blockers,
    warnings,
    passed,
    allItems: items,
    scopedCourseCount: scopedCourses.length,
    scopedRegistrationCount: scopedRegistrations.length,
    totalUsableRegularSeats: totalRegularSeats,
  };
}
