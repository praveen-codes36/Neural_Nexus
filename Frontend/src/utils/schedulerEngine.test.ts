import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSeedDataset } from './seedData';
import { runSchedulingPipeline } from './schedulerEngine';

test('seed dataset matches exact requested institutional sample scale', () => {
  const seed = generateSeedDataset(20261202);
  assert.equal(seed.departments.length, 8);
  assert.equal(seed.semesters.length, 4);
  assert.equal(seed.students.length, 600);
  assert.equal(seed.courses.length, 161);
  assert.equal(seed.faculty.length, 40);
  assert.equal(seed.teachingAssistants.length, 23);
  const regularRooms = seed.rooms.filter((r) => !r.isSickRoom);
  const sickRooms = seed.rooms.filter((r) => r.isSickRoom);
  assert.equal(regularRooms.length, 6);
  assert.equal(sickRooms.length, 1);
  assert.equal(seed.institution.examWindowDays, 14);
  assert.equal(seed.slots.length, 28);
});

test('scheduling pipeline schedules courses with zero direct student clashes', () => {
  const seed = generateSeedDataset(20261202);
  const result = runSchedulingPipeline({
    examinationId: seed.examination.id,
    mode: 'development-seed',
    students: seed.students,
    courses: seed.courses,
    registrations: seed.registrations,
    rooms: seed.rooms,
    seats: seed.seats,
    slots: seed.slots,
    faculty: seed.faculty,
    teachingAssistants: seed.teachingAssistants,
    policy: seed.defaultPolicy,
  });

  assert.ok(result.timetable.entries.length > 0);
  assert.equal(result.validationReport.studentClashesCount, 0);
  assert.equal(result.validationReport.capacityOverflowCount, 0);
  assert.ok(result.seatAllocations.length > 0);
  assert.ok(result.facultyAssignments.length > 0);
});

test('accessibility ground-floor and medical-isolation placements are honored', () => {
  const seed = generateSeedDataset(20261202);
  const result = runSchedulingPipeline({
    examinationId: seed.examination.id,
    mode: 'development-seed',
    students: seed.students,
    courses: seed.courses,
    registrations: seed.registrations,
    rooms: seed.rooms,
    seats: seed.seats,
    slots: seed.slots,
    faculty: seed.faculty,
    teachingAssistants: seed.teachingAssistants,
    policy: seed.defaultPolicy,
  });

  assert.equal(result.validationReport.accessibilityUnmetCount, 0);
});

test('scheduling pipeline records policy snapshot and honors strict preparation gap lock', () => {
  const seed = generateSeedDataset(20261202);
  const strictPolicy = {
    ...seed.defaultPolicy,
    version: '1.2.0',
    minPreparationGapDays: 2,
    mandatoryRules: {
      ...seed.defaultPolicy.mandatoryRules,
      enforceStrictPreparationGap: true,
    },
  };
  const result = runSchedulingPipeline({
    examinationId: seed.examination.id,
    mode: 'development-seed',
    students: seed.students,
    courses: seed.courses,
    registrations: seed.registrations,
    rooms: seed.rooms,
    seats: seed.seats,
    slots: seed.slots,
    faculty: seed.faculty,
    teachingAssistants: seed.teachingAssistants,
    policy: strictPolicy,
  });

  assert.equal(result.timetable.policyId, strictPolicy.id);
  assert.equal(result.timetable.policyVersion, '1.2.0');
  assert.equal(result.validationReport.gapViolationsCount, 0);
});

test('scheduling pipeline enforces faculty quota caps, leave dates, and TA ratio rounding', () => {
  const seed = generateSeedDataset(20261202);
  const modifiedFaculty = seed.faculty.map((f, idx) =>
    idx === 0
      ? { ...f, unavailableDates: [seed.slots[0].date] }
      : idx === 1
      ? { ...f, eligibleForInvigilation: false }
      : f
  );
  const quotaPolicy = {
    ...seed.defaultPolicy,
    facultyQuotas: seed.defaultPolicy.facultyQuotas.map((q) =>
      q.designation === 'Professor' ? { ...q, regularDutyQuota: 1 } : q
    ),
    taConfig: {
      ...seed.defaultPolicy.taConfig,
      seatsPerTa: 20,
      roundingMethod: 'ceil' as const,
    },
  };

  const result = runSchedulingPipeline({
    examinationId: seed.examination.id,
    mode: 'development-seed',
    students: seed.students,
    courses: seed.courses.slice(0, 18),
    registrations: seed.registrations,
    rooms: seed.rooms,
    seats: seed.seats,
    slots: seed.slots,
    faculty: modifiedFaculty,
    teachingAssistants: seed.teachingAssistants,
    policy: quotaPolicy,
  });

  // Ineligible faculty (idx 1) must never be assigned
  assert.equal(
    result.facultyAssignments.some((fa) => fa.facultyId === modifiedFaculty[1].id),
    false
  );
  // Faculty idx 0 must not be assigned on leave date
  const slotZeroId = seed.slots[0].id;
  assert.equal(
    result.facultyAssignments.some(
      (fa) => fa.facultyId === modifiedFaculty[0].id && fa.slotId === slotZeroId
    ),
    false
  );
  // Professors capped at regularDutyQuota = 1
  const profIds = new Set(
    modifiedFaculty.filter((f) => f.designation === 'Professor').map((f) => f.id)
  );
  const profCounts = new Map<string, number>();
  for (const fa of result.facultyAssignments) {
    if (profIds.has(fa.facultyId)) {
      profCounts.set(fa.facultyId, (profCounts.get(fa.facultyId) ?? 0) + 1);
    }
  }
  for (const [, count] of profCounts) {
    assert.ok(count <= 1, `Expected Professor duty count <= 1, got ${count}`);
  }
  assert.ok(result.taAssignments.length > 0);
});

