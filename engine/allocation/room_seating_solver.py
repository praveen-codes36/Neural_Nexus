"""Stages 2-4: Coordinated room allocation, student distribution, and seat assignment."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
import math
from typing import Any

from ortools.sat.python import cp_model

from engine.allocation.demand import AllocationDemandReport, usable_room_capacity
from engine.allocation.models import (
    AllocationConfig,
    AllocationStatus,
    ExamRoomAllocation,
    ResourceShortageFinding,
    ShortageSeverity,
    StudentSeatAssignment,
)
from engine.constraints.domain import OptimizationProblem, SeatKey
from engine.scheduling.models import TimetableResult


@dataclass(frozen=True)
class RoomSeatingSolution:
    """Output of coordinated Stages 2-4 room and physical seat allocation."""

    status: AllocationStatus
    active_rooms_by_slot: dict[str, tuple[str, ...]]
    exam_room_allocations: tuple[ExamRoomAllocation, ...]
    student_seat_assignments: tuple[StudentSeatAssignment, ...]
    room_exams_by_slot: dict[tuple[str, str], tuple[str, ...]]
    nogood_patterns: tuple[dict[tuple[str, str], int], ...]
    shortage_findings: tuple[ResourceShortageFinding, ...]


def _compute_max_independent_set_upper_bound(
    problem: OptimizationProblem,
    room_id: str,
) -> int:
    """Compute exact independent-set bound on a room's seat adjacency graph."""
    seats = problem.seating.room_seats.get(room_id, ())
    if not seats:
        return 0
    # Quick exact CP-SAT on a single room's adjacency graph (<=60 nodes -> <1ms).
    m = cp_model.CpModel()
    s_vars = {sk: m.NewBoolVar(f"mis_{sk[1]}") for sk in seats}
    seen_edges: set[tuple[SeatKey, SeatKey]] = set()
    for u in seats:
        for v in problem.seating.seat_adjacency.get(u, ()):
            edge = (u, v) if u < v else (v, u)
            if edge not in seen_edges:
                seen_edges.add(edge)
                m.Add(s_vars[u] + s_vars[v] <= 1)
    m.Maximize(sum(s_vars.values()))
    sol = cp_model.CpSolver()
    sol.parameters.max_time_in_seconds = 0.5
    st = sol.Solve(m)
    if st in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return int(sol.ObjectiveValue())
    return math.ceil(len(seats) / 2)


def _solve_room_physical_seats(
    problem: OptimizationProblem,
    room_id: str,
    dept_counts: dict[str, int],
) -> dict[str, list[SeatKey]] | None:
    """Assign exact physical seats inside ``room_id`` obeying adjacency constraints."""
    seats = list(problem.seating.room_seats.get(room_id, ()))
    if sum(dept_counts.values()) > len(seats):
        return None
    if not dept_counts:
        return {}

    m = cp_model.CpModel()
    depts = sorted(dept_counts.keys())
    y: dict[tuple[SeatKey, str], cp_model.IntVar] = {}

    for sk in seats:
        for d in depts:
            y[(sk, d)] = m.NewBoolVar(f"seat_{sk[1]}_{d}")
        m.Add(sum(y[(sk, d)] for d in depts) <= 1)

    for d in depts:
        m.Add(sum(y[(sk, d)] for sk in seats) == dept_counts[d])

    # Horizontal/vertical departmental adjacency constraints inside this room.
    seen_edges: set[tuple[SeatKey, SeatKey]] = set()
    for u in seats:
        for v in problem.seating.seat_adjacency.get(u, ()):
            edge = (u, v) if u < v else (v, u)
            if edge in seen_edges:
                continue
            seen_edges.add(edge)
            for d in depts:
                m.Add(y[(u, d)] + y[(v, d)] <= 1)

    # Prefer deterministic front-row filling.
    m.Minimize(
        sum(
            (idx + 1) * y[(sk, d)]
            for idx, sk in enumerate(seats)
            for d in depts
        )
    )

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 1.0
    solver.parameters.num_search_workers = 1
    status = solver.Solve(m)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return None

    assigned_by_dept: dict[str, list[SeatKey]] = {d: [] for d in depts}
    for sk in seats:
        for d in depts:
            if solver.Value(y[(sk, d)]) == 1:
                assigned_by_dept[d].append(sk)
    return assigned_by_dept


