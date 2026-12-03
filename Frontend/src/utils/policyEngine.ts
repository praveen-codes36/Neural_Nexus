import type {
  CalendarPolicyConfig,
  ExaminationSlot,
  MandatoryRulesConfig,
  Policy,
  PolicyFieldDiff,
  Room,
  TaPolicyConfig,
  TeachingAssistant,
} from '../types/domain';

export interface PolicyValidationIssue {
  section:
    | 'Calendar'
    | 'Mandatory Rules'
    | 'Optimization Preferences'
    | 'Faculty Quotas'
    | 'TA Configuration';
  field: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface CalendarValidationResult {
  valid: boolean;
  errors: PolicyValidationIssue[];
  activeDates: string[];
  holidayDatesInWindow: string[];
  nonWorkingDatesInWindow: string[];
  generatedSlotsCount: number;
}

export function timeToMinutes(hhmm: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return -1;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return -1;
  return h * 60 + m;
}

export function enumerateDatesInRange(startDate: string, endDate: string): string[] {
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
    return [];
  }
  const dates: string[] = [];
  const maxDays = 90;
  for (let ms = startMs, count = 0; ms <= endMs && count < maxDays; ms += 86400000, count++) {
    dates.push(new Date(ms).toISOString().slice(0, 10));
  }
  return dates;
}

export function validateExaminationCalendar(
  calendar: CalendarPolicyConfig
): CalendarValidationResult {
  const errors: PolicyValidationIssue[] = [];

  const startMs = Date.parse(`${calendar.startDate}T00:00:00Z`);
  const endMs = Date.parse(`${calendar.endDate}T00:00:00Z`);

  if (Number.isNaN(startMs)) {
    errors.push({
      section: 'Calendar',
      field: 'startDate',
      severity: 'error',
      message: 'Valid examination start date is required.',
    });
  }
  if (Number.isNaN(endMs)) {
    errors.push({
      section: 'Calendar',
      field: 'endDate',
      severity: 'error',
      message: 'Valid examination end date is required.',
    });
  }
  if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs < startMs) {
    errors.push({
      section: 'Calendar',
      field: 'endDate',
      severity: 'error',
      message: 'Examination end date cannot precede the start date.',
    });
  }
  if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs - startMs > 90 * 86400000) {
    errors.push({
      section: 'Calendar',
      field: 'endDate',
      severity: 'error',
      message: 'Examination window cannot exceed 90 calendar days.',
    });
  }

  if (calendar.examDurationMinutes < 30 || calendar.examDurationMinutes > 360) {
    errors.push({
      section: 'Calendar',
      field: 'examDurationMinutes',
      severity: 'error',
      message: 'Standard examination duration must be between 30 and 360 minutes.',
    });
  }

  const fnStart = timeToMinutes(calendar.fnStartTime);
  const fnEnd = timeToMinutes(calendar.fnEndTime);
  if (fnStart < 0 || fnEnd < 0 || fnEnd <= fnStart) {
    errors.push({
      section: 'Calendar',
      field: 'fnTime',
      severity: 'error',
      message: 'Forenoon session end time must be strictly after start time.',
    });
  } else if (fnEnd - fnStart < calendar.examDurationMinutes) {
    errors.push({
      section: 'Calendar',
      field: 'fnTime',
      severity: 'error',
      message: `Forenoon session duration (${fnEnd - fnStart}m) is shorter than configured exam duration (${calendar.examDurationMinutes}m).`,
    });
  }

  if (calendar.sessionsPerDay === 2) {
    const anStart = timeToMinutes(calendar.anStartTime);
    const anEnd = timeToMinutes(calendar.anEndTime);
    if (anStart < 0 || anEnd < 0 || anEnd <= anStart) {
      errors.push({
        section: 'Calendar',
        field: 'anTime',
        severity: 'error',
        message: 'Afternoon session end time must be strictly after start time.',
      });
    } else {
      if (anEnd - anStart < calendar.examDurationMinutes) {
        errors.push({
          section: 'Calendar',
          field: 'anTime',
          severity: 'error',
          message: `Afternoon session duration (${anEnd - anStart}m) is shorter than configured exam duration (${calendar.examDurationMinutes}m).`,
        });
      }
      if (fnEnd > 0 && anStart <= fnEnd) {
        errors.push({
          section: 'Calendar',
          field: 'anStartTime',
          severity: 'error',
          message: 'Afternoon session cannot overlap or start before Forenoon session ends.',
        });
      }
    }
  }

  const allDates = enumerateDatesInRange(calendar.startDate, calendar.endDate);
  const holidaySet = new Set(calendar.holidays.map((h) => h.date));
  const nonWorkingSet = new Set(calendar.nonWorkingWeekdays);

  const holidayDatesInWindow: string[] = [];
  const nonWorkingDatesInWindow: string[] = [];
  const activeDates: string[] = [];

  for (const h of calendar.holidays) {
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs)) {
      const hMs = Date.parse(`${h.date}T00:00:00Z`);
      if (Number.isNaN(hMs) || hMs < startMs || hMs > endMs) {
        errors.push({
          section: 'Calendar',
          field: 'holidays',
          severity: 'warning',
          message: `Holiday "${h.date}" (${h.reason}) falls outside the configured examination date window.`,
        });
      }
    }
  }

  for (const d of allDates) {
    const weekday = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (holidaySet.has(d)) {
      holidayDatesInWindow.push(d);
    } else if (nonWorkingSet.has(weekday)) {
      nonWorkingDatesInWindow.push(d);
    } else {
      activeDates.push(d);
    }
  }

  if (allDates.length > 0 && activeDates.length === 0) {
    errors.push({
      section: 'Calendar',
      field: 'holidays',
      severity: 'error',
      message: 'Zero active examination days remain after excluding holidays and non-working days.',
    });
  }

  const hasHardError = errors.some((e) => e.severity === 'error');
  return {
    valid: !hasHardError,
    errors,
    activeDates,
    holidayDatesInWindow,
    nonWorkingDatesInWindow,
    generatedSlotsCount: activeDates.length * calendar.sessionsPerDay,
  };
}

