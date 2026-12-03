from ortools.sat.python import cp_model

from app.solvers.types import (
    InfeasibilityFinding,
    RoomAllocation,
    SeatPlacement,
    SolverDataset,
    StudentInput,
)


def _partition_course_students_to_rooms(
    dataset: SolverDataset,
    room_allocations: list[RoomAllocation],
) -> dict[tuple[int, int], list[tuple[StudentInput, int]]]:
    """Deterministically assign course students to their allocated rooms respecting PwD/sick."""
    # Group allocations by (slot_id, course_id)
    by_slot_course: dict[tuple[int, int], list[RoomAllocation]] = {}
    for ra in room_allocations:
        by_slot_course.setdefault((ra.exam_slot_id, ra.course_id), []).append(ra)

    room_students: dict[tuple[int, int], list[tuple[StudentInput, int]]] = {}
    policy = dataset.policy

    for (sid, cid), allocs in sorted(by_slot_course.items()):
        all_students = sorted(
            [dataset.students[st_id] for st_id in dataset.registrations.get(cid, frozenset())],
            key=lambda s: s.id,
        )
        sick_students = [s for s in all_students if s.requires_sick_room]
        gf_students = [
            s for s in all_students if not s.requires_sick_room and s.requires_ground_floor
        ]
        other_students = [
            s for s in all_students if not s.requires_sick_room and not s.requires_ground_floor
        ]

        remaining_slots = {ra.room_id: ra.allocated_count for ra in allocs}

        # 1. Sick-room students -> sick rooms
        for st in sick_students:
            placed = False
            for ra in sorted(allocs, key=lambda a: a.room_id):
                room = dataset.rooms[ra.room_id]
                if room.is_sick_room and remaining_slots[ra.room_id] > 0:
                    room_students.setdefault((sid, ra.room_id), []).append((st, cid))
                    remaining_slots[ra.room_id] -= 1
                    placed = True
                    break
            if not placed:
                raise ValueError(f"Could not place sick-room student {st.id} in slot {sid}")

        # 2. Ground-floor PwD students -> accessible ground-floor regular rooms
        for st in gf_students:
            placed = False
            for ra in sorted(allocs, key=lambda a: a.room_id):
                room = dataset.rooms[ra.room_id]
                if (
                    not room.is_sick_room
                    and room.is_accessible
                    and (not policy.pwd_require_ground_floor or room.is_ground_floor)
                    and remaining_slots[ra.room_id] > 0
                ):
                    room_students.setdefault((sid, ra.room_id), []).append((st, cid))
                    remaining_slots[ra.room_id] -= 1
                    placed = True
                    break
            if not placed:
                raise ValueError(f"Could not place PwD ground-floor student {st.id} in slot {sid}")

        # 3. Remaining regular students -> regular rooms
        for st in other_students:
            placed = False
            for ra in sorted(allocs, key=lambda a: a.room_id):
                room = dataset.rooms[ra.room_id]
                if not room.is_sick_room and remaining_slots[ra.room_id] > 0:
                    room_students.setdefault((sid, ra.room_id), []).append((st, cid))
                    remaining_slots[ra.room_id] -= 1
                    placed = True
                    break
            if not placed:
                raise ValueError(f"Could not place regular student {st.id} in slot {sid}")

    return room_students


