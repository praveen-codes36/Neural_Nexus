import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSeedDataset } from './seedData';
import { runSchedulingPipeline } from './schedulerEngine';
import { evaluateRoomAdjacency, buildSlotAllocationSummary } from './seatingAnalysisLogic';
import {
  analyzeFacultyWorkloads,
  analyzeTaWorkloads,
  evaluateWorkloadFairness,
  buildDutyHeatmapMatrix,
} from './dutyRosterLogic';
import { analyzeStudentPreparationGaps } from './preparationGapLogic';
import { buildAccessibilityOverview, buildAccessibleRoomRoute } from './accessibilityLogic';

test('evaluateRoomAdjacency accurately flags both horizontal and vertical same-department pairs', () => {
  const seed = generateSeedDataset(20261202);
  const room = seed.rooms[0];
  const deptA = seed.departments[0];
  const deptB = seed.departments[1];

  const badAllocs = [
    {
      id: 's1',
      slotId: 'slot-1',
      roomId: room.id,
      seatId: 'a1',
      seatLabel: 'A1',
      row: 1,
      column: 1,
      studentId: 'stu-1',
      courseId: 'c1',
      departmentId: deptA.id,
      isAccessibleSeat: false,
    },
    {
      id: 's2',
      slotId: 'slot-1',
      roomId: room.id,
      seatId: 'a2',
      seatLabel: 'A2',
      row: 1,
      column: 2,
      studentId: 'stu-2',
      courseId: 'c2',
      departmentId: deptA.id,
      isAccessibleSeat: false,
    },
    {
      id: 's3',
      slotId: 'slot-1',
      roomId: room.id,
      seatId: 'b1',
      seatLabel: 'B1',
      row: 2,
      column: 1,
      studentId: 'stu-3',
      courseId: 'c3',
      departmentId: deptA.id,
      isAccessibleSeat: false,
    },
  ];

  const audit = evaluateRoomAdjacency({
    room,
    seats: seed.seats,
    allocations: badAllocs,
    departments: seed.departments,
    policy: seed.defaultPolicy,
  });

  assert.equal(audit.horizontalViolations.length, 1);
  assert.equal(audit.verticalViolations.length, 1);
  assert.equal(audit.validationStatus, 'violations-detected');

  const cleanAllocs = [
    badAllocs[0],
    { ...badAllocs[1], departmentId: deptB.id },
    { ...badAllocs[2], departmentId: deptB.id },
  ];
  const cleanAudit = evaluateRoomAdjacency({
    room,
    seats: seed.seats,
    allocations: cleanAllocs,
    departments: seed.departments,
    policy: seed.defaultPolicy,
  });
  assert.equal(cleanAudit.allInvalidPairs.length, 0);
  assert.equal(cleanAudit.validationStatus, 'valid');
});