export function buildExaminationSlotsFromCalendar(
  examinationId: string,
  calendar: CalendarPolicyConfig
): ExaminationSlot[] {
  const validation = validateExaminationCalendar(calendar);
  const slots: ExaminationSlot[] = [];

  validation.activeDates.forEach((dateStr, idx) => {
    const dayIndex = idx + 1;
    slots.push({
      id: `slot-d${dayIndex}-fn`,
      examinationId,
      dayIndex,
      date: dateStr,
      session: 'FN',
      label: `Day ${dayIndex} · Forenoon (${dateStr})`,
      startTime: calendar.fnStartTime,
      endTime: calendar.fnEndTime,
    });
    if (calendar.sessionsPerDay === 2) {
      slots.push({
        id: `slot-d${dayIndex}-an`,
        examinationId,
        dayIndex,
        date: dateStr,
        session: 'AN',
        label: `Day ${dayIndex} · Afternoon (${dateStr})`,
        startTime: calendar.anStartTime,
        endTime: calendar.anEndTime,
      });
    }
  });

  return slots;
}

export function assertMandatoryRulesIntegrity(
  rules: MandatoryRulesConfig
): PolicyValidationIssue[] {
  const issues: PolicyValidationIssue[] = [];
  const lockedKeys: Array<{ key: keyof MandatoryRulesConfig; label: string }> = [
    { key: 'preventDirectStudentClashes', label: 'Zero Direct Student Clashes' },
    { key: 'enforceRoomCapacityCeiling', label: 'Room Capacity Ceiling' },
    { key: 'enforceAccessibilityAccommodations', label: 'Accessibility & Sick-Room Mandates' },
    { key: 'enforceFacultyEligibility', label: 'Faculty Invigilation Eligibility' },
  ];
  for (const item of lockedKeys) {
    if (rules[item.key] !== true) {
      issues.push({
        section: 'Mandatory Rules',
        field: item.key,
        severity: 'error',
        message: `Mandatory rule "${item.label}" cannot be disabled or downgraded into an optimization preference.`,
      });
    }
  }
  return issues;
}

