import type {
  Course,
  Department,
  Policy,
  Room,
  RoomAllocation,
  Seat,
  SeatAllocation,
  Student,
} from '../types/domain';

export interface RoomOverviewSummary {
  room: Room;
  totalCapacity: number;
  usableSeatsCount: number;
  allocatedStudents: number;
  availableSeats: number;
  utilizationPercent: number;
  assignedCourseCodes: string[];
}

export interface AdjacencyPairViolation {
  id: string;
  direction: 'horizontal' | 'vertical';
  seatALabel: string;
  seatBLabel: string;
  seatARow: number;
  seatACol: number;
  seatBRow: number;
  seatBCol: number;
  departmentId: string;
  departmentCode: string;
  departmentName: string;
}

export interface RoomAdjacencyAudit {
  horizontalViolations: AdjacencyPairViolation[];
  verticalViolations: AdjacencyPairViolation[];
  allInvalidPairs: AdjacencyPairViolation[];
  totalOccupied: number;
  departmentCounts: Array<{
    departmentId: string;
    deptCode: string;
    deptName: string;
    count: number;
  }>;
  policyRequiresSeparation: boolean;
  validationStatus: 'valid' | 'violations-detected' | 'policy-not-enforced' | 'empty';
}

export interface SlotAllocationSummary {
  totalStudentsSeated: number;
  totalRoomsUsed: number;
  occupiedSeats: number;
  remainingSeatsInUsedRooms: number;
  remainingSeatsCampusWide: number;
  accessibilitySeatsAssigned: number;
  sickRoomSeatsAssigned: number;
  departmentDistribution: Array<{
    departmentId: string;
    deptCode: string;
    deptName: string;
    count: number;
  }>;
}

export function buildRoomOverviewSummaries(params: {
  rooms: Room[];
  seats: Seat[];
  seatAllocations: SeatAllocation[];
  roomAllocations: RoomAllocation[];
  slotId: string;
  courses: Course[];
}): RoomOverviewSummary[] {
  const { rooms, seats, seatAllocations, roomAllocations, slotId, courses } = params;
  const courseById = new Map(courses.map((c) => [c.id, c]));

  return rooms.map((room) => {
    const roomSeats = seats.filter((s) => s.roomId === room.id);
    const usableSeatsCount =
      roomSeats.length > 0
        ? roomSeats.filter((s) => s.usable).length
        : room.capacity;
    const slotSeatAllocs = seatAllocations.filter(
      (sa) => sa.slotId === slotId && sa.roomId === room.id
    );
    const ra = roomAllocations.find(
      (r) => r.slotId === slotId && r.roomId === room.id
    );

    const allocatedStudents =
      slotSeatAllocs.length > 0
        ? slotSeatAllocs.length
        : ra?.assignedStudentCount ?? 0;

    const totalCapacity = Math.max(room.capacity, usableSeatsCount);
    const availableSeats = Math.max(0, totalCapacity - allocatedStudents);
    const utilizationPercent =
      totalCapacity > 0 ? Math.round((allocatedStudents / totalCapacity) * 100) : 0;

    const courseIdSet = new Set<string>(ra?.courseIds ?? []);
    for (const sa of slotSeatAllocs) {
      courseIdSet.add(sa.courseId);
    }
    const assignedCourseCodes = Array.from(courseIdSet)
      .map((cid) => courseById.get(cid)?.code ?? cid)
      .sort();

    return {
      room,
      totalCapacity,
      usableSeatsCount,
      allocatedStudents,
      availableSeats,
      utilizationPercent,
      assignedCourseCodes,
    };
  });
}

