import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSeedDataset } from './seedData';
import { runSchedulingPipeline } from './schedulerEngine';
import { runIndependentValidationAudit } from './validationAnalysisLogic';
import { analyzeScenarioImpact, executeLocalScenarioRepair } from './whatIfResilienceLogic';
import { performLocalPublicSeatLookup, validateRollNumberFormat } from './studentPortalLogic';
import {
  buildCsvWithMetadataHeader,
  buildExcelCompatibleSpreadsheet,
  buildReportMetadata,
  buildReportsDataset,
} from './reportsAnalyticsLogic';
import { serializeToCsv, validateImportFile } from './csvJsonIO';
import { ApiAdapterError, buildQueryString, sanitizeBaseUrl } from '../services/apiClient';

test('Validation audit evaluates all 8 categories and preserves NOT_CHECKED when schedule is absent', () => {
  const seed = generateSeedDataset(20261202);
  const emptyAudit = runIndependentValidationAudit({
    mode: 'development-seed',
    students: seed.students,
    courses: seed.courses,
    departments: seed.departments,
    registrations: seed.registrations,
    rooms: seed.rooms,
    seats: seed.seats,
    slots: seed.slots,
    faculty: seed.faculty,
    teachingAssistants: seed.teachingAssistants,
    policy: seed.defaultPolicy,
    timetable: null,
    roomAllocations: [],
    seatAllocations: [],
    facultyAssignments: [],
    taAssignments: [],
  });

  assert.equal(emptyAudit.categories.length, 8);
  assert.equal(
    emptyAudit.categories.find((c) => c.code === 'A')?.status,
    'NOT_CHECKED',
    'Must never convert NOT_CHECKED to PASS'
  );
  assert.equal(emptyAudit.categories.find((c) => c.code === 'B')?.status, 'NOT_CHECKED');
});