test('duty roster workload and fairness logic flags over-quota and calculates exact min-max spread', () => {
  const seed = generateSeedDataset(20261202);
  const schedule = runSchedulingPipeline({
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

  const facSummaries = analyzeFacultyWorkloads({
    faculty: seed.faculty,
    facultyAssignments: schedule.facultyAssignments,
    slots: seed.slots,
    rooms: seed.rooms,
    departments: seed.departments,
    policy: seed.defaultPolicy,
  });
  const taSummaries = analyzeTaWorkloads({
    teachingAssistants: seed.teachingAssistants,
    taAssignments: schedule.taAssignments,
    slots: seed.slots,
    rooms: seed.rooms,
    departments: seed.departments,
    policy: seed.defaultPolicy,
  });

  const fairness = evaluateWorkloadFairness({
    facultySummaries: facSummaries,
    taSummaries,
    policy: seed.defaultPolicy,
  });

  assert.equal(fairness.facultyOverLimitCount, 0);
  assert.equal(fairness.taOverLimitCount, 0);
  assert.ok(fairness.taSpread <= seed.defaultPolicy.taConfig.maxWorkloadDifference);
  assert.equal(fairness.taRuleSatisfied, true);

  const heatmap = buildDutyHeatmapMatrix({
    slots: seed.slots,
    facultySummaries: facSummaries,
    taSummaries,
  });
  assert.equal(heatmap.rows.length, seed.faculty.length + seed.teachingAssistants.length);
  assert.ok(heatmap.dates.length >= 14);
});

test('preparation gap analyzer separates calendar-day gaps, full free days, and exact hours between exams', () => {
  const seed = generateSeedDataset(20261202);
  const st = seed.students[0];
  const c1 = seed.courses[0];
  const c2 = seed.courses[1];
  const slotDay1FN = seed.slots.find((s) => s.dayIndex === 1 && s.session === 'FN')!;
  const slotDay3AN = seed.slots.find((s) => s.dayIndex === 3 && s.session === 'AN')!;

  const result = analyzeStudentPreparationGaps({
    students: [st],
    courses: [c1, c2],
    departments: seed.departments,
    semesters: seed.semesters,
    registrations: [
      { id: 'r1', studentId: st.id, courseId: c1.id, semesterId: st.semesterId, registrationType: 'regular', verified: true },
      { id: 'r2', studentId: st.id, courseId: c2.id, semesterId: st.semesterId, registrationType: 'regular', verified: true },
    ],
    timetable: {
      id: 'tt-gap',
      examinationId: seed.examination.id,
      generatedAt: new Date().toISOString(),
      mode: 'development-seed',
      entries: [
        { id: 'e1', courseId: c1.id, slotId: slotDay1FN.id, roomAllocations: [], enrolledCount: 1 },
        { id: 'e2', courseId: c2.id, slotId: slotDay3AN.id, roomAllocations: [], enrolledCount: 1 },
      ],
      unscheduledCourseIds: [],
    },
    slots: seed.slots,
    policy: seed.defaultPolicy,
  });

  assert.equal(result.hasExplicitPolicyScoringFormula, false);
  const tr = result.studentAnalyses[0].transitions[0];
  assert.equal(tr.calendarDayGap, 2);
  assert.equal(tr.fullFreeDays, 1);
  // 2026-12-07 12:30 to 2026-12-09 14:30 = 50 hours
  assert.equal(tr.hoursBetweenExams, 50);
});

test('accessibility logic verifies ground-floor wheelchair compliance and builds truthful building route', () => {
  const seed = generateSeedDataset(20261202);
  const schedule = runSchedulingPipeline({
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

  const overview = buildAccessibilityOverview({
    students: seed.students,
    departments: seed.departments,
    rooms: seed.rooms,
    seats: seed.seats,
    seatAllocations: schedule.seatAllocations,
    facultyAssignments: schedule.facultyAssignments,
    taAssignments: schedule.taAssignments,
    faculty: seed.faculty,
    teachingAssistants: seed.teachingAssistants,
    slots: seed.slots,
    policy: seed.defaultPolicy,
  });

  assert.ok(overview.totalCandidatesRequiringAccommodations > 0);
  assert.equal(overview.nonCompliantCount, 0);
  assert.equal(overview.sickRoomAvailable, true);

  const groundRoute = buildAccessibleRoomRoute(seed.rooms[0]);
  assert.equal(groundRoute.requiresElevator, false);
  assert.equal(groundRoute.stepFreeVerified, true);

  const upperRoom = seed.rooms.find((r) => r.floor === 2)!;
  const upperRoute = buildAccessibleRoomRoute(upperRoom);
  assert.equal(upperRoute.requiresElevator, true);
  assert.equal(upperRoute.stepFreeVerified, false);

  const summary = buildSlotAllocationSummary({
    rooms: seed.rooms,
    seatAllocations: schedule.seatAllocations,
    students: seed.students,
    departments: seed.departments,
    slotId: seed.slots[0]?.id ?? '',
  });
  assert.ok(summary.remainingSeatsCampusWide >= 0);
});
