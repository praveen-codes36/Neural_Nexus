import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoMapHeaders,
  detectRegistrationAnomalies,
  getDepartmentDependencies,
  rebuildRoomSeatLayout,
  renameSeatLabel,
  validateMappedImportRows,
} from './institutionalDataLogic';
import { generateSeedDataset } from './seedData';

const seed = generateSeedDataset(20261202);

test('getDepartmentDependencies blocks raw delete when students/courses exist and permits empty delete', () => {
  const cseDeps = getDepartmentDependencies('dept-cse', {
    students: seed.students,
    courses: seed.courses,
    faculty: seed.faculty,
    teachingAssistants: seed.teachingAssistants,
  });
  assert.equal(cseDeps.canDeleteSafely, false);
  assert.ok(cseDeps.studentsCount > 0);
  assert.ok(cseDeps.coursesCount > 0);

  const emptyDeps = getDepartmentDependencies('dept-nonexistent', {
    students: seed.students,
    courses: seed.courses,
    faculty: seed.faculty,
    teachingAssistants: seed.teachingAssistants,
  });
  assert.equal(emptyDeps.canDeleteSafely, true);
  assert.equal(emptyDeps.totalDependencies, 0);
});

test('detectRegistrationAnomalies identifies duplicates and unregistered active students', () => {
  const extraStudent = {
    ...seed.students[0],
    id: 'stu-unregistered',
    rollNumber: 'CSE26B999',
  };
  const dupReg = {
    ...seed.registrations[0],
    id: 'reg-dup',
    verified: false,
  };
  const summary = detectRegistrationAnomalies({
    students: [...seed.students, extraStudent],
    courses: seed.courses,
    registrations: [...seed.registrations, dupReg],
  });

  assert.equal(summary.duplicatePairs.length, 1);
  assert.equal(summary.unregisteredStudents.length, 1);
  assert.equal(summary.unregisteredStudents[0].id, 'stu-unregistered');
  assert.equal(summary.unverifiedCount, 1);
});

test('rebuildRoomSeatLayout recalculates capacity dynamically and renameSeatLabel blocks duplicates', () => {
  const room = seed.rooms[0]; // 8x10 = 80
  const roomSeats = seed.seats.filter((s) => s.roomId === room.id);

  // Mark one seat unusable before resize
  const modified = roomSeats.map((s) =>
    s.row === 1 && s.column === 1 ? { ...s, usable: false } : s
  );

  const resized = rebuildRoomSeatLayout({
    roomId: room.id,
    existingSeats: modified,
    rows: 5,
    columns: 6,
    roomAccessible: true,
  });

  assert.equal(resized.seats.length, 30);
  assert.equal(resized.usableCapacity, 29);

  // Duplicate seat rename rejected
  const dupResult = renameSeatLabel(resized.seats, resized.seats[0].id, 'A2');
  assert.equal(dupResult.ok, false);

  // Unique seat rename accepted
  const okResult = renameSeatLabel(resized.seats, resized.seats[0].id, 'VIP1');
  assert.equal(okResult.ok, true);
});

test('validateMappedImportRows validates schema, references, and duplicates accurately', () => {
  const mapping = autoMapHeaders(
    ['rollNumber', 'name', 'email', 'department', 'semester'],
    'students'
  );
  assert.equal(mapping.rollNumber, 'rollNumber');
  assert.equal(mapping.department, 'department');

  const result = validateMappedImportRows({
    entity: 'students',
    columnMap: mapping,
    rawRows: [
      // Valid new student
      {
        rollNumber: 'CSE26B950',
        name: 'Aarav Kulkarni',
        email: '',
        department: 'CSE',
        semester: 'SEM-I',
      },
      // Duplicate of existing seed student
      {
        rollNumber: seed.students[0].rollNumber,
        name: 'Duplicate Student',
        email: 'dup@sample.edu.in',
        department: 'CSE',
        semester: 'SEM-I',
      },
      // Invalid department reference
      {
        rollNumber: 'XYZ26B001',
        name: 'Bad Dept',
        email: 'bad@sample.edu.in',
        department: 'NOPE',
        semester: 'SEM-I',
      },
    ],
    context: {
      departments: seed.departments,
      semesters: seed.semesters,
      students: seed.students,
      courses: seed.courses,
      registrations: seed.registrations,
      faculty: seed.faculty,
    },
  });

  assert.equal(result.validRecords.length, 1);
  assert.equal(result.duplicateCount, 1);
  assert.equal(result.referenceErrorCount, 1);
  assert.equal(result.issues.length, 2);
});
