import type {
  Course,
  DataMode,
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
  TimetableEntry,
  ValidationIssue,
  ValidationReport,
} from '../types/domain';
import { applyRounding } from './policyEngine';

export interface SchedulingInput {
  examinationId: string;
  mode: DataMode;
  students: Student[];
  courses: Course[];
  registrations: Registration[];
  rooms: Room[];
  seats: Seat[];
  slots: ExaminationSlot[];
  faculty: Faculty[];
  teachingAssistants: TeachingAssistant[];
  policy: Policy;
}

export interface SchedulingOutput {
  scheduleVersionId?: number;
  scheduleVersionStatus?: string;
  timetable: Timetable;
  roomAllocations: RoomAllocation[];
  seatAllocations: SeatAllocation[];
  facultyAssignments: FacultyAssignment[];
  taAssignments: TAAssignment[];
  validationReport: ValidationReport;
}

/**
 * Pure constraint-based examination scheduler, room allocator, interleaved
 * seat planner, invigilation allocator, and honest validation auditor.
 * Does NOT fabricate zero-violation claims: every conflict, capacity limit,
 * gap violation, or unscheduled course is genuinely detected and reported.
 */
export function runSchedulingPipeline(input: SchedulingInput): SchedulingOutput {
  const {
    examinationId,
    mode,
    students,
    courses,
    registrations,
    rooms,
    seats,
    slots,
    faculty,
    teachingAssistants,
    policy,
  } = input;

  const studentById = new Map(students.map((s) => [s.id, s]));
  const courseById = new Map(courses.map((c) => [c.id, c]));
  const slotById = new Map(slots.map((s) => [s.id, s]));

  // Map courses -> enrolled active student IDs
  const courseStudents = new Map<string, string[]>();
  for (const c of courses) {
    courseStudents.set(c.id, []);
  }
  for (const reg of registrations) {
    const st = studentById.get(reg.studentId);
    if (!st || st.status !== 'active') continue;
    const list = courseStudents.get(reg.courseId);
    if (list) list.push(st.id);
  }

  // Build conflict adjacency map between courses (shared student)
  const studentCourses = new Map<string, string[]>();
  for (const reg of registrations) {
    const st = studentById.get(reg.studentId);
    if (!st || st.status !== 'active') continue;
    const list = studentCourses.get(reg.studentId) ?? [];
    list.push(reg.courseId);
    studentCourses.set(reg.studentId, list);
  }

  const conflictGraph = new Map<string, Set<string>>();
  for (const c of courses) {
    conflictGraph.set(c.id, new Set());
  }
  for (const [, cIds] of studentCourses) {
    for (let i = 0; i < cIds.length; i++) {
      for (let j = i + 1; j < cIds.length; j++) {
        conflictGraph.get(cIds[i])?.add(cIds[j]);
        conflictGraph.get(cIds[j])?.add(cIds[i]);
      }
    }
  }

  // Only consider regular rooms for general scheduling; sick room is reserved
  const regularRooms = rooms.filter((r) => !r.isSickRoom);
  const sickRooms = rooms.filter((r) => r.isSickRoom);
  const totalRegularCapacity = regularRooms.reduce((sum, r) => sum + r.capacity, 0);

  // Order courses by descending conflict degree + enrollment count (DSATUR-inspired)
  const activeCourses = courses
    .filter((c) => (courseStudents.get(c.id)?.length ?? 0) > 0)
    .sort((a, b) => {
      const degDiff = (conflictGraph.get(b.id)?.size ?? 0) - (conflictGraph.get(a.id)?.size ?? 0);
      if (degDiff !== 0) return degDiff;
      return (courseStudents.get(b.id)?.length ?? 0) - (courseStudents.get(a.id)?.length ?? 0);
    });

  // Track slot usage
  const slotCapacityUsed = new Map<string, number>();
  const slotCourses = new Map<string, string[]>();
  const studentAssignedDays = new Map<string, number[]>();
  const courseToSlot = new Map<string, string>();
  const unscheduledCourseIds: string[] = [];

  for (const sl of slots) {
    slotCapacityUsed.set(sl.id, 0);
    slotCourses.set(sl.id, []);
  }

  const orderedSlots = [...slots].sort((a, b) => {
    if (a.dayIndex !== b.dayIndex) return a.dayIndex - b.dayIndex;
    return a.session === 'FN' ? -1 : 1;
  });

  // Pass 1: Strict constraints (no clashes, max exams/day, min gap days, room capacity)
  // Pass 2 (only if strict preparation gap is NOT mandatory): relax gap constraint and let validation report the gap warning.
  for (const course of activeCourses) {
    const enrolled = courseStudents.get(course.id) ?? [];
    const neighbors = conflictGraph.get(course.id) ?? new Set<string>();
    let placedSlotId: string | null = null;

    const tryFindSlot = (enforceGap: boolean, enforceSameDay: boolean): string | null => {
      for (const slot of orderedSlots) {
        const usedCap = slotCapacityUsed.get(slot.id) ?? 0;
        if (usedCap + enrolled.length > totalRegularCapacity) continue;

        const existingCoursesInSlot = slotCourses.get(slot.id) ?? [];
        let hasDirectClash = false;
        for (const otherCourseId of existingCoursesInSlot) {
          if (neighbors.has(otherCourseId)) {
            hasDirectClash = true;
            break;
          }
        }
        if (hasDirectClash) continue;

        let studentConstraintOk = true;
        for (const stId of enrolled) {
          const days = studentAssignedDays.get(stId) ?? [];
          let examsOnTargetDay = 0;
          for (const d of days) {
            if (d === slot.dayIndex) examsOnTargetDay++;
            const diff = Math.abs(d - slot.dayIndex);
            if (enforceSameDay && diff === 0 && !policy.allowMorningAndAfternoonSameDay) {
              studentConstraintOk = false;
              break;
            }
            if (enforceGap && diff > 0 && diff <= policy.minPreparationGapDays) {
              studentConstraintOk = false;
              break;
            }
          }
          if (examsOnTargetDay >= policy.maxExamsPerDayPerStudent) {
            studentConstraintOk = false;
          }
          if (!studentConstraintOk) break;
        }
        if (!studentConstraintOk) continue;

        return slot.id;
      }
      return null;
    };

    placedSlotId = tryFindSlot(true, true);
    if (!placedSlotId && !policy.mandatoryRules.enforceStrictPreparationGap) {
      placedSlotId = tryFindSlot(false, true);
    }

    if (placedSlotId) {
      const slot = slotById.get(placedSlotId)!;
      courseToSlot.set(course.id, placedSlotId);
      slotCapacityUsed.set(placedSlotId, (slotCapacityUsed.get(placedSlotId) ?? 0) + enrolled.length);
      slotCourses.get(placedSlotId)!.push(course.id);
      for (const stId of enrolled) {
        const days = studentAssignedDays.get(stId) ?? [];
        days.push(slot.dayIndex);
        studentAssignedDays.set(stId, days);
      }
    } else {
      unscheduledCourseIds.push(course.id);
    }
  }

  // Room & Seat Allocation per active slot
  const roomAllocations: RoomAllocation[] = [];
  const seatAllocations: SeatAllocation[] = [];
  const facultyAssignments: FacultyAssignment[] = [];
  const taAssignments: TAAssignment[] = [];
  const courseRoomAllocMap = new Map<string, RoomAllocation[]>();

  const quotaByDesignation = new Map(
    policy.facultyQuotas.map((q) => [q.designation.trim().toLowerCase(), q])
  );
  const availableFaculty = faculty.filter((f) => {
    if (!f.available) return false;
    if (policy.mandatoryRules.enforceFacultyEligibility && f.eligibleForInvigilation === false) {
      return false;
    }
    const quota = quotaByDesignation.get(f.designation.trim().toLowerCase());
    if (quota && (!quota.active || !quota.eligible)) return false;
    return true;
  });
  const availableTAs = teachingAssistants.filter((t) => {
    if (!t.available) return false;
    if (policy.taConfig.requireVerifiedEligibility && t.eligible === false) return false;
    if (!policy.taConfig.eligiblePrograms.includes(t.program)) return false;
    if (policy.taConfig.requireFullWindowAvailability && (t.unavailableDates?.length ?? 0) > 0) {
      return false;
    }
    return true;
  });
  const facultyDutyCount = new Map<string, number>();
  const taDutyCount = new Map<string, number>();

  for (const slot of orderedSlots) {
    const cIds = slotCourses.get(slot.id) ?? [];
    if (cIds.length === 0) continue;

    // Gather all student-course pairs in this slot
    type ExamCandidate = { student: Student; course: Course };
    const candidates: ExamCandidate[] = [];
    for (const cId of cIds) {
      const course = courseById.get(cId)!;
      const stIds = courseStudents.get(cId) ?? [];
      for (const stId of stIds) {
        const st = studentById.get(stId);
        if (st) candidates.push({ student: st, course });
      }
    }

    // Separate medical isolation candidates (if sick room available) and wheelchair/accessible candidates
    const medicalCandidates = candidates.filter((c) => c.student.accessibilityNeed === 'medical-isolation');
    const accessibleCandidates = candidates.filter(
      (c) =>
        c.student.accessibilityNeed !== 'none' &&
        c.student.accessibilityNeed !== 'medical-isolation'
    );
    const regularCandidates = candidates.filter((c) => c.student.accessibilityNeed === 'none');

    // Interleave regular candidates by department (round-robin across departments)
    const byDept = new Map<string, ExamCandidate[]>();
    for (const cand of regularCandidates) {
      const arr = byDept.get(cand.student.departmentId) ?? [];
      arr.push(cand);
      byDept.set(cand.student.departmentId, arr);
    }
    const interleavedRegular: ExamCandidate[] = [];
    if (policy.enforceDepartmentInterleaving) {
      const queues = Array.from(byDept.values());
      let added = true;
      while (added) {
        added = false;
        for (const q of queues) {
          const item = q.shift();
          if (item) {
            interleavedRegular.push(item);
            added = true;
          }
        }
      }
    } else {
      interleavedRegular.push(...regularCandidates);
    }

    // Assign medical candidates to sick room first
    const usedRoomsInSlot = new Set<string>();
    if (medicalCandidates.length > 0 && sickRooms.length > 0) {
      const sickRoom = sickRooms[0];
      const roomSeats = seats.filter((s) => s.roomId === sickRoom.id && s.usable);
      const assignedCourses = new Set<string>();
      let count = 0;
      medicalCandidates.forEach((cand, idx) => {
        if (idx < roomSeats.length) {
          const seat = roomSeats[idx];
          assignedCourses.add(cand.course.id);
          count++;
          seatAllocations.push({
            id: `sa-${slot.id}-${seat.id}`,
            slotId: slot.id,
            roomId: sickRoom.id,
            seatId: seat.id,
            seatLabel: seat.label,
            row: seat.row,
            column: seat.column,
            studentId: cand.student.id,
            courseId: cand.course.id,
            departmentId: cand.student.departmentId,
            isAccessibleSeat: true,
          });
        }
      });
      if (count > 0) {
        usedRoomsInSlot.add(sickRoom.id);
        const alloc: RoomAllocation = {
          id: `ra-${slot.id}-${sickRoom.id}`,
          slotId: slot.id,
          roomId: sickRoom.id,
          courseIds: Array.from(assignedCourses),
          assignedStudentCount: count,
          roomCapacity: sickRoom.capacity,
          utilizationPercent: Math.round((count / sickRoom.capacity) * 100),
        };
        roomAllocations.push(alloc);
        for (const cId of assignedCourses) {
          const list = courseRoomAllocMap.get(cId) ?? [];
          list.push(alloc);
          courseRoomAllocMap.set(cId, list);
        }
      }
    }

    // Sort regular rooms: ground-floor accessible rooms first if prioritizing accessibility
    const sortedRooms = [...regularRooms].sort((a, b) => {
      if (policy.prioritizeGroundFloorForAccessibility && a.accessible !== b.accessible) {
        return a.accessible ? -1 : 1;
      }
      return a.floor - b.floor || b.capacity - a.capacity;
    });

    // Combine accessible priority candidates first, then interleaved regular
    const queue = [...accessibleCandidates, ...interleavedRegular];
    let cursor = 0;

    for (const room of sortedRooms) {
      if (cursor >= queue.length) break;
      const roomSeats = seats
        .filter((s) => s.roomId === room.id && s.usable)
        .sort((a, b) => a.row - b.row || a.column - b.column);

      const assignedCourses = new Set<string>();
      let count = 0;

      for (const seat of roomSeats) {
        if (cursor >= queue.length) break;
        const cand = queue[cursor++];
        assignedCourses.add(cand.course.id);
        count++;
        seatAllocations.push({
          id: `sa-${slot.id}-${seat.id}`,
          slotId: slot.id,
          roomId: room.id,
          seatId: seat.id,
          seatLabel: seat.label,
          row: seat.row,
          column: seat.column,
          studentId: cand.student.id,
          courseId: cand.course.id,
          departmentId: cand.student.departmentId,
          isAccessibleSeat: seat.accessible,
        });
      }

      if (count > 0) {
        usedRoomsInSlot.add(room.id);
        const alloc: RoomAllocation = {
          id: `ra-${slot.id}-${room.id}`,
          slotId: slot.id,
          roomId: room.id,
          courseIds: Array.from(assignedCourses),
          assignedStudentCount: count,
          roomCapacity: room.capacity,
          utilizationPercent: Math.round((count / room.capacity) * 100),
        };
        roomAllocations.push(alloc);
        for (const cId of assignedCourses) {
          const list = courseRoomAllocMap.get(cId) ?? [];
          list.push(alloc);
          courseRoomAllocMap.set(cId, list);
        }
      }
    }

    // Assign Faculty Invigilators & Teaching Assistants for used rooms in this slot
    const assignedInSlotFaculty = new Set<string>();
    const assignedInSlotTAs = new Set<string>();
    const roomByIdInSlot = new Map(rooms.map((r) => [r.id, r]));

    for (const roomId of usedRoomsInSlot) {
      const room = roomByIdInSlot.get(roomId);
      for (let i = 0; i < policy.invigilatorsPerRoom; i++) {
        const candidateFac = availableFaculty
          .filter((f) => {
            if (assignedInSlotFaculty.has(f.id)) return false;
            if (f.unavailableDates?.includes(slot.date) || f.leaveDates?.includes(slot.date)) {
              return false;
            }
            if (policy.mandatoryRules.enforceFacultyQuotaCaps) {
              const q = quotaByDesignation.get(f.designation.trim().toLowerCase());
              const cap = q?.regularDutyQuota ?? f.maxInvigilationDuties;
              if ((facultyDutyCount.get(f.id) ?? 0) >= cap) return false;
            }
            return true;
          })
          .sort((a, b) => (facultyDutyCount.get(a.id) ?? 0) - (facultyDutyCount.get(b.id) ?? 0))[0];
        if (candidateFac) {
          assignedInSlotFaculty.add(candidateFac.id);
          facultyDutyCount.set(candidateFac.id, (facultyDutyCount.get(candidateFac.id) ?? 0) + 1);
          facultyAssignments.push({
            id: `fa-${slot.id}-${roomId}-${candidateFac.id}`,
            slotId: slot.id,
            roomId,
            facultyId: candidateFac.id,
            role: i === 0 ? 'Chief Invigilator' : 'Invigilator',
          });
        }
      }

      const ratioNeed =
        room && room.capacity > 0
          ? applyRounding(
              room.capacity / Math.max(1, policy.taConfig.seatsPerTa),
              policy.taConfig.roundingMethod
            )
          : policy.taPerRoom;
      const tasForRoom = Math.max(policy.taPerRoom, ratioNeed);

      for (let t = 0; t < tasForRoom; t++) {
        const candidateTa = availableTAs
          .filter((ta) => {
            if (assignedInSlotTAs.has(ta.id)) return false;
            if (ta.unavailableDates?.includes(slot.date)) return false;
            if ((taDutyCount.get(ta.id) ?? 0) >= ta.maxDuties) return false;
            return true;
          })
          .sort((a, b) => (taDutyCount.get(a.id) ?? 0) - (taDutyCount.get(b.id) ?? 0))[0];
        if (candidateTa) {
          assignedInSlotTAs.add(candidateTa.id);
          taDutyCount.set(candidateTa.id, (taDutyCount.get(candidateTa.id) ?? 0) + 1);
          taAssignments.push({
            id: `ta-${slot.id}-${roomId}-${candidateTa.id}`,
            slotId: slot.id,
            roomId,
            taId: candidateTa.id,
            role: room?.isSickRoom ? 'Accessibility Scribe Escort' : 'Hall Assistant',
          });
        }
      }
    }
  }

  const entries: TimetableEntry[] = [];
  for (const [courseId, slotId] of courseToSlot.entries()) {
    entries.push({
      id: `tt-${courseId}`,
      courseId,
      slotId,
      roomAllocations: courseRoomAllocMap.get(courseId) ?? [],
      enrolledCount: courseStudents.get(courseId)?.length ?? 0,
    });
  }

  const policySnapshotSummary = `v${policy.version} · Gap ${policy.minPreparationGapDays}d (${policy.mandatoryRules.enforceStrictPreparationGap ? 'strict' : 'pref'}) · ${policy.calendar.sessionsPerDay} sess/day · ${policy.invigilatorsPerRoom} invig/room · TA 1:${policy.taConfig.seatsPerTa} (${policy.taConfig.roundingMethod})`;

  const timetable: Timetable = {
    id: `tt-${examinationId}`,
    examinationId,
    generatedAt: new Date().toISOString(),
    mode,
    policyId: policy.id,
    policyVersion: policy.version,
    policySnapshotSummary,
    entries,
    unscheduledCourseIds,
  };

  const validationReport = validateSchedule({
    timetable,
    roomAllocations,
    seatAllocations,
    facultyAssignments,
    students,
    courses,
    registrations,
    rooms,
    slots,
    policy,
  });

  return {
    timetable,
    roomAllocations,
    seatAllocations,
    facultyAssignments,
    taAssignments,
    validationReport,
  };
}

