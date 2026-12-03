import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeExaminationTimeline,
  computeHistoricalComparison,
  computeReadinessChecks,
  computeResourceUtilizationCharts,
  evaluateSystemHealth,
} from './dashboardMetrics';
import { generateSeedDataset } from './seedData';
import { runSchedulingPipeline } from './schedulerEngine';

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

test('computeReadinessChecks derives all 6 checks from real state without arbitrary percentages', () => {
  const checks = computeReadinessChecks({
    departments: seed.departments,
    students: seed.students,
    courses: seed.courses,
    registrations: seed.registrations,
    rooms: seed.rooms,
    faculty: seed.faculty,
    policy: seed.defaultPolicy,
    timetable: schedule.timetable,
    roomAllocations: schedule.roomAllocations,
    generationJob: {
      id: 'job-1',
      status: 'completed',
      startedAt: schedule.timetable.generatedAt,
      completedAt: schedule.timetable.generatedAt,
      progressPercent: 100,
      stageLabel: 'Done',
      scheduledCount: schedule.timetable.entries.length,
      totalCoursesCount: seed.courses.length,
      errorMessage: null,
    },
    validationReport: schedule.validationReport,
  });

  assert.equal(checks.length, 6);
  assert.equal(checks.find((c) => c.id === 'dataset')?.status, 'Ready');
  assert.equal(checks.find((c) => c.id === 'scheduling')?.status, 'Ready');

  // Clearing timetable must immediately degrade scheduling and validation readiness
  const clearedChecks = computeReadinessChecks({
    departments: seed.departments,
    students: seed.students,
    courses: seed.courses,
    registrations: seed.registrations,
    rooms: seed.rooms,
    faculty: seed.faculty,
    policy: seed.defaultPolicy,
    timetable: null,
    roomAllocations: [],
    generationJob: {
      id: 'job-idle',
      status: 'idle',
      startedAt: null,
      completedAt: null,
      progressPercent: 0,
      stageLabel: 'Idle',
      scheduledCount: 0,
      totalCoursesCount: 0,
      errorMessage: null,
    },
    validationReport: null,
  });

  assert.equal(clearedChecks.find((c) => c.id === 'scheduling')?.status, 'Pending');
  assert.equal(clearedChecks.find((c) => c.id === 'validation')?.status, 'Pending');
});

test('computeHistoricalComparison returns null when no baseline exists and accurate delta when present', () => {
  assert.equal(computeHistoricalComparison(600, null, 'studentCount'), null);

  const delta = computeHistoricalComparison(
    605,
    {
      capturedAt: '2026-12-01T10:00:00Z',
      studentCount: 600,
      courseCount: 161,
      roomCount: 7,
      availableFacultyCount: 40,
    },
    'studentCount'
  );
  assert.deepEqual(delta, { delta: 5, label: '+5 vs prior snapshot' });
});

test('computeResourceUtilizationCharts filters cleanly by department and session', () => {
  const allCharts = computeResourceUtilizationCharts({
    departments: seed.departments,
    courses: seed.courses,
    registrations: seed.registrations,
    rooms: seed.rooms,
    faculty: seed.faculty,
    teachingAssistants: seed.teachingAssistants,
    slots: seed.slots,
    timetable: schedule.timetable,
    roomAllocations: schedule.roomAllocations,
    facultyAssignments: schedule.facultyAssignments,
    taAssignments: schedule.taAssignments,
    departmentFilter: 'all',
    sessionFilter: 'all',
  });

  assert.equal(allCharts.departmentDistribution.length, 8);
  assert.equal(allCharts.classroomUtilization.length, 7);

  const cseOnly = computeResourceUtilizationCharts({
    departments: seed.departments,
    courses: seed.courses,
    registrations: seed.registrations,
    rooms: seed.rooms,
    faculty: seed.faculty,
    teachingAssistants: seed.teachingAssistants,
    slots: seed.slots,
    timetable: schedule.timetable,
    roomAllocations: schedule.roomAllocations,
    facultyAssignments: schedule.facultyAssignments,
    taAssignments: schedule.taAssignments,
    departmentFilter: 'dept-cse',
    sessionFilter: 'FN',
  });

  assert.equal(cseOnly.departmentDistribution.length, 1);
  assert.equal(cseOnly.departmentDistribution[0].code, 'CSE');
});

test('computeExaminationTimeline aggregates 14 exam days accurately', () => {
  const timeline = computeExaminationTimeline({
    slots: seed.slots,
    courses: seed.courses,
    timetable: schedule.timetable,
    roomAllocations: schedule.roomAllocations,
    departmentFilter: 'all',
    sessionFilter: 'all',
  });

  assert.equal(timeline.length, 14);
  const totalScheduled = timeline.reduce((s, d) => s + d.totalCourses, 0);
  assert.equal(totalScheduled, schedule.timetable.entries.length);
});

test('evaluateSystemHealth reports honest standby, unknown, and unavailable states', () => {
  const seedHealth = evaluateSystemHealth({
    dataMode: 'development-seed',
    apiBaseUrl: 'http://localhost:5000/api/v1',
    isChecking: false,
    probeResult: null,
    lastSyncedAt: null,
  });
  assert.equal(seedHealth.backendStatus, 'standby-seed');
  assert.equal(seedHealth.lastSyncedAt, null);

  const unknownLive = evaluateSystemHealth({
    dataMode: 'live-api',
    apiBaseUrl: 'http://localhost:5000/api/v1',
    isChecking: false,
    probeResult: null,
    lastSyncedAt: null,
  });
  assert.equal(unknownLive.backendStatus, 'unknown');
  assert.equal(unknownLive.databaseStatus, 'unknown');

  const failedLive = evaluateSystemHealth({
    dataMode: 'live-api',
    apiBaseUrl: 'http://localhost:5000/api/v1',
    isChecking: false,
    probeResult: {
      checkedAt: '2026-12-02T10:00:00Z',
      reachable: false,
      databaseConnected: null,
      optimizerConnected: null,
      detail: 'Connection refused',
    },
    lastSyncedAt: null,
  });
  assert.equal(failedLive.backendStatus, 'unavailable');
  assert.equal(failedLive.optimizerStatus, 'unavailable');
});