export function validateFullPolicy(policy: Policy): {
  valid: boolean;
  issues: PolicyValidationIssue[];
} {
  const issues: PolicyValidationIssue[] = [];

  const calResult = validateExaminationCalendar(policy.calendar);
  issues.push(...calResult.errors);
  issues.push(...assertMandatoryRulesIntegrity(policy.mandatoryRules));

  if (policy.minPreparationGapDays < 0 || policy.minPreparationGapDays > 7) {
    issues.push({
      section: 'Optimization Preferences',
      field: 'minPreparationGapDays',
      severity: 'error',
      message: 'Minimum preparation gap must be between 0 and 7 days.',
    });
  }
  if (policy.maxExamsPerDayPerStudent < 1 || policy.maxExamsPerDayPerStudent > 2) {
    issues.push({
      section: 'Mandatory Rules',
      field: 'maxExamsPerDayPerStudent',
      severity: 'error',
      message: 'Maximum exams per day per student must be 1 or 2.',
    });
  }
  if (policy.invigilatorsPerRoom < 1 || policy.invigilatorsPerRoom > 6) {
    issues.push({
      section: 'Mandatory Rules',
      field: 'invigilatorsPerRoom',
      severity: 'error',
      message: 'Invigilators per active room must be between 1 and 6.',
    });
  }

  for (const row of policy.facultyQuotas) {
    if (!row.designation.trim()) {
      issues.push({
        section: 'Faculty Quotas',
        field: row.id,
        severity: 'error',
        message: 'Faculty quota designation label cannot be empty.',
      });
    }
    if (row.active && row.eligible) {
      if (row.regularDutyQuota === null || row.regularDutyQuota < 0) {
        issues.push({
          section: 'Faculty Quotas',
          field: `${row.id}.regularDutyQuota`,
          severity: 'error',
          message: `Active eligible designation "${row.designation}" requires a verified non-negative regular duty quota.`,
        });
      }
      if (row.reserveDutyQuota === null || row.reserveDutyQuota < 0) {
        issues.push({
          section: 'Faculty Quotas',
          field: `${row.id}.reserveDutyQuota`,
          severity: 'error',
          message: `Active eligible designation "${row.designation}" requires a verified non-negative reserve duty quota.`,
        });
      }
    }
  }

  if (policy.taConfig.seatsPerTa < 5 || policy.taConfig.seatsPerTa > 200) {
    issues.push({
      section: 'TA Configuration',
      field: 'seatsPerTa',
      severity: 'error',
      message: 'TA-to-seat ratio must be between 1 TA per 5 seats and 1 TA per 200 seats.',
    });
  }
  if (policy.taConfig.maxWorkloadDifference < 0 || policy.taConfig.maxWorkloadDifference > 15) {
    issues.push({
      section: 'TA Configuration',
      field: 'maxWorkloadDifference',
      severity: 'error',
      message: 'Maximum TA duty workload difference must be between 0 and 15.',
    });
  }
  if (policy.taConfig.reserveValue < 0) {
    issues.push({
      section: 'TA Configuration',
      field: 'reserveValue',
      severity: 'error',
      message: 'TA reserve value cannot be negative.',
    });
  }
  if (policy.taConfig.eligiblePrograms.length === 0) {
    issues.push({
      section: 'TA Configuration',
      field: 'eligiblePrograms',
      severity: 'error',
      message: 'Select at least one eligible TA scholar program (PhD or MTech).',
    });
  }

  return {
    valid: !issues.some((i) => i.severity === 'error'),
    issues,
  };
}

export interface TaStaffingRequirement {
  activeRegularRoomsCount: number;
  activeSickRoomsCount: number;
  totalUsableSeats: number;
  baseTasPerSlotByRatio: number;
  perRoomFloorTasPerSlot: number;
  effectiveOperationalTasPerSlot: number;
  reserveTasPerSlot: number;
  totalTasNeededPerSlot: number;
  activeSlotCount: number;
  totalTaShiftsAcrossWindow: number;
  availableEligibleTasCount: number;
  averageDutiesPerEligibleTa: number;
  isRegistrySufficientForPeakSlot: boolean;
  fairnessMaxSpread: number;
}

export function applyRounding(value: number, method: TaPolicyConfig['roundingMethod']): number {
  if (method === 'floor') return Math.floor(value);
  if (method === 'round') return Math.round(value);
  return Math.ceil(value);
}