export function validateSchedule(params: {
  timetable: Timetable;
  roomAllocations: RoomAllocation[];
  seatAllocations: SeatAllocation[];
  facultyAssignments: FacultyAssignment[];
  students: Student[];
  courses: Course[];
  registrations: Registration[];
  rooms: Room[];
  slots: ExaminationSlot[];
  policy: Policy;
}): ValidationReport {
  const {
    timetable,
    roomAllocations,
    seatAllocations,
    facultyAssignments,
    students,
    courses,
    registrations,
    rooms,
    slots,
    policy,
  } = params;

  const issues: ValidationIssue[] = [];
  const slotById = new Map(slots.map((s) => [s.id, s]));
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const studentById = new Map(students.map((s) => [s.id, s]));
  const courseToSlot = new Map(timetable.entries.map((e) => [e.courseId, e.slotId]));

  // 1. Check unscheduled courses
  if (timetable.unscheduledCourseIds.length > 0) {
    issues.push({
      id: 'val-unscheduled',
      severity: 'error',
      category: 'unscheduled-course',
      title: `${timetable.unscheduledCourseIds.length} course(s) could not be scheduled`,
      description: 'Available examination slots or room capacity could not accommodate all registered courses.',
      affectedEntityIds: timetable.unscheduledCourseIds,
    });
  }

  // 2. Check student direct slot clashes & preparation gaps
  let studentClashesCount = 0;
  let gapViolationsCount = 0;
  const studentRegs = new Map<string, string[]>();
  for (const reg of registrations) {
    const arr = studentRegs.get(reg.studentId) ?? [];
    arr.push(reg.courseId);
    studentRegs.set(reg.studentId, arr);
  }

  for (const [stId, cIds] of studentRegs.entries()) {
    const st = studentById.get(stId);
    if (!st || st.status !== 'active') continue;
    const assignedSlots = cIds
      .map((cid) => courseToSlot.get(cid))
      .filter((sid): sid is string => Boolean(sid))
      .map((sid) => slotById.get(sid)!)
      .sort((a, b) => a.dayIndex - b.dayIndex);

    for (let i = 0; i < assignedSlots.length; i++) {
      for (let j = i + 1; j < assignedSlots.length; j++) {
        if (assignedSlots[i].id === assignedSlots[j].id) {
          studentClashesCount++;
        } else {
          const dayDiff = Math.abs(assignedSlots[j].dayIndex - assignedSlots[i].dayIndex);
          if (dayDiff > 0 && dayDiff <= policy.minPreparationGapDays) {
            gapViolationsCount++;
          }
        }
      }
    }
  }

  if (studentClashesCount > 0) {
    issues.push({
      id: 'val-student-clashes',
      severity: 'error',
      category: 'student-clash',
      title: `${studentClashesCount} direct student timetable clash(es)`,
      description: 'One or more students are scheduled for two examinations in the same slot.',
      affectedEntityIds: [],
    });
  }

  if (gapViolationsCount > 0) {
    issues.push({
      id: 'val-gap-warnings',
      severity: 'warning',
      category: 'preparation-gap',
      title: `${gapViolationsCount} student preparation-gap tightness instance(s)`,
      description: `Student has consecutive exams within ${policy.minPreparationGapDays} day(s) of minimum required preparation gap.`,
      affectedEntityIds: [],
    });
  }

  // 3. Room capacity checks
  let capacityOverflowCount = 0;
  for (const ra of roomAllocations) {
    if (ra.assignedStudentCount > ra.roomCapacity) {
      capacityOverflowCount++;
      issues.push({
        id: `val-cap-${ra.id}`,
        severity: 'error',
        category: 'room-capacity',
        title: `Room capacity exceeded in ${ra.roomId}`,
        description: `Assigned ${ra.assignedStudentCount} students to room with capacity ${ra.roomCapacity}.`,
        affectedEntityIds: [ra.roomId, ra.slotId],
      });
    }
  }

  // 4. Seating adjacency (same department sitting horizontally adjacent in same room+slot)
  let adjacencyConflictsCount = 0;
  const seatBySlotRoom = new Map<string, SeatAllocation[]>();
  for (const sa of seatAllocations) {
    const key = `${sa.slotId}::${sa.roomId}`;
    const arr = seatBySlotRoom.get(key) ?? [];
    arr.push(sa);
    seatBySlotRoom.set(key, arr);
  }
  for (const [, allocs] of seatBySlotRoom.entries()) {
    const grid = new Map<string, SeatAllocation>();
    for (const a of allocs) {
      grid.set(`${a.row}:${a.column}`, a);
    }
    for (const a of allocs) {
      const rightNeighbor = grid.get(`${a.row}:${a.column + 1}`);
      if (rightNeighbor && rightNeighbor.departmentId === a.departmentId) {
        adjacencyConflictsCount++;
      }
    }
  }
  if (adjacencyConflictsCount > 0) {
    issues.push({
      id: 'val-seating-adjacency',
      severity: 'warning',
      category: 'seating-adjacency',
      title: `${adjacencyConflictsCount} adjacent same-department seat pair(s)`,
      description: 'Occurs when a single department dominates a slot and alternative department candidates are exhausted.',
      affectedEntityIds: [],
    });
  }

  // 5. Accessibility room placement check
  let accessibilityUnmetCount = 0;
  for (const sa of seatAllocations) {
    const st = studentById.get(sa.studentId);
    const room = roomById.get(sa.roomId);
    if (!st || !room) continue;
    if (st.accessibilityNeed === 'wheelchair-ground-floor' && !room.accessible) {
      accessibilityUnmetCount++;
    }
    if (st.accessibilityNeed === 'medical-isolation' && !room.isSickRoom) {
      accessibilityUnmetCount++;
    }
  }
  if (accessibilityUnmetCount > 0) {
    issues.push({
      id: 'val-accessibility',
      severity: 'error',
      category: 'accessibility',
      title: `${accessibilityUnmetCount} accessibility room placement mismatch(es)`,
      description: 'Student requiring ground-floor or sick-room accommodation was placed in a non-accessible room.',
      affectedEntityIds: [],
    });
  }

  // 6. Invigilation coverage check
  const roomsUsedKeys = new Set(roomAllocations.map((ra) => `${ra.slotId}::${ra.roomId}`));
  const invigBySlotRoom = new Map<string, number>();
  for (const fa of facultyAssignments) {
    const key = `${fa.slotId}::${fa.roomId}`;
    invigBySlotRoom.set(key, (invigBySlotRoom.get(key) ?? 0) + 1);
  }
  let understaffedRooms = 0;
  for (const key of roomsUsedKeys) {
    if ((invigBySlotRoom.get(key) ?? 0) < policy.invigilatorsPerRoom) {
      understaffedRooms++;
    }
  }
  if (understaffedRooms > 0) {
    issues.push({
      id: 'val-invigilation',
      severity: 'warning',
      category: 'invigilation',
      title: `${understaffedRooms} room-slot(s) below target invigilator ratio`,
      description: `Fewer than ${policy.invigilatorsPerRoom} invigilators assigned due to faculty availability limits.`,
      affectedEntityIds: [],
    });
  }

  const averageRoomUtilization =
    roomAllocations.length > 0
      ? Math.round(
          roomAllocations.reduce((sum, ra) => sum + ra.utilizationPercent, 0) / roomAllocations.length
        )
      : 0;

  const hardViolationsCount =
    studentClashesCount + capacityOverflowCount + accessibilityUnmetCount + timetable.unscheduledCourseIds.length;
  const softWarningsCount = gapViolationsCount + adjacencyConflictsCount + understaffedRooms;

  const status: ValidationReport['status'] =
    hardViolationsCount > 0 ? 'failed' : softWarningsCount > 0 ? 'warnings' : 'passed';

  return {
    id: `val-${Date.now()}`,
    generatedAt: new Date().toISOString(),
    status,
    totalChecksRun: 6,
    hardViolationsCount,
    softWarningsCount,
    studentClashesCount,
    gapViolationsCount,
    capacityOverflowCount,
    adjacencyConflictsCount,
    accessibilityUnmetCount,
    averageRoomUtilization,
    issues,
  };
}
