from ortools.sat.python import cp_model

from app.solvers.types import InfeasibilityFinding, SolverDataset


def solve_timetable(
    dataset: SolverDataset, *, seed: int
) -> tuple[dict[int, int] | None, str, list[InfeasibilityFinding]]:
    """Stage 2: Assign each active course to an exam slot using OR-Tools CP-SAT."""
    model = cp_model.CpModel()
    course_ids = sorted(dataset.courses.keys())
    slot_ids = sorted(dataset.slots.keys(), key=lambda sid: dataset.slots[sid].global_order)

    if not course_ids:
        return {}, "OPTIMAL", []

    x: dict[tuple[int, int], cp_model.IntVar] = {}
    for cid in course_ids:
        for sid in slot_ids:
            x[cid, sid] = model.NewBoolVar(f"x_{cid}_{sid}")
        model.AddExactlyOne(x[cid, sid] for sid in slot_ids)

        if cid in dataset.pinned_course_slots:
            pinned_sid = dataset.pinned_course_slots[cid]
            if pinned_sid in dataset.slots:
                model.Add(x[cid, pinned_sid] == 1)

    # Map each student -> list of courses
    student_courses: dict[int, list[int]] = {}
    for cid in course_ids:
        for st_id in dataset.registrations.get(cid, frozenset()):
            student_courses.setdefault(st_id, []).append(cid)

    # Hard: no student double-booked in the same slot; max exams per student per day
    days_to_slots: dict[int, list[int]] = {}
    for sid in slot_ids:
        days_to_slots.setdefault(dataset.slots[sid].exam_day_id, []).append(sid)

    max_per_day = dataset.policy.max_exams_per_student_per_day
    for _st_id, cids in student_courses.items():
        if len(cids) <= 1:
            continue
        for sid in slot_ids:
            model.Add(sum(x[cid, sid] for cid in cids) <= 1)
        for _day_id, day_sids in days_to_slots.items():
            model.Add(sum(x[cid, sid] for cid in cids for sid in day_sids) <= max_per_day)

    # Preparation gap constraints between pairs of courses sharing at least one student
    min_gap = dataset.policy.min_prep_gap_slots
    gap_penalties: list[cp_model.IntVar] = []
    if min_gap > 0:
        shared_pairs: set[tuple[int, int]] = set()
        for cids in student_courses.values():
            sorted_c = sorted(cids)
            for i in range(len(sorted_c)):
                for j in range(i + 1, len(sorted_c)):
                    shared_pairs.add((sorted_c[i], sorted_c[j]))

        slot_order = {sid: dataset.slots[sid].global_order for sid in slot_ids}
        for c1, c2 in sorted(shared_pairs):
            g1 = model.NewIntVar(0, len(slot_ids), f"g_{c1}")
            g2 = model.NewIntVar(0, len(slot_ids), f"g_{c2}")
            model.Add(g1 == sum(slot_order[sid] * x[c1, sid] for sid in slot_ids))
            model.Add(g2 == sum(slot_order[sid] * x[c2, sid] for sid in slot_ids))
            diff = model.NewIntVar(0, len(slot_ids), f"diff_{c1}_{c2}")
            model.AddAbsEquality(diff, g1 - g2)
            if dataset.policy.enforce_prep_gap_hard:
                model.Add(diff >= min_gap + 1)
            else:
                shortfall = model.NewIntVar(0, min_gap + 1, f"gap_pen_{c1}_{c2}")
                model.Add(shortfall >= (min_gap + 1) - diff)
                gap_penalties.append(shortfall)

    # Also ensure total regular students in each slot <= total regular room capacity
    reg_rooms = [r for r in dataset.rooms.values() if not r.is_sick_room]
    total_reg_cap = sum(r.regular_capacity for r in reg_rooms)
    course_reg_counts = {
        cid: sum(
            1
            for st_id in dataset.registrations.get(cid, frozenset())
            if not dataset.students[st_id].requires_sick_room
        )
        for cid in course_ids
    }
    for sid in slot_ids:
        model.Add(sum(course_reg_counts[cid] * x[cid, sid] for cid in course_ids) <= total_reg_cap)

    if gap_penalties:
        model.Minimize(sum(gap_penalties))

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
                    stage="TIMETABLE",
                    code="TIMETABLE_INFEASIBLE",
                    message=(
                        f"Timetable solver returned {status_name}. "
                        "Check student course conflicts, day limits, "
                        "or preparation gap constraints."
                    ),
                    details={"solver_status": status_name},
                )
            ],
        )

    assignments: dict[int, int] = {}
    for cid in course_ids:
        for sid in slot_ids:
            if solver.BooleanValue(x[cid, sid]):
                assignments[cid] = sid
                break
    return assignments, status_name, []