export function evaluateRoomAdjacency(params: {
  room: Room | undefined;
  seats: Seat[];
  allocations: SeatAllocation[];
  departments: Department[];
  policy: Policy;
}): RoomAdjacencyAudit {
  const { room, allocations, departments, policy } = params;
  const deptById = new Map(departments.map((d) => [d.id, d]));

  const policyRequiresSeparation =
    policy.enforceDepartmentInterleaving || policy.mandatoryRules.enforceStrictSeatAdjacency;

  if (!room || allocations.length === 0) {
    return {
      horizontalViolations: [],
      verticalViolations: [],
      allInvalidPairs: [],
      totalOccupied: 0,
      departmentCounts: [],
      policyRequiresSeparation,
      validationStatus: 'empty',
    };
  }

  const grid = new Map<string, SeatAllocation>();
  const deptCountMap = new Map<string, number>();

  for (const sa of allocations) {
    grid.set(`${sa.row}:${sa.column}`, sa);
    deptCountMap.set(sa.departmentId, (deptCountMap.get(sa.departmentId) ?? 0) + 1);
  }

  const horizontalViolations: AdjacencyPairViolation[] = [];
  const verticalViolations: AdjacencyPairViolation[] = [];

  for (const sa of allocations) {
    const dept = deptById.get(sa.departmentId);
    const deptCode = dept?.code ?? sa.departmentId;
    const deptName = dept?.name ?? sa.departmentId;

    const right = grid.get(`${sa.row}:${sa.column + 1}`);
    if (right && right.departmentId === sa.departmentId) {
      horizontalViolations.push({
        id: `adj-h-${sa.seatLabel}-${right.seatLabel}`,
        direction: 'horizontal',
        seatALabel: sa.seatLabel,
        seatBLabel: right.seatLabel,
        seatARow: sa.row,
        seatACol: sa.column,
        seatBRow: right.row,
        seatBCol: right.column,
        departmentId: sa.departmentId,
        departmentCode: deptCode,
        departmentName: deptName,
      });
    }

    const down = grid.get(`${sa.row + 1}:${sa.column}`);
    if (down && down.departmentId === sa.departmentId) {
      verticalViolations.push({
        id: `adj-v-${sa.seatLabel}-${down.seatLabel}`,
        direction: 'vertical',
        seatALabel: sa.seatLabel,
        seatBLabel: down.seatLabel,
        seatARow: sa.row,
        seatACol: sa.column,
        seatBRow: down.row,
        seatBCol: down.column,
        departmentId: sa.departmentId,
        departmentCode: deptCode,
        departmentName: deptName,
      });
    }
  }

  const allInvalidPairs = [...horizontalViolations, ...verticalViolations];
  const departmentCounts = Array.from(deptCountMap.entries())
    .map(([departmentId, count]) => {
      const dept = deptById.get(departmentId);
      return {
        departmentId,
        deptCode: dept?.code ?? departmentId,
        deptName: dept?.name ?? departmentId,
        count,
      };
    })
    .sort((a, b) => b.count - a.count);

  const validationStatus: RoomAdjacencyAudit['validationStatus'] = !policyRequiresSeparation
    ? 'policy-not-enforced'
    : allInvalidPairs.length > 0
    ? 'violations-detected'
    : 'valid';

  return {
    horizontalViolations,
    verticalViolations,
    allInvalidPairs,
    totalOccupied: allocations.length,
    departmentCounts,
    policyRequiresSeparation,
    validationStatus,
  };
}

export function buildSlotAllocationSummary(params: {
  rooms: Room[];
  seatAllocations: SeatAllocation[];
  students: Student[];
  departments: Department[];
  slotId: string;
}): SlotAllocationSummary {
  const { rooms, seatAllocations, students, departments, slotId } = params;
  const deptById = new Map(departments.map((d) => [d.id, d]));
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const studentById = new Map(students.map((s) => [s.id, s]));

  const slotAllocs = seatAllocations.filter((sa) => sa.slotId === slotId);
  const usedRoomIds = new Set(slotAllocs.map((sa) => sa.roomId));

  let remainingSeatsInUsedRooms = 0;
  for (const rId of usedRoomIds) {
    const rm = roomById.get(rId);
    if (!rm) continue;
    const countInRoom = slotAllocs.filter((sa) => sa.roomId === rId).length;
    remainingSeatsInUsedRooms += Math.max(0, rm.capacity - countInRoom);
  }

  const totalCampusCap = rooms
    .filter((r) => r.available ?? true)
    .reduce((sum, r) => sum + r.capacity, 0);

  let accessibilitySeatsAssigned = 0;
  let sickRoomSeatsAssigned = 0;
  const deptMap = new Map<string, number>();

  for (const sa of slotAllocs) {
    const rm = roomById.get(sa.roomId);
    const st = studentById.get(sa.studentId);
    if (sa.isAccessibleSeat || (st && st.accessibilityNeed !== 'none')) {
      accessibilitySeatsAssigned++;
    }
    if (rm?.isSickRoom) {
      sickRoomSeatsAssigned++;
    }
    deptMap.set(sa.departmentId, (deptMap.get(sa.departmentId) ?? 0) + 1);
  }

  const departmentDistribution = Array.from(deptMap.entries())
    .map(([departmentId, count]) => {
      const dept = deptById.get(departmentId);
      return {
        departmentId,
        deptCode: dept?.code ?? departmentId,
        deptName: dept?.name ?? departmentId,
        count,
      };
    })
    .sort((a, b) => b.count - a.count);

  return {
    totalStudentsSeated: slotAllocs.length,
    totalRoomsUsed: usedRoomIds.size,
    occupiedSeats: slotAllocs.length,
    remainingSeatsInUsedRooms,
    remainingSeatsCampusWide: Math.max(0, totalCampusCap - slotAllocs.length),
    accessibilitySeatsAssigned,
    sickRoomSeatsAssigned,
    departmentDistribution,
  };
}