def solve_seating(
    dataset: SolverDataset,
    room_allocations: list[RoomAllocation],
    *,
    seed: int,
) -> tuple[list[SeatPlacement] | None, str, list[InfeasibilityFinding]]:
    """Stage 4: Assign students to (row, col) seats enforcing 4-neighbor dept separation."""
    try:
        room_students = _partition_course_students_to_rooms(dataset, room_allocations)
    except ValueError as exc:
        return (
            None,
            "INFEASIBLE",
            [
                InfeasibilityFinding(
                    stage="SEATING",
                    code="SEATING_PARTITION_FAILED",
                    message=str(exc),
                )
            ],
        )

    placements: list[SeatPlacement] = []
    worst_status = "OPTIMAL"

    for (sid, rid), entries in sorted(room_students.items()):
        room = dataset.rooms[rid]
        all_cells = set(range(room.rows * room.cols))
        available_cells = (
            all_cells
            if room.usable_seat_coordinates is None
            else {row * room.cols + column for row, column in room.usable_seat_coordinates}
        )
        accessible_cells = (
            available_cells
            if room.accessible_seat_coordinates is None
            else {row * room.cols + column for row, column in room.accessible_seat_coordinates}
            & available_cells
        )
        if len(available_cells) < len(entries):
            return (
                None,
                "INFEASIBLE",
                [
                    InfeasibilityFinding(
                        stage="SEATING",
                        code="SEATING_LAYOUT_CAPACITY_INSUFFICIENT",
                        message=(
                            f"Room {room.code} does not have enough usable seats for its "
                            "allocated students."
                        ),
                        details={
                            "slot_id": sid,
                            "room_id": rid,
                            "assigned_students": len(entries),
                            "usable_seats": len(available_cells),
                        },
                    )
                ],
            )
        if room.is_sick_room:
            occupied_cells: set[int] = set()
            ordered_entries = sorted(entries, key=lambda entry: not entry[0].requires_ground_floor)
            for st, cid in ordered_entries:
                candidate_cells = (
                    accessible_cells
                    if st.requires_ground_floor and room.accessible_seat_coordinates is not None
                    else available_cells
                )
                cell = next(
                    (candidate for candidate in sorted(candidate_cells - occupied_cells)),
                    None,
                )
                if cell is None:
                    return (
                        None,
                        "INFEASIBLE",
                        [
                            InfeasibilityFinding(
                                stage="SEATING",
                                code="SEATING_ACCESSIBLE_SEAT_INFEASIBLE",
                                message=(
                                    f"Room {room.code} has no available accessible seat for "
                                    f"student {st.id}."
                                ),
                                details={"slot_id": sid, "room_id": rid},
                            )
                        ],
                    )
                occupied_cells.add(cell)
                placements.append(
                    SeatPlacement(
                        student_id=st.id,
                        course_id=cid,
                        department_id=st.department_id,
                        exam_slot_id=sid,
                        room_id=rid,
                        seat_row=cell // room.cols,
                        seat_col=cell % room.cols,
                        is_sick_room_seat=True,
                    )
                )
            continue

        model = cp_model.CpModel()
        n_students = len(entries)
        depts = sorted({st.department_id for st, _ in entries})
        student_cells: dict[int, set[int]] = {}
        for index, (student, _) in enumerate(entries):
            candidates = (
                accessible_cells
                if student.requires_ground_floor and room.accessible_seat_coordinates is not None
                else available_cells
            )
            if not candidates:
                return (
                    None,
                    "INFEASIBLE",
                    [
                        InfeasibilityFinding(
                            stage="SEATING",
                            code="SEATING_ACCESSIBLE_SEAT_INFEASIBLE",
                            message=(
                                f"Room {room.code} has no available accessible seat for "
                                f"student {student.id}."
                            ),
                            details={"slot_id": sid, "room_id": rid},
                        )
                    ],
                )
            student_cells[index] = set(candidates)

        # seat[i, cell] == 1 iff student i sits at cell
        seat: dict[tuple[int, int], cp_model.IntVar] = {}
        for i in range(n_students):
            for cell in student_cells[i]:
                seat[i, cell] = model.NewBoolVar(f"s_{i}_{cell}")
            model.AddExactlyOne(seat[i, cell] for cell in student_cells[i])

        for cell in available_cells:
            model.AddAtMostOne(seat[i, cell] for i in range(n_students) if cell in student_cells[i])

        # Department occupancy indicator per cell: occ[cell, dept]
        occ: dict[tuple[int, int], cp_model.IntVar] = {}
        for cell in all_cells:
            for d in depts:
                occ[cell, d] = model.NewBoolVar(f"o_{cell}_{d}")
                dept_student_indices = [
                    i
                    for i, (st, _) in enumerate(entries)
                    if st.department_id == d and cell in student_cells[i]
                ]
                model.Add(occ[cell, d] == sum(seat[i, cell] for i in dept_student_indices))

        # Horizontal & vertical 4-neighbor same-department exclusion
        for r in range(room.rows):
            for c in range(room.cols):
                cell = r * room.cols + c
                if c + 1 < room.cols:
                    right = r * room.cols + (c + 1)
                    for d in depts:
                        model.Add(occ[cell, d] + occ[right, d] <= 1)
                if r + 1 < room.rows:
                    down = (r + 1) * room.cols + c
                    for d in depts:
                        model.Add(occ[cell, d] + occ[down, d] <= 1)

        solver = cp_model.CpSolver()
        solver.parameters.random_seed = seed
        solver.parameters.num_search_workers = 1
        solver.parameters.max_time_in_seconds = dataset.policy.solver_time_limit_seconds

        status_code = solver.Solve(model)
        status_name = solver.StatusName(status_code)
        if status_code not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            return (
                None,
                status_name,
                [
                    InfeasibilityFinding(
                        stage="SEATING",
                        code="SEATING_ADJACENCY_INFEASIBLE",
                        message=(
                            f"Cannot seat {n_students} students in room {room.code} "
                            f"({room.rows}x{room.cols}) without same-department adjacency."
                        ),
                        details={"slot_id": sid, "room_id": rid, "solver_status": status_name},
                    )
                ],
            )
        if status_name == "FEASIBLE":
            worst_status = "FEASIBLE"

        for i, (st, cid) in enumerate(entries):
            for cell in student_cells[i]:
                if solver.BooleanValue(seat[i, cell]):
                    placements.append(
                        SeatPlacement(
                            student_id=st.id,
                            course_id=cid,
                            department_id=st.department_id,
                            exam_slot_id=sid,
                            room_id=rid,
                            seat_row=cell // room.cols,
                            seat_col=cell % room.cols,
                            is_sick_room_seat=False,
                        )
                    )
                    break

    return placements, worst_status, []
