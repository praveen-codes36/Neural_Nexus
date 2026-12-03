import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DevelopmentSeedSolverAdapter,
  diagnoseScheduleInfeasibility,
} from '../services/solverAdapter';
import { evaluatePreGenerationChecklist } from './schedulingWorkspaceLogic';
import { generateSeedDataset } from './seedData';
import {
  buildEnrichedTimetableEvents,
  detectTimetableConflicts,
  groupEventsIntoWeeks,
} from './timetableLogic';
import { buildTimetableExcelXml, buildTimetablePdfBytes } from './timetableExport';

test('pre-generation checklist separates blockers from warnings and blocks empty rooms', () => {
  const seed = generateSeedDataset(20261202);
  const okCheck = evaluatePreGenerationChecklist({
    students: seed.students,
    courses: seed.courses,
    registrations: seed.registrations,
    rooms: seed.rooms,
    faculty: seed.faculty,
    teachingAssistants: seed.teachingAssistants,
    slots: seed.slots,
    policy: seed.defaultPolicy,
    departments: seed.departments,
    selectedDepartmentIds: [],
  });
  assert.equal(okCheck.canGenerate, true);
  assert.equal(okCheck.blockers.length, 0);

  const blockedCheck = evaluatePreGenerationChecklist({
    students: seed.students,
    courses: seed.courses,
    registrations: seed.registrations,
    rooms: [],
    faculty: seed.faculty,
    teachingAssistants: seed.teachingAssistants,
    slots: seed.slots,
    policy: seed.defaultPolicy,
    departments: seed.departments,
    selectedDepartmentIds: [],
  });
  assert.equal(blockedCheck.canGenerate, false);
  assert.ok(blockedCheck.blockers.some((b) => b.id === 'rooms'));
});

test('DevelopmentSeedSolverAdapter transitions through async states, never fabricates progress %, and supports cancellation', async () => {
  const seed = generateSeedDataset(20261202);
  const adapter = new DevelopmentSeedSolverAdapter(
    () => ({
      students: seed.students,
      courses: seed.courses.slice(0, 12),
      registrations: seed.registrations,
      rooms: seed.rooms,
      seats: seed.seats,
      slots: seed.slots,
      faculty: seed.faculty,
      teachingAssistants: seed.teachingAssistants,
      policy: seed.defaultPolicy,
    }),
    20
  );

  const start = await adapter.startGeneration({
    examinationId: seed.examination.id,
    selectedDepartmentIds: [],
    policy: seed.defaultPolicy,
    slots: seed.slots,
    mode: 'development-seed',
    datasetMetadata: {
      studentCount: seed.students.length,
      courseCount: 12,
      registrationCount: seed.registrations.length,
      roomCount: seed.rooms.length,
      facultyCount: seed.faculty.length,
      taCount: seed.teachingAssistants.length,
    },
  });

  assert.equal(start.initialStatus.state, 'QUEUED');
  assert.equal(start.initialStatus.progressPercent, null);
  assert.equal(start.initialStatus.supportsProgressPercent, false);

  await new Promise((r) => setTimeout(r, 140));
  const completedStatus = await adapter.getGenerationStatus(start.jobId);
  assert.equal(completedStatus.state, 'COMPLETED');
  assert.equal(completedStatus.progressPercent, null);
  const result = await adapter.getGenerationResult(start.jobId);
  assert.ok(result.timetable.entries.length > 0);

  // Test cancellation before completion
  const start2 = await adapter.startGeneration({
    examinationId: seed.examination.id,
    selectedDepartmentIds: [],
    policy: seed.defaultPolicy,
    slots: seed.slots,
    mode: 'development-seed',
    datasetMetadata: {
      studentCount: seed.students.length,
      courseCount: 12,
      registrationCount: seed.registrations.length,
      roomCount: seed.rooms.length,
      facultyCount: seed.faculty.length,
      taCount: seed.teachingAssistants.length,
    },
  });
  const cancelled = await adapter.cancelGeneration(start2.jobId);
  assert.equal(cancelled.state, 'CANCELLED');
});