test('Validation audit runs cleanly on full seed schedule, builds constraint graph, and detects real shortages', () => {
  const seed = generateSeedDataset(20261202);
  const output = runSchedulingPipeline({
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

  const audit = runIndependentValidationAudit({
    mode: 'development-seed',
    students: seed.students,
    courses: seed.courses,
    departments: seed.departments,
    registrations: seed.registrations,
    rooms: seed.rooms,
    seats: seed.seats,
    slots: seed.slots,
    faculty: seed.faculty,
    teachingAssistants: seed.teachingAssistants,
    policy: seed.defaultPolicy,
    timetable: output.timetable,
    roomAllocations: output.roomAllocations,
    seatAllocations: output.seatAllocations,
    facultyAssignments: output.facultyAssignments,
    taAssignments: output.taAssignments,
  });

  assert.equal(audit.categories.length, 8);
  assert.equal(audit.categories.find((c) => c.code === 'A')?.status, 'WARNING'); // soft gap warnings on 14d window
  assert.ok(audit.graph.nodes.length > 15);
  assert.ok(audit.graph.edges.length > 5);

  // Simulate TA shortage by disabling most TAs without regenerating
  const starvedAudit = runIndependentValidationAudit({
    mode: 'development-seed',
    students: seed.students,
    courses: seed.courses,
    departments: seed.departments,
    registrations: seed.registrations,
    rooms: seed.rooms,
    seats: seed.seats,
    slots: seed.slots,
    faculty: seed.faculty,
    teachingAssistants: seed.teachingAssistants.slice(0, 1),
    policy: seed.defaultPolicy,
    timetable: output.timetable,
    roomAllocations: output.roomAllocations,
    seatAllocations: output.seatAllocations,
    facultyAssignments: output.facultyAssignments,
    taAssignments: output.taAssignments.slice(0, 2),
  });

  const taDiag = starvedAudit.diagnostics.find((d) => d.categoryCode === 'E');
  assert.ok(taDiag, 'Should produce TA shortage diagnostic explanation');
  assert.ok(taDiag.shortageCount > 0);
  assert.ok(taDiag.calculationExplanation.includes('TA duties are required'));
});

test('What-If Resilience impact analysis and repair workflow compute real diffs without mutating baseline', () => {
  const seed = generateSeedDataset(20261202);
  const baseline = runSchedulingPipeline({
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

  const regularRoom = seed.rooms.find((r) => !r.isSickRoom)!;
  const disruption = {
    type: 'room-unavailable' as const,
    targetId: regularRoom.id,
    targetLabel: regularRoom.code,
  };

  const ctx = {
    examinationId: seed.examination.id,
    originalGenerationId: 'run-test-1',
    students: seed.students,
    courses: seed.courses,
    departments: seed.departments,
    registrations: seed.registrations,
    rooms: seed.rooms,
    seats: seed.seats,
    slots: seed.slots,
    faculty: seed.faculty,
    teachingAssistants: seed.teachingAssistants,
    policy: seed.defaultPolicy,
    baselineTimetable: baseline.timetable,
    baselineRoomAllocations: baseline.roomAllocations,
    baselineSeatAllocations: baseline.seatAllocations,
    baselineFacultyAssignments: baseline.facultyAssignments,
    baselineTaAssignments: baseline.taAssignments,
    baselineValidationReport: baseline.validationReport,
  };

  const impact = analyzeScenarioImpact(disruption, ctx);
  assert.equal(impact.hasDirectImpact, true);
  assert.ok(impact.affectedStudentsCount > 0);

  const repair = executeLocalScenarioRepair({ disruption, context: ctx });
  assert.ok(repair.entityChanges.length > 0);
  // Confirm baseline rooms array remained untouched
  assert.equal(seed.rooms.some((r) => r.id === regularRoom.id), true);
  assert.equal(
    repair.repairedOutput.roomAllocations.some((ra) => ra.roomId === regularRoom.id),
    false
  );
});

test('Public Student Portal validates roll formats, enforces published gate, and shapes minimal DTOs', () => {
  const seed = generateSeedDataset(20261202);
  const output = runSchedulingPipeline({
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

  assert.equal(validateRollNumberFormat('<script>').valid, false);
  assert.equal(validateRollNumberFormat('CSE26B001').valid, true);

  const found = performLocalPublicSeatLookup({
    rollNumber: 'CSE26B001',
    context: {
      institution: seed.institution,
      examination: seed.examination,
      departments: seed.departments,
      semesters: seed.semesters,
      students: seed.students,
      courses: seed.courses,
      rooms: seed.rooms,
      slots: seed.slots,
      seatAllocations: output.seatAllocations,
    },
  });
  assert.equal(found.status, 'FOUND');
  assert.equal(found.cardTitle, 'Provisional Examination Seating Reference');
  assert.equal(found.isOfficialAdmitCard, false);
  assert.ok(found.exams.length > 0);

  const unpublished = performLocalPublicSeatLookup({
    rollNumber: 'CSE26B001',
    context: {
      institution: seed.institution,
      examination: { ...seed.examination, status: 'draft' },
      departments: seed.departments,
      semesters: seed.semesters,
      students: seed.students,
      courses: seed.courses,
      rooms: seed.rooms,
      slots: seed.slots,
      seatAllocations: output.seatAllocations,
    },
  });
  assert.equal(unpublished.status, 'NOT_PUBLISHED');
  assert.equal(unpublished.exams.length, 0);
});

test('Reports analytics keeps unsupported solver objective null and neutralizes CSV formula injection', () => {
  const seed = generateSeedDataset(20261202);
  const output = runSchedulingPipeline({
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

  const filters = { departmentId: 'all', session: 'all' as const, roomId: 'all' };
  const ds = buildReportsDataset({
    departments: seed.departments,
    students: seed.students,
    courses: seed.courses,
    registrations: seed.registrations,
    rooms: seed.rooms,
    slots: seed.slots,
    faculty: seed.faculty,
    teachingAssistants: seed.teachingAssistants,
    policy: seed.defaultPolicy,
    timetable: output.timetable,
    roomAllocations: output.roomAllocations,
    seatAllocations: output.seatAllocations,
    facultyAssignments: output.facultyAssignments,
    taAssignments: output.taAssignments,
    validationReport: output.validationReport,
    pastRuns: [],
    solverStatus: null,
    filters,
  });

  assert.equal(ds.optimization.objectiveScore, null);
  assert.equal(ds.overview.totalStudents, 600);

  const meta = buildReportMetadata({
    institution: seed.institution,
    reportTitle: 'Room Utilization Report',
    dataMode: 'development-seed',
    filters,
    departments: seed.departments,
    rooms: seed.rooms,
    validationReport: output.validationReport,
  });

  const csvOut = buildCsvWithMetadataHeader({
    meta,
    records: [{ col: '=CMD|calc', val: 42 }],
    columns: ['col', 'val'],
  });
  assert.ok(csvOut.includes("'=CMD|calc"));
  assert.ok(csvOut.includes('# DataSource,Development Seed'));

  const xlsOut = buildExcelCompatibleSpreadsheet({
    meta,
    records: ds.roomUtilization.slice(0, 2),
    columns: [
      { key: 'roomCode', label: 'Room' },
      { key: 'capacity', label: 'Capacity' },
    ],
  });
  assert.ok(xlsOut.includes('<table border="1">'));
});

test('Security helpers: CSV sanitization, file size/type validation, API URL validation, and query string building', () => {
  const formulaCsv = serializeToCsv([{ name: '=SUM(A1:A2)', ok: 'safe' }], ['name', 'ok']);
  assert.ok(formulaCsv.includes("'=SUM(A1:A2)"));

  assert.equal(validateImportFile({ name: 'bad.exe', size: 100 }).valid, false);
  assert.equal(validateImportFile({ name: 'huge.csv', size: 9 * 1024 * 1024 }).valid, false);
  assert.equal(validateImportFile({ name: 'students.csv', size: 1024 }).valid, true);

  assert.equal(sanitizeBaseUrl('http://localhost:5000/api/v1/'), 'http://localhost:5000/api/v1');
  assert.throws(() => sanitizeBaseUrl('javascript:alert(1)'), ApiAdapterError);

  const qs = buildQueryString({ page: 2, limit: 25, search: 'CSE', filters: { dept: 'all', status: 'active' } });
  assert.equal(qs, '?page=2&page_size=25&search=CSE&status=active');
});
