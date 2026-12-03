from ortools.sat.python import cp_model

from app.solvers.types import (
    FacultyDuty,
    InfeasibilityFinding,
    RoomAllocation,
    SolverDataset,
)


def solve_faculty_duties(
    dataset: SolverDataset,
    room_allocations: list[RoomAllocation],
    *,
    seed: int,
) -> tuple[list[FacultyDuty] | None, str, list[InfeasibilityFinding]]:
    """Stage 5: Assign faculty invigilators and reserves respecting availability & quotas."""
    policy = dataset.policy
    faculty_ids = sorted(dataset.faculty.keys())

    # Active slots and used rooms per slot
    slot_rooms: dict[int, set[int]] = {}
    slot_room_courses: dict[tuple[int, int], set[int]] = {}
    for ra in room_allocations:
        slot_rooms.setdefault(ra.exam_slot_id, set()).add(ra.room_id)
        slot_room_courses.setdefault((ra.exam_slot_id, ra.room_id), set()).add(ra.course_id)

    active_slots = sorted(slot_rooms.keys())
    if not active_slots:
        return [], "OPTIMAL", []

    model = cp_model.CpModel()
    assign: dict[tuple[int, int, int], cp_model.IntVar] = {}
    reserve: dict[tuple[int, int], cp_model.IntVar] = {}

    for fid in faculty_ids:
        fac = dataset.faculty[fid]
        for sid in active_slots:
            is_unavail = sid in fac.unavailable_slot_ids
            r_var = model.NewBoolVar(f"res_{fid}_{sid}")
            reserve[fid, sid] = r_var
            if is_unavail:
                model.Add(r_var == 0)

            slot_vars = [r_var]
            for rid in sorted(slot_rooms[sid]):
                v = model.NewBoolVar(f"inv_{fid}_{sid}_{rid}")
                assign[fid, sid, rid] = v
                slot_vars.append(v)
                if is_unavail:
                    model.Add(v == 0)
                if policy.forbid_own_course_invigilation:
                    conflicts = dataset.faculty_course_conflicts.get(fid, frozenset())
                    if conflicts & slot_room_courses[sid, rid]:
                        model.Add(v == 0)

            model.Add(sum(slot_vars) <= 1)

    # Room coverage and reserve requirements per slot
    for sid in active_slots:
        model.Add(sum(reserve[fid, sid] for fid in faculty_ids) == policy.reserve_faculty_per_slot)
        for rid in sorted(slot_rooms[sid]):
            room = dataset.rooms[rid]
            req = policy.sick_room_faculty_required if room.is_sick_room else 1
            model.Add(sum(assign[fid, sid, rid] for fid in faculty_ids) == req)

    # Faculty min/max duty quotas and workload balancing
    duty_counts: list[cp_model.IntVar] = []
    max_possible = len(active_slots)
    for fid in faculty_ids:
        fac = dataset.faculty[fid]
        max_duties = (
            fac.max_duties_override
            if fac.max_duties_override is not None
            else policy.faculty_max_duties
        )
        total_f = model.NewIntVar(0, max_possible, f"f_tot_{fid}")
        model.Add(
            total_f
            == sum(reserve[fid, sid] for sid in active_slots)
            + sum(
                assign[fid, sid, rid] for sid in active_slots for rid in sorted(slot_rooms[sid])
            )
        )
        model.Add(total_f >= policy.faculty_min_duties)
        model.Add(total_f <= max_duties)
        duty_counts.append(total_f)

    if duty_counts:
        max_d = model.NewIntVar(0, max_possible, "max_f_d")
        min_d = model.NewIntVar(0, max_possible, "min_f_d")
        model.AddMaxEquality(max_d, duty_counts)
        model.AddMinEquality(min_d, duty_counts)
        model.Minimize(max_d - min_d)

    solver = cp_model.CpSolver()
    solver.parameters.random_seed = seed
    solver.parameters.num_search_workers = 1
    solver.parameters.max_time_in_seconds = policy.solver_time_limit_seconds

    status_code = solver.Solve(model)
    status_name = solver.StatusName(status_code)
    if status_code not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return (
            None,
            status_name,
            [
                InfeasibilityFinding(
                    stage="FACULTY_ALLOCATION",
                    code="FACULTY_ALLOCATION_INFEASIBLE",
                    message=(
                        f"Faculty allocation failed ({status_name}). "
                        "Check faculty availability, quotas, and reserve requirements."
                    ),
                    details={"solver_status": status_name},
                )
            ],
        )

    duties: list[FacultyDuty] = []
    for fid in faculty_ids:
        for sid in active_slots:
            if solver.BooleanValue(reserve[fid, sid]):
                duties.append(
                    FacultyDuty(faculty_id=fid, exam_slot_id=sid, room_id=None, is_reserve=True)
                )
                continue
            for rid in sorted(slot_rooms[sid]):
                if solver.BooleanValue(assign[fid, sid, rid]):
                    duties.append(
                        FacultyDuty(
                            faculty_id=fid, exam_slot_id=sid, room_id=rid, is_reserve=False
                        )
                    )
                    break

    return duties, status_name, []