test('diagnoseScheduleInfeasibility produces actionable report when strict gap causes unscheduled courses', () => {
  const seed = generateSeedDataset(20261202);
  const infeasibility = diagnoseScheduleInfeasibility({
    output: {
      timetable: {
        id: 'tt-test',
        examinationId: seed.examination.id,
        generatedAt: new Date().toISOString(),
        mode: 'development-seed',
        entries: [],
        unscheduledCourseIds: [seed.courses[0].id],
      },
      roomAllocations: [],
      seatAllocations: [],
      facultyAssignments: [],
      taAssignments: [],
      validationReport: {
        id: 'val-test',
        generatedAt: new Date().toISOString(),
        status: 'failed',
        totalChecksRun: 6,
        hardViolationsCount: 1,
        softWarningsCount: 0,
        studentClashesCount: 0,
        gapViolationsCount: 0,
        capacityOverflowCount: 0,
        adjacencyConflictsCount: 0,
        accessibilityUnmetCount: 0,
        averageRoomUtilization: 0,
        issues: [],
      },
    },
    courses: seed.courses,
    registrations: seed.registrations,
    rooms: seed.rooms,
    faculty: seed.faculty,
    teachingAssistants: seed.teachingAssistants,
    slots: seed.slots.slice(0, 2),
    policy: {
      ...seed.defaultPolicy,
      mandatoryRules: {
        ...seed.defaultPolicy.mandatoryRules,
        enforceStrictPreparationGap: true,
      },
    },
  });

  assert.ok(infeasibility !== null);
  assert.ok(infeasibility.suggestedActions.length >= 2);
});

test('timetable conflict detection identifies direct student clashes accurately without modifying timetable', () => {
  const seed = generateSeedDataset(20261202);
  const c1 = seed.courses[0];
  const c2 = seed.courses[1];
  const st = seed.students[0];
  const slot = seed.slots[0];

  const conflictSummary = detectTimetableConflicts({
    timetable: {
      id: 'tt-clash',
      examinationId: seed.examination.id,
      generatedAt: new Date().toISOString(),
      mode: 'development-seed',
      entries: [
        { id: 'e1', courseId: c1.id, slotId: slot.id, roomAllocations: [], enrolledCount: 1 },
        { id: 'e2', courseId: c2.id, slotId: slot.id, roomAllocations: [], enrolledCount: 1 },
      ],
      unscheduledCourseIds: [],
    },
    slots: seed.slots,
    courses: [c1, c2],
    registrations: [
      { id: 'r1', studentId: st.id, courseId: c1.id, semesterId: st.semesterId, registrationType: 'regular', verified: true },
      { id: 'r2', studentId: st.id, courseId: c2.id, semesterId: st.semesterId, registrationType: 'regular', verified: true },
    ],
    students: [st],
    policy: seed.defaultPolicy,
  });

  assert.equal(conflictSummary.directClashesCount, 1);
  assert.ok(conflictSummary.affectedCourseIds.has(c1.id));
  assert.ok(conflictSummary.affectedCourseIds.has(c2.id));

  const enriched = buildEnrichedTimetableEvents({
    timetable: {
      id: 'tt-clash',
      examinationId: seed.examination.id,
      generatedAt: new Date().toISOString(),
      mode: 'development-seed',
      entries: [
        { id: 'e1', courseId: c1.id, slotId: slot.id, roomAllocations: [], enrolledCount: 1 },
        { id: 'e2', courseId: c2.id, slotId: slot.id, roomAllocations: [], enrolledCount: 1 },
      ],
      unscheduledCourseIds: [],
    },
    slots: seed.slots,
    courses: [c1, c2],
    departments: seed.departments,
    semesters: seed.semesters,
    rooms: seed.rooms,
    faculty: seed.faculty,
    teachingAssistants: seed.teachingAssistants,
    facultyAssignments: [],
    taAssignments: [],
    conflictsByCourseId: conflictSummary.conflictsByCourseId,
  });

  assert.equal(enriched[0].schedulingStatus, 'Conflict');
  const weeks = groupEventsIntoWeeks(enriched, seed.slots);
  assert.equal(weeks.length, 2);

  const excelXml = buildTimetableExcelXml(enriched, {
    institutionName: seed.institution.shortName,
    academicSession: seed.institution.academicSession,
    policyVersion: 'v1.0.0',
    filterSummary: 'All Departments',
    generatedAt: new Date().toISOString(),
  });
  assert.ok(excelXml.includes(c1.code));

  const pdfBytes = buildTimetablePdfBytes(enriched, {
    institutionName: seed.institution.shortName,
    academicSession: seed.institution.academicSession,
    policyVersion: 'v1.0.0',
    filterSummary: 'All Departments',
    generatedAt: new Date().toISOString(),
  });
  const pdfText = new TextDecoder().decode(pdfBytes);
  assert.ok(pdfText.startsWith('%PDF-1.4'));
  assert.ok(pdfText.includes('%%EOF'));
  assert.ok(pdfText.includes(c1.code));
});
