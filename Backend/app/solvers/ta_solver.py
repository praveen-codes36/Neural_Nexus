import math

from ortools.sat.python import cp_model

from app.solvers.types import (
    InfeasibilityFinding,
    RoomAllocation,
    SolverDataset,
    TADuty,
)


def solve_ta_duties(
    dataset: SolverDataset,
    room_allocations: list[RoomAllocation],
    exam_assignments: dict[int, int],
    *,
    seed: int,
) -> tuple[list[TADuty] | None, str, list[InfeasibilityFinding]]:
    """Stage 6: Assign TAs respecting ratio, availability, simultaneous-exam & balance rules."""
    policy = dataset.policy
    ta_ids = sorted(dataset.tas.keys())

    # Count students per (slot_id, room_id)
    room_headcount: dict[tuple[int, int], int] = {}
    slot_rooms: dict[int, set[int]] = {}
    for ra in room_allocations:
        slot_rooms.setdefault(ra.exam_slot_id, set()).add(ra.room_id)
        room_headcount[(ra.exam_slot_id, ra.room_id)] = (
            room_headcount.get((ra.exam_slot_id, ra.room_id), 0) + ra.allocated_count
        )

    active_slots = sorted(slot_rooms.keys())
    if not active_slots:
        return [], "OPTIMAL", []

    # Map student_id -> slots in which they are taking an exam (simultaneous duty forbidden)
    student_exam_slots: dict[int, set[int]] = {}
    for cid, sid in exam_assignments.items():
        for st_id in dataset.registrations.get(cid, frozenset()):
            student_exam_slots.setdefault(st_id, set()).add(sid)

    model = cp_model.CpModel()
    assign: dict[tuple[int, int, int], cp_model.IntVar] = {}

    for tid in ta_ids:
        ta = dataset.tas[tid]
        own_exam_slots = student_exam_slots.get(ta.student_id, set()) if ta.student_id else set()
        for sid in active_slots:
            blocked = (sid in ta.unavailable_slot_ids) or (sid in own_exam_slots)
            slot_vars = []
            for rid in sorted(slot_rooms[sid]):
                v = model.NewBoolVar(f"ta_{tid}_{sid}_{rid}")
                assign[tid, sid, rid] = v
                slot_vars.append(v)
                if blocked:
                    model.Add(v == 0)
            model.Add(sum(slot_vars) <= 1)

    # Required TAs per room
    for sid in active_slots:
        for rid in sorted(slot_rooms[sid]):
            room = dataset.rooms[rid]
            if room.is_sick_room:
                req = policy.sick_room_ta_required
            else:
                cnt = room_headcount[(sid, rid)]
                ratio_req = math.ceil(cnt / policy.ta_students_per_ta)
                req = max(policy.ta_min_per_room, ratio_req)
            model.Add(sum(assign[tid, sid, rid] for tid in ta_ids) == req)

    # Max duties & workload balance tolerance
    duty_counts: list[cp_model.IntVar] = []
    max_possible = len(active_slots)
    for tid in ta_ids:
        ta = dataset.tas[tid]
        max_duties = (
            ta.max_duties_override if ta.max_duties_override is not None else policy.ta_max_duties
        )
        tot = model.NewIntVar(0, max_possible, f"ta_tot_{tid}")
        model.Add(
            tot
            == sum(
                assign[tid, sid, rid]
                for sid in active_slots
                for rid in sorted(slot_rooms[sid])
            )
        )
        model.Add(tot <= max_duties)
        duty_counts.append(tot)

    if duty_counts:
        max_d = model.NewIntVar(0, max_possible, "max_ta_d")
        min_d = model.NewIntVar(0, max_possible, "min_ta_d")
        model.AddMaxEquality(max_d, duty_counts)
        model.AddMinEquality(min_d, duty_counts)
        model.Add(max_d - min_d <= policy.ta_workload_balance_tolerance)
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
                    stage="TA_ALLOCATION",
                    code="TA_ALLOCATION_INFEASIBLE",
                    message=(
                        f"TA allocation failed ({status_name}). "
                        "Check TA ratio, availability, simultaneous exam conflicts, "
                        "or balance tolerance."
                    ),
                    details={"solver_status": status_name},
                )
            ],
        )

    duties: list[TADuty] = []
    for tid in ta_ids:
        for sid in active_slots:
            for rid in sorted(slot_rooms[sid]):
                if solver.BooleanValue(assign[tid, sid, rid]):
                    duties.append(TADuty(ta_id=tid, exam_slot_id=sid, room_id=rid))
                    break

    return duties, status_name, []