export function calculateTaStaffingRequirement(params: {
  rooms: Room[];
  slots: ExaminationSlot[];
  taConfig: TaPolicyConfig;
  taPerRoom: number;
  teachingAssistants: TeachingAssistant[];
}): TaStaffingRequirement {
  const { rooms, slots, taConfig, taPerRoom, teachingAssistants } = params;

  const activeRegularRooms = rooms.filter((r) => !r.isSickRoom && (r.available ?? true));
  const activeSickRooms = rooms.filter((r) => r.isSickRoom && (r.available ?? true));
  const totalUsableSeats = [...activeRegularRooms, ...activeSickRooms].reduce(
    (sum, r) => sum + r.capacity,
    0
  );

  let ratioSum = 0;
  for (const room of [...activeRegularRooms, ...activeSickRooms]) {
    if (room.capacity <= 0) continue;
    ratioSum += applyRounding(room.capacity / Math.max(1, taConfig.seatsPerTa), taConfig.roundingMethod);
  }
  const baseTasPerSlotByRatio = Math.max(ratioSum, 0);
  const perRoomFloorTasPerSlot =
    (activeRegularRooms.length + activeSickRooms.length) * Math.max(0, taPerRoom);
  const effectiveOperationalTasPerSlot = Math.max(baseTasPerSlotByRatio, perRoomFloorTasPerSlot);

  let reserveTasPerSlot = 0;
  if (taConfig.reservePolicy === 'fixed-per-slot') {
    reserveTasPerSlot = Math.max(0, Math.round(taConfig.reserveValue));
  } else if (taConfig.reservePolicy === 'percentage') {
    reserveTasPerSlot = applyRounding(
      (effectiveOperationalTasPerSlot * Math.max(0, taConfig.reserveValue)) / 100,
      taConfig.roundingMethod
    );
  }

  const totalTasNeededPerSlot = effectiveOperationalTasPerSlot + reserveTasPerSlot;
  const activeSlotCount = slots.length;
  const totalTaShiftsAcrossWindow = totalTasNeededPerSlot * activeSlotCount;

  const availableEligibleTas = teachingAssistants.filter((ta) => {
    if (!ta.available) return false;
    if (taConfig.requireVerifiedEligibility && !(ta.eligible ?? true)) return false;
    if (!taConfig.eligiblePrograms.includes(ta.program)) return false;
    if (taConfig.requireFullWindowAvailability && (ta.unavailableDates?.length ?? 0) > 0) {
      return false;
    }
    const availableDaysEstimate = Math.max(
      0,
      activeSlotCount - (ta.unavailableDates?.length ?? 0) * 2
    );
    if (availableDaysEstimate < taConfig.minAvailableSlotsRequired) return false;
    return true;
  });

  const availableEligibleTasCount = availableEligibleTas.length;
  const averageDutiesPerEligibleTa =
    availableEligibleTasCount > 0
      ? Number((totalTaShiftsAcrossWindow / availableEligibleTasCount).toFixed(1))
      : 0;

  return {
    activeRegularRoomsCount: activeRegularRooms.length,
    activeSickRoomsCount: activeSickRooms.length,
    totalUsableSeats,
    baseTasPerSlotByRatio,
    perRoomFloorTasPerSlot,
    effectiveOperationalTasPerSlot,
    reserveTasPerSlot,
    totalTasNeededPerSlot,
    activeSlotCount,
    totalTaShiftsAcrossWindow,
    availableEligibleTasCount,
    averageDutiesPerEligibleTa,
    isRegistrySufficientForPeakSlot: availableEligibleTasCount >= totalTasNeededPerSlot,
    fairnessMaxSpread: taConfig.maxWorkloadDifference,
  };
}

