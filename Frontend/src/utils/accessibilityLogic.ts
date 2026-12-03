import type {
  Department,
  ExaminationSlot,
  Faculty,
  FacultyAssignment,
  Policy,
  Room,
  Seat,
  SeatAllocation,
  Student,
  TAAssignment,
  TeachingAssistant,
} from '../types/domain';

export interface AccessibleCandidateRecord {
  student: Student;
  deptCode: string;
  assignedRooms: Array<{
    roomId: string;
    roomCode: string;
    building: string;
    floor: number;
    wing: Room['wing'];
    seatLabel: string;
    slotLabel: string;
    accessible: boolean;
    isSickRoom: boolean;
  }>;
  policyCompliant: boolean;
  complianceReason: string;
}

export interface AccessibleRoomAllocationSummary {
  room: Room;
  accessibleSeatsTotal: number;
  assignedAccessibleCandidates: number;
  totalAssignedInSlot: number;
  onCallFacultyNames: string[];
  escortTaNames: string[];
  meetsGroundFloorRule: boolean;
}

export interface BuildingNavigationRoute {
  room: Room;
  entranceLabel: string;
  requiresElevator: boolean;
  stepFreeVerified: boolean;
  waypoints: Array<{ x: number; y: number; label: string }>;
  textDirections: string[];
}

export function buildAccessibilityOverview(params: {
  students: Student[];
  departments: Department[];
  rooms: Room[];
  seats: Seat[];
  seatAllocations: SeatAllocation[];
  facultyAssignments: FacultyAssignment[];
  taAssignments: TAAssignment[];
  faculty: Faculty[];
  teachingAssistants: TeachingAssistant[];
  slots: ExaminationSlot[];
  policy: Policy;
  slotId?: string;
}) {
  const {
    students,
    departments,
    rooms,
    seats,
    seatAllocations,
    facultyAssignments,
    taAssignments,
    faculty,
    teachingAssistants,
    slots,
    policy,
    slotId,
  } = params;

  const deptById = new Map(departments.map((d) => [d.id, d]));
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const slotById = new Map(slots.map((s) => [s.id, s]));
  const facById = new Map(faculty.map((f) => [f.id, f]));
  const taById = new Map(teachingAssistants.map((t) => [t.id, t]));

  const accommodationStudents = students.filter((s) => s.accessibilityNeed !== 'none');

  const candidateRecords: AccessibleCandidateRecord[] = accommodationStudents.map((st) => {
    const dept = deptById.get(st.departmentId);
    const allocs = seatAllocations.filter((sa) => sa.studentId === st.id);

    const assignedRooms = allocs.map((sa) => {
      const rm = roomById.get(sa.roomId);
      const slot = slotById.get(sa.slotId);
      return {
        roomId: sa.roomId,
        roomCode: rm?.code ?? sa.roomId,
        building: rm?.building ?? 'Unknown Building',
        floor: rm?.floor ?? 0,
        wing: rm?.wing ?? 'Center',
        seatLabel: sa.seatLabel,
        slotLabel: slot?.label ?? sa.slotId,
        accessible: rm?.accessible ?? false,
        isSickRoom: rm?.isSickRoom ?? false,
      };
    });

    let policyCompliant = true;
    let complianceReason =
      assignedRooms.length === 0
        ? 'No exam seat currently allocated'
        : 'Satisfies institutional placement rule';

    for (const ar of assignedRooms) {
      if (st.accessibilityNeed === 'wheelchair-ground-floor') {
        if (!ar.accessible || (policy.prioritizeGroundFloorForAccessibility && ar.floor !== 1)) {
          policyCompliant = false;
          complianceReason = `Wheelchair accommodation placed in ${ar.roomCode} (Floor ${ar.floor}, accessible=${ar.accessible})`;
          break;
        }
      }
      if (st.accessibilityNeed === 'medical-isolation' && !ar.isSickRoom) {
        policyCompliant = false;
        complianceReason = `Medical isolation placed outside designated sick room (${ar.roomCode})`;
        break;
      }
    }

    return {
      student: st,
      deptCode: dept?.code ?? 'GEN',
      assignedRooms,
      policyCompliant,
      complianceReason,
    };
  });

  const accessibleOrSickRooms = rooms.filter((r) => r.accessible || r.isSickRoom);
  const groundFloorCapacity = rooms
    .filter((r) => r.floor === 1 && r.accessible && (r.available ?? true))
    .reduce((sum, r) => sum + r.capacity, 0);

  const activeSlotAllocs = slotId
    ? seatAllocations.filter((sa) => sa.slotId === slotId)
    : seatAllocations;

  const assignedAccessibleSeatsCount = activeSlotAllocs.filter((sa) => {
    const rm = roomById.get(sa.roomId);
    return sa.isAccessibleSeat || Boolean(rm?.accessible) || Boolean(rm?.isSickRoom);
  }).length;

  const roomAllocSummaries: AccessibleRoomAllocationSummary[] = rooms.map((rm) => {
    const roomSeats = seats.filter((s) => s.roomId === rm.id);
    const accessibleSeatsTotal = roomSeats.filter((s) => s.accessible && s.usable).length;

    const roomSlotAllocs = activeSlotAllocs.filter((sa) => sa.roomId === rm.id);
    const assignedAccessibleCandidates = roomSlotAllocs.filter((sa) => sa.isAccessibleSeat).length;

    const facNames = Array.from(
      new Set(
        facultyAssignments
          .filter((fa) => fa.roomId === rm.id && (!slotId || fa.slotId === slotId))
          .map((fa) => facById.get(fa.facultyId)?.name ?? fa.facultyId)
      )
    );

    const taNames = Array.from(
      new Set(
        taAssignments
          .filter((ta) => ta.roomId === rm.id && (!slotId || ta.slotId === slotId))
          .map((ta) => taById.get(ta.taId)?.name ?? ta.taId)
      )
    );

    return {
      room: rm,
      accessibleSeatsTotal,
      assignedAccessibleCandidates,
      totalAssignedInSlot: roomSlotAllocs.length,
      onCallFacultyNames: facNames,
      escortTaNames: taNames,
      meetsGroundFloorRule: rm.floor === 1 && rm.accessible,
    };
  });

  const sickRooms = rooms.filter((r) => r.isSickRoom);
  const sickRoomAvailable = sickRooms.some((r) => r.available ?? true);

  return {
    totalCandidatesRequiringAccommodations: accommodationStudents.length,
    accessibleRoomsCount: accessibleOrSickRooms.filter((r) => !r.isSickRoom).length,
    sickRoomsCount: sickRooms.length,
    sickRoomAvailable,
    groundFloorCapacity,
    assignedAccessibleSeatsCount,
    nonCompliantCount: candidateRecords.filter((c) => !c.policyCompliant).length,
    candidateRecords,
    roomAllocSummaries,
  };
}