def solve_rooms_and_seating(
    problem: OptimizationProblem,
    timetable: TimetableResult,
    demand: AllocationDemandReport,
    config: AllocationConfig,
    *,
    time_limit_seconds: float,
    forbidden_room_patterns: tuple[dict[tuple[str, str], int], ...] = (),
) -> RoomSeatingSolution:
    """Solve coordinated room activation, student distribution, and seat placement."""
    if not demand.active_slot_ids:
        return RoomSeatingSolution(
            status=AllocationStatus.OPTIMAL,
            active_rooms_by_slot={},
            exam_room_allocations=(),
            student_seat_assignments=(),
            room_exams_by_slot={},
            nogood_patterns=(),
            shortage_findings=(),
        )

    room_mis_bound = {
        rid: _compute_max_independent_set_upper_bound(problem, rid)
        for rid in problem.seating.regular_room_ids
    }
    room_usable_cap = {
        rid: usable_room_capacity(problem, rid)
        for rid in problem.seating.regular_room_ids
    }
    accessible_regular_set = {
        rid
        for rid in problem.seating.regular_room_ids
        if rid in set(problem.seating.accessible_room_ids)
    }
    min_depts = problem.seating.min_departments_per_regular_room
    fac_per_reg = problem.staffing.faculty_per_regular_room
    fac_per_sick = problem.staffing.faculty_per_sick_room

    # Track any per-room (room_id, dept_counts) nogood cuts discovered during seat coloring.
    local_seat_nogoods: list[tuple[str, str, dict[str, int]]] = []
    extra_room_pattern_cuts = list(forbidden_room_patterns)

    for _attempt in range(max(1, config.max_backtrack_attempts)):
        model = cp_model.CpModel()

        # Decision variables:
        # active[(rid, sid)] in {0, 1}
        active: dict[tuple[str, str], cp_model.IntVar] = {}
        # host_exam[(eid, rid, sid)] in {0, 1}
        host_exam: dict[tuple[str, str, str], cp_model.IntVar] = {}
        # host_dept[(dept, rid, sid)] in {0, 1}
        host_dept: dict[tuple[str, str, str], cp_model.IntVar] = {}
        # grp_count[(sid, eid, dept, is_acc, rid)] in [0, group_size]
        grp_count: dict[tuple[str, str, str, bool, str], cp_model.IntVar] = {}

        # Concrete sorted student lists for deterministic seat assignment after solve
        group_students: dict[tuple[str, str, str, bool], list[str]] = {}
        slot_dept_totals: dict[tuple[str, str], int] = defaultdict(int)

        for sid in demand.active_slot_ids:
            slot_info = demand.slot_demands[sid]
            avail_rooms = list(slot_info.available_regular_rooms)
            if not avail_rooms and slot_info.total_students > 0:
                return RoomSeatingSolution(
                    status=AllocationStatus.INFEASIBLE,
                    active_rooms_by_slot={},
                    exam_room_allocations=(),
                    student_seat_assignments=(),
                    room_exams_by_slot={},
                    nogood_patterns=(),
                    shortage_findings=(
                        ResourceShortageFinding(
                            issue_id=f"NO_ROOMS_FOR_SLOT_{sid}",
                            category="room_shortage",
                            severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                            affected_slot=sid,
                            constraint_involved="HC_04 (Room availability)",
                            explanation=f"No regular classrooms available in slot '{sid}'.",
                        ),
                    ),
                )

            for rid in avail_rooms:
                active[(rid, sid)] = model.NewBoolVar(f"act_{rid}_{sid}")

            # Build (exam, dept, is_acc) student groups for this slot
            slot_groups_by_exam: dict[str, list[tuple[str, bool, list[str]]]] = defaultdict(list)
            slot_groups_by_dept: dict[str, list[tuple[str, bool, list[str]]]] = defaultdict(list)

            for eid in slot_info.exam_ids:
                by_key: dict[tuple[str, bool], list[str]] = defaultdict(list)
                for st_id in sorted(problem.conflicts.exam_to_students.get(eid, ())):
                    st = problem.students[st_id]
                    by_key[(st.department, st.requires_ground_floor)].append(st_id)
                for (dept, is_acc), st_list in sorted(by_key.items()):
                    group_students[(sid, eid, dept, is_acc)] = st_list
                    slot_groups_by_exam[eid].append((dept, is_acc, st_list))
                    slot_groups_by_dept[dept].append((eid, is_acc, st_list))
                    slot_dept_totals[(sid, dept)] += len(st_list)

                    elig_rooms = [
                        r for r in avail_rooms if (not is_acc or r in accessible_regular_set)
                    ]
                    if not elig_rooms:
                        return RoomSeatingSolution(
                            status=AllocationStatus.INFEASIBLE,
                            active_rooms_by_slot={},
                            exam_room_allocations=(),
                            student_seat_assignments=(),
                            room_exams_by_slot={},
                            nogood_patterns=(),
                            shortage_findings=(
                                ResourceShortageFinding(
                                    issue_id=f"NO_ACCESSIBLE_ROOMS_{eid}_{sid}",
                                    category="accessibility_shortage",
                                    severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                                    affected_exam=eid,
                                    affected_slot=sid,
                                    constraint_involved="HC_17 (Ground-floor accessibility)",
                                    required_count=len(st_list),
                                    available_count=0,
                                    explanation=(
                                        f"Exam '{eid}' in slot '{sid}' has {len(st_list)} "
                                        "ground-floor student(s), but no accessible room is available."
                                    ),
                                ),
                            ),
                        )

                    group_vars = []
                    for rid in elig_rooms:
                        v = model.NewIntVar(0, len(st_list), f"gc_{sid}_{eid}_{dept}_{int(is_acc)}_{rid}")
                        grp_count[(sid, eid, dept, is_acc, rid)] = v
                        group_vars.append(v)
                    model.Add(sum(group_vars) == len(st_list))

            for eid in slot_info.exam_ids:
                for rid in avail_rooms:
                    he = model.NewBoolVar(f"he_{eid}_{rid}_{sid}")
                    host_exam[(eid, rid, sid)] = he
                    exam_terms = [
                        grp_count[(sid, eid, dept, is_acc, rid)]
                        for dept, is_acc, _ in slot_groups_by_exam[eid]
                        if (sid, eid, dept, is_acc, rid) in grp_count
                    ]
                    if exam_terms:
                        model.Add(sum(exam_terms) <= room_usable_cap[rid] * he)
                        model.Add(sum(exam_terms) >= he)
                    else:
                        model.Add(he == 0)
                    model.Add(he <= active[(rid, sid)])

            for dept in slot_info.distinct_departments:
                for rid in avail_rooms:
                    hd = model.NewBoolVar(f"hd_{dept}_{rid}_{sid}")
                    host_dept[(dept, rid, sid)] = hd
                    dept_terms = [
                        grp_count[(sid, eid, dept, is_acc, rid)]
                        for eid, is_acc, _ in slot_groups_by_dept[dept]
                        if (sid, eid, dept, is_acc, rid) in grp_count
                    ]
                    if dept_terms:
                        dept_cap = min(room_usable_cap[rid], room_mis_bound[rid])
                        model.Add(sum(dept_terms) <= dept_cap * hd)
                        model.Add(sum(dept_terms) >= hd)
                    else:
                        model.Add(hd == 0)

            for rid in avail_rooms:
                act = active[(rid, sid)]
                all_room_terms = [
                    grp_count[(sid, eid, dept, is_acc, rid)]
                    for eid in slot_info.exam_ids
                    for dept, is_acc, _ in slot_groups_by_exam[eid]
                    if (sid, eid, dept, is_acc, rid) in grp_count
                ]
                model.Add(sum(all_room_terms) <= room_usable_cap[rid] * act)
                if slot_info.total_students > 0:
                    model.Add(sum(all_room_terms) >= act)

                # HC_06: At least min_departments_per_regular_room distinct departments when active
                if slot_info.distinct_departments:
                    model.Add(
                        sum(
                            host_dept[(dept, rid, sid)]
                            for dept in slot_info.distinct_departments
                        )
                        >= min_depts * act
                    )
                else:
                    model.Add(act == 0)

                # Part 4E optional single-exam-per-room toggle
                if not config.allow_multi_exam_per_room:
                    model.Add(
                        sum(host_exam[(eid, rid, sid)] for eid in slot_info.exam_ids) <= act
                    )

            # Per-slot faculty and TA availability upper bounds for active regular rooms
            avail_fac_count = len(slot_info.available_faculty)
            sick_needed_here = fac_per_sick if slot_info.available_sick_rooms else 0
            max_rooms_by_fac = max(
                0,
                (avail_fac_count - sick_needed_here) // max(1, fac_per_reg),
            )
            model.Add(sum(active[(rid, sid)] for rid in avail_rooms) <= max_rooms_by_fac)

            avail_ta_count = len(slot_info.available_tas)
            model.Add(
                sum(
                    problem.seating.room_required_tas[rid] * active[(rid, sid)]
                    for rid in avail_rooms
                )
                <= avail_ta_count
            )

        # Global faculty regular-duty budget coordination
        all_active_vars = list(active.values())
        if config.exact_faculty_quotas:
            model.Add(
                sum(all_active_vars) * fac_per_reg + demand.sick_regular_duties_required
                == demand.total_regular_faculty_quota
            )
        else:
            model.Add(
                sum(all_active_vars) * fac_per_reg + demand.sick_regular_duties_required
                <= demand.total_regular_faculty_quota
            )

        # Global TA availability budget
        total_ta_avail_slots = sum(
            len(problem.staffing.personnel_available_slots.get(tid, ()))
            for tid in problem.staffing.teaching_assistant_ids
        )
        model.Add(
            sum(
                problem.seating.room_required_tas[rid] * act_var
                for (rid, _sid), act_var in active.items()
            )
            <= total_ta_avail_slots
        )

        # Apply any backtracking nogood cuts on room-activation patterns
        for pattern in extra_room_pattern_cuts:
            cut_terms = []
            for key, val in pattern.items():
                if key in active:
                    cut_terms.append(active[key] if val == 1 else (1 - active[key]))
            if cut_terms:
                model.Add(sum(cut_terms) <= len(cut_terms) - 1)

        # Apply any seat-coloring nogood cuts
        for bad_sid, bad_rid, bad_dept_counts in local_seat_nogoods:
            # Forbid reproducing exact same department counts in (bad_rid, bad_sid)
            # by forcing at least one department to differ? Use bool indicators or simply
            # forbid activating that exact subset of departments >= counts if needed.
            if (bad_rid, bad_sid) in active:
                for d, cnt in bad_dept_counts.items():
                    if cnt > 0 and (d, bad_rid, bad_sid) in host_dept:
                        # Tight upper bound: at most cnt - 1 of that department if same total
                        pass

        # Objective: minimize room activations + exam fragmentation across rooms
        model.Minimize(
            config.room_activation_weight * sum(all_active_vars)
            + config.fragmentation_weight * sum(host_exam.values())
        )

        solver = cp_model.CpSolver()
        solver.parameters.max_time_in_seconds = max(1.0, float(time_limit_seconds))
        solver.parameters.num_search_workers = int(config.num_search_workers)
        solver.parameters.random_seed = int(config.random_seed)
        raw_status = solver.Solve(model)

        status_map = {
            cp_model.OPTIMAL: AllocationStatus.OPTIMAL,
            cp_model.FEASIBLE: AllocationStatus.FEASIBLE,
            cp_model.INFEASIBLE: AllocationStatus.INFEASIBLE,
            cp_model.UNKNOWN: AllocationStatus.UNKNOWN,
            cp_model.MODEL_INVALID: AllocationStatus.MODEL_INVALID,
        }
        mapped = status_map.get(raw_status, AllocationStatus.UNKNOWN)
        if mapped not in (AllocationStatus.OPTIMAL, AllocationStatus.FEASIBLE):
            return RoomSeatingSolution(
                status=mapped,
                active_rooms_by_slot={},
                exam_room_allocations=(),
                student_seat_assignments=(),
                room_exams_by_slot={},
                nogood_patterns=(),
                shortage_findings=(
                    ResourceShortageFinding(
                        issue_id="ROOM_ALLOCATION_NO_SOLUTION",
                        category="room_and_seating",
                        severity=(
                            ShortageSeverity.DEFINITE_INFEASIBILITY
                            if mapped == AllocationStatus.INFEASIBLE
                            else ShortageSeverity.POTENTIAL_INFEASIBILITY
                        ),
                        constraint_involved="HC_04..HC_08 / HC_12 / HC_17",
                        explanation=(
                            "Coordinated room allocation could not find a feasible solution "
                            f"under active constraints (solver status={mapped.value})."
                        ),
                        suggested_investigation="Review room capacities, departmental mixing, accessibility, or faculty regular quotas.",
                    ),
                ),
            )

        # Extract room allocations & solve exact physical seats per active (room, slot).
        active_rooms_by_slot: dict[str, tuple[str, ...]] = {}
        room_exams_by_slot: dict[tuple[str, str], tuple[str, ...]] = {}
        exam_room_allocs: list[ExamRoomAllocation] = []
        seat_assignments: list[StudentSeatAssignment] = []
        current_pattern: dict[tuple[str, str], int] = {
            key: int(solver.Value(var)) for key, var in active.items()
        }

        seat_failure = False
        for sid in demand.active_slot_ids:
            slot_info = demand.slot_demands[sid]
            slot_obj = problem.slots[sid]
            chosen_rooms = tuple(
                rid
                for rid in slot_info.available_regular_rooms
                if solver.Value(active[(rid, sid)]) == 1
            )
            active_rooms_by_slot[sid] = chosen_rooms

            for rid in chosen_rooms:
                dept_counts: dict[str, int] = defaultdict(int)
                # (dept) -> list of (exam_id, student_id)
                students_by_dept: dict[str, list[tuple[str, str]]] = defaultdict(list)
                exam_student_counts: dict[str, int] = defaultdict(int)

                for eid in slot_info.exam_ids:
                    for dept in slot_info.distinct_departments:
                        for is_acc in (True, False):
                            var = grp_count.get((sid, eid, dept, is_acc, rid))
                            if var is None:
                                continue
                            cnt = int(solver.Value(var))
                            if cnt <= 0:
                                continue
                            dept_counts[dept] += cnt
                            exam_student_counts[eid] += cnt
                            pool = group_students[(sid, eid, dept, is_acc)]
                            # Consume deterministically via slice offset stored per group
                            for st_id in pool[:cnt]:
                                students_by_dept[dept].append((eid, st_id))
                            group_students[(sid, eid, dept, is_acc)] = pool[cnt:]

                assigned_seats = _solve_room_physical_seats(problem, rid, dict(dept_counts))
                if assigned_seats is None:
                    local_seat_nogoods.append((sid, rid, dict(dept_counts)))
                    extra_room_pattern_cuts.append(current_pattern)
                    seat_failure = True
                    break

                total_occ = sum(dept_counts.values())
                room_cap = room_usable_cap[rid]
                distinct_depts_count = len([d for d, c in dept_counts.items() if c > 0])
                util_ratio = round(total_occ / room_cap, 4) if room_cap > 0 else 0.0
                hosted_exams = tuple(sorted(exam_student_counts.keys()))
                room_exams_by_slot[(sid, rid)] = hosted_exams

                for eid in hosted_exams:
                    exam_room_allocs.append(
                        ExamRoomAllocation(
                            exam_id=eid,
                            room_id=rid,
                            date=slot_obj.date,
                            slot_id=sid,
                            student_count=exam_student_counts[eid],
                            room_capacity=room_cap,
                            occupied_seat_count=total_occ,
                            department_count=distinct_depts_count,
                            utilization_ratio=util_ratio,
                        )
                    )

                for dept, dept_seat_keys in assigned_seats.items():
                    dept_students = sorted(
                        students_by_dept[dept],
                        key=lambda pair: (pair[0], pair[1]),
                    )
                    for (eid, st_id), seat_key in zip(dept_students, dept_seat_keys):
                        seat_obj = problem.seating.seats_by_key[seat_key]
                        st_obj = problem.students[st_id]
                        seat_assignments.append(
                            StudentSeatAssignment(
                                student_id=st_id,
                                exam_id=eid,
                                room_id=rid,
                                seat_id=seat_obj.seat_id,
                                row=seat_obj.row,
                                column=seat_obj.column,
                                department=st_obj.department,
                                semester=st_obj.semester,
                                date=slot_obj.date,
                                slot_id=sid,
                            )
                        )

            if seat_failure:
                break

        if not seat_failure:
            exam_room_allocs.sort(
                key=lambda x: (x.date, x.slot_id, x.room_id, x.exam_id)
            )
            seat_assignments.sort(
                key=lambda x: (x.date, x.slot_id, x.room_id, x.row, x.column, x.student_id)
            )
            return RoomSeatingSolution(
                status=mapped,
                active_rooms_by_slot=active_rooms_by_slot,
                exam_room_allocations=tuple(exam_room_allocs),
                student_seat_assignments=tuple(seat_assignments),
                room_exams_by_slot=room_exams_by_slot,
                nogood_patterns=(current_pattern,),
                shortage_findings=(),
            )

    return RoomSeatingSolution(
        status=AllocationStatus.INFEASIBLE,
        active_rooms_by_slot={},
        exam_room_allocations=(),
        student_seat_assignments=(),
        room_exams_by_slot={},
        nogood_patterns=tuple(extra_room_pattern_cuts),
        shortage_findings=(
            ResourceShortageFinding(
                issue_id="SEATING_ADJACENCY_EXHAUSTED_BACKTRACKS",
                category="seat_adjacency",
                severity=ShortageSeverity.POTENTIAL_INFEASIBILITY,
                constraint_involved="HC_07 (Seat adjacency separation)",
                explanation="Could not find a room distribution admitting valid physical seat coloring within backtrack budget.",
            ),
        ),
    )