export function computePolicyDiff(previous: Policy, next: Policy): PolicyFieldDiff[] {
  const diffs: PolicyFieldDiff[] = [];

  const pushIfChanged = (
    section: PolicyFieldDiff['section'],
    fieldPath: string,
    label: string,
    beforeVal: unknown,
    afterVal: unknown
  ) => {
    const before = String(beforeVal);
    const after = String(afterVal);
    if (before !== after) {
      diffs.push({ section, fieldPath, label, before, after });
    }
  };

  // Calendar diffs
  pushIfChanged('Calendar', 'calendar.startDate', 'Examination Start Date', previous.calendar.startDate, next.calendar.startDate);
  pushIfChanged('Calendar', 'calendar.endDate', 'Examination End Date', previous.calendar.endDate, next.calendar.endDate);
  pushIfChanged('Calendar', 'calendar.examDurationMinutes', 'Exam Duration (mins)', previous.calendar.examDurationMinutes, next.calendar.examDurationMinutes);
  pushIfChanged('Calendar', 'calendar.sessionsPerDay', 'Sessions Per Day', previous.calendar.sessionsPerDay, next.calendar.sessionsPerDay);
  pushIfChanged('Calendar', 'calendar.fnTime', 'Forenoon Window', `${previous.calendar.fnStartTime}-${previous.calendar.fnEndTime}`, `${next.calendar.fnStartTime}-${next.calendar.fnEndTime}`);
  pushIfChanged('Calendar', 'calendar.anTime', 'Afternoon Window', `${previous.calendar.anStartTime}-${previous.calendar.anEndTime}`, `${next.calendar.anStartTime}-${next.calendar.anEndTime}`);
  pushIfChanged(
    'Calendar',
    'calendar.holidays',
    'Declared Holidays',
    previous.calendar.holidays.map((h) => h.date).sort().join(', ') || 'None',
    next.calendar.holidays.map((h) => h.date).sort().join(', ') || 'None'
  );
  pushIfChanged(
    'Calendar',
    'calendar.nonWorkingWeekdays',
    'Non-Working Weekdays',
    previous.calendar.nonWorkingWeekdays.slice().sort().join(', ') || 'None',
    next.calendar.nonWorkingWeekdays.slice().sort().join(', ') || 'None'
  );

  // Mandatory Rules & Operational Thresholds
  pushIfChanged('Mandatory Rules', 'maxExamsPerDayPerStudent', 'Max Exams / Day / Student', previous.maxExamsPerDayPerStudent, next.maxExamsPerDayPerStudent);
  pushIfChanged('Mandatory Rules', 'allowMorningAndAfternoonSameDay', 'Allow Same-Day FN + AN', previous.allowMorningAndAfternoonSameDay, next.allowMorningAndAfternoonSameDay);
  pushIfChanged('Mandatory Rules', 'invigilatorsPerRoom', 'Invigilators Per Active Room', previous.invigilatorsPerRoom, next.invigilatorsPerRoom);
  pushIfChanged('Mandatory Rules', 'maxConsecutiveDutiesPerFaculty', 'Max Consecutive Faculty Duties', previous.maxConsecutiveDutiesPerFaculty, next.maxConsecutiveDutiesPerFaculty);
  pushIfChanged('Mandatory Rules', 'reserveSickRoomCapacity', 'Reserved Sick-Room Capacity', previous.reserveSickRoomCapacity, next.reserveSickRoomCapacity);
  pushIfChanged('Mandatory Rules', 'mandatoryRules.enforceStrictPreparationGap', 'Strict Preparation Gap Enforcement', previous.mandatoryRules.enforceStrictPreparationGap, next.mandatoryRules.enforceStrictPreparationGap);
  pushIfChanged('Mandatory Rules', 'mandatoryRules.enforceStrictDepartmentMixing', 'Strict Department Mixing', previous.mandatoryRules.enforceStrictDepartmentMixing, next.mandatoryRules.enforceStrictDepartmentMixing);
  pushIfChanged('Mandatory Rules', 'mandatoryRules.enforceStrictSeatAdjacency', 'Strict Seat Adjacency Lock', previous.mandatoryRules.enforceStrictSeatAdjacency, next.mandatoryRules.enforceStrictSeatAdjacency);
  pushIfChanged('Mandatory Rules', 'mandatoryRules.enforceFacultyQuotaCaps', 'Enforce Faculty Duty Quotas', previous.mandatoryRules.enforceFacultyQuotaCaps, next.mandatoryRules.enforceFacultyQuotaCaps);
  pushIfChanged('Mandatory Rules', 'mandatoryRules.enforceTaWorkloadFairness', 'Enforce TA Workload Fairness', previous.mandatoryRules.enforceTaWorkloadFairness, next.mandatoryRules.enforceTaWorkloadFairness);

  // Optimization Preferences
  pushIfChanged('Optimization Preferences', 'minPreparationGapDays', 'Minimum Preparation Gap (Days)', previous.minPreparationGapDays, next.minPreparationGapDays);
  pushIfChanged('Optimization Preferences', 'enforceDepartmentInterleaving', 'Department Interleaving', previous.enforceDepartmentInterleaving, next.enforceDepartmentInterleaving);
  pushIfChanged('Optimization Preferences', 'prioritizeGroundFloorForAccessibility', 'Ground-Floor Priority', previous.prioritizeGroundFloorForAccessibility, next.prioritizeGroundFloorForAccessibility);
  pushIfChanged('Optimization Preferences', 'optimizationPreferences.targetRoomUtilizationPercent', 'Target Room Utilization (%)', previous.optimizationPreferences.targetRoomUtilizationPercent, next.optimizationPreferences.targetRoomUtilizationPercent);
  pushIfChanged('Optimization Preferences', 'optimizationPreferences.departmentInterleavingWeight', 'Interleaving Weight', previous.optimizationPreferences.departmentInterleavingWeight, next.optimizationPreferences.departmentInterleavingWeight);

  // Faculty Quotas
  const prevQuotaMap = new Map(previous.facultyQuotas.map((q) => [q.id, q]));
  for (const nq of next.facultyQuotas) {
    const pq = prevQuotaMap.get(nq.id);
    if (!pq) {
      diffs.push({
        section: 'Faculty Quotas',
        fieldPath: `facultyQuotas.${nq.id}`,
        label: `Added Designation (${nq.designation})`,
        before: 'None',
        after: `Reg: ${nq.regularDutyQuota ?? 'Unset'}, Res: ${nq.reserveDutyQuota ?? 'Unset'}`,
      });
    } else {
      pushIfChanged(
        'Faculty Quotas',
        `facultyQuotas.${nq.id}`,
        `${nq.designation} Quota Policy`,
        `Reg:${pq.regularDutyQuota ?? 'Unset'} Res:${pq.reserveDutyQuota ?? 'Unset'} Elig:${pq.eligible} Active:${pq.active}`,
        `Reg:${nq.regularDutyQuota ?? 'Unset'} Res:${nq.reserveDutyQuota ?? 'Unset'} Elig:${nq.eligible} Active:${nq.active}`
      );
    }
  }

  // TA Configuration
  pushIfChanged('TA Configuration', 'taPerRoom', 'Minimum TAs Per Room', previous.taPerRoom, next.taPerRoom);
  pushIfChanged('TA Configuration', 'taConfig.seatsPerTa', 'TA-to-Seat Ratio (1 : N)', previous.taConfig.seatsPerTa, next.taConfig.seatsPerTa);
  pushIfChanged('TA Configuration', 'taConfig.roundingMethod', 'Rounding Method', previous.taConfig.roundingMethod, next.taConfig.roundingMethod);
  pushIfChanged('TA Configuration', 'taConfig.maxWorkloadDifference', 'Max TA Workload Difference', previous.taConfig.maxWorkloadDifference, next.taConfig.maxWorkloadDifference);
  pushIfChanged('TA Configuration', 'taConfig.reservePolicy', 'TA Reserve Policy', `${previous.taConfig.reservePolicy} (${previous.taConfig.reserveValue})`, `${next.taConfig.reservePolicy} (${next.taConfig.reserveValue})`);
  pushIfChanged('TA Configuration', 'taConfig.eligiblePrograms', 'Eligible TA Programs', previous.taConfig.eligiblePrograms.join(', '), next.taConfig.eligiblePrograms.join(', '));

  return diffs;
}

export function bumpPolicyVersion(currentVersion: string, kind: 'minor' | 'major' = 'minor'): string {
  const parts = currentVersion.split('.').map((n) => Number(n));
  const major = Number.isFinite(parts[0]) ? parts[0] : 1;
  const minor = Number.isFinite(parts[1]) ? parts[1] : 0;
  if (kind === 'major') return `${major + 1}.0.0`;
  return `${major}.${minor + 1}.0`;
}

export function clonePolicy(policy: Policy): Policy {
  return JSON.parse(JSON.stringify(policy)) as Policy;
}