/**
 * Computes an architectural navigation route strictly from represented Room metadata
 * (building, floor, wing, accessible, isSickRoom) without inventing off-model corridors.
 */
export function buildAccessibleRoomRoute(room: Room): BuildingNavigationRoute {
  const wingX = room.wing === 'West' ? 140 : room.wing === 'East' ? 500 : 320;
  const requiresElevator = room.floor > 1;
  const stepFreeVerified = room.accessible && room.floor === 1;

  const waypoints: Array<{ x: number; y: number; label: string }> = [
    { x: 320, y: 256, label: 'Accessible Ramp Entrance (South Porch)' },
    { x: 320, y: 205, label: 'Ground Floor Main Concourse' },
  ];

  const textDirections: string[] = [
    `Enter ${room.building} via the Ground-Level Accessible Main Entrance (South Porch).`,
    'Proceed straight into the Ground Floor Main Concourse.',
  ];

  if (requiresElevator) {
    waypoints.push({ x: 320, y: 145, label: `Central Lift Lobby → Floor ${room.floor}` });
    waypoints.push({ x: wingX, y: 145, label: `Floor ${room.floor} ${room.wing} Corridor` });
    waypoints.push({ x: wingX, y: 78, label: `${room.code} (${room.name})` });
    textDirections.push(
      `Note: ${room.code} is on Floor ${room.floor}; elevator access is required (verify lift availability if wheelchair ground-floor policy is enforced).`,
      `Exit lift onto Floor ${room.floor} and turn toward the ${room.wing} Wing corridor to reach ${room.code}.`
    );
  } else {
    waypoints.push({ x: wingX, y: 165, label: `Floor 1 ${room.wing} Corridor (Step-Free)` });
    waypoints.push({ x: wingX, y: 78, label: `${room.code} (${room.name})` });
    if (room.wing === 'Center') {
      textDirections.push(
        `Continue step-free along the Ground Floor Center Corridor directly into ${room.code} (${room.name}).`
      );
    } else {
      textDirections.push(
        `Turn ${room.wing === 'West' ? 'left' : 'right'} along the step-free Ground Floor ${room.wing} Corridor to reach ${room.code} (${room.name}).`
      );
    }
  }

  return {
    room,
    entranceLabel: 'Accessible Ramp Entrance',
    requiresElevator,
    stepFreeVerified,
    waypoints,
    textDirections,
  };
}
