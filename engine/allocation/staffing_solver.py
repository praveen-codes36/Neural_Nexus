"""Stages 5-8: Faculty, reserve, sick-room, and Teaching Assistant staffing solver."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
import datetime as dt

from ortools.sat.python import cp_model

from engine.allocation.models import (
    AllocationConfig,
    AllocationStatus,
    FacultyDutyAssignment,
    ReserveDutyAssignment,
    ResourceShortageFinding,
    ShortageSeverity,
    SickRoomAssignment,
    TADutyAssignment,
)
from engine.allocation.room_seating_solver import RoomSeatingSolution
from engine.constraints.domain import OptimizationProblem
from engine.scheduling.models import TimetableResult


@dataclass(frozen=True)
class StaffingSolution:
    """Output of Stages 5-8 faculty, reserve, sick-room, and TA staffing."""

    status: AllocationStatus
    regular_faculty_roster: tuple[FacultyDutyAssignment, ...]
    reserve_faculty_roster: tuple[ReserveDutyAssignment, ...]
    sick_room_roster: tuple[SickRoomAssignment, ...]
    ta_roster: tuple[TADutyAssignment, ...]
    shortage_findings: tuple[ResourceShortageFinding, ...]


def _map_solver_status(raw_status: int) -> AllocationStatus:
    mapping = {
        cp_model.OPTIMAL: AllocationStatus.OPTIMAL,
        cp_model.FEASIBLE: AllocationStatus.FEASIBLE,
        cp_model.INFEASIBLE: AllocationStatus.INFEASIBLE,
        cp_model.UNKNOWN: AllocationStatus.UNKNOWN,
        cp_model.MODEL_INVALID: AllocationStatus.MODEL_INVALID,
    }
    return mapping.get(raw_status, AllocationStatus.UNKNOWN)


def _select_sick_rooms_by_slot(
    problem: OptimizationProblem,
    active_slots: list[str],
) -> tuple[dict[str, str], list[ResourceShortageFinding]]:
    """Select one available sick room per active slot when sick-room duty is required."""
    findings: list[ResourceShortageFinding] = []
    sick_room_by_slot: dict[str, str] = {}
    if problem.staffing.faculty_per_sick_room <= 0 and problem.staffing.ta_per_sick_room <= 0:
        return sick_room_by_slot, findings

    for slot_id in active_slots:
        avail_sick = [
            r
            for r in problem.eligibility.slot_available_sick_rooms.get(slot_id, ())
            if r in problem.seating.sick_room_ids
        ]
        if not avail_sick:
            findings.append(
                ResourceShortageFinding(
                    issue_id=f"SICK_ROOM_UNAVAILABLE_{slot_id}",
                    category="sick_room",
                    severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                    affected_slot=slot_id,
                    constraint_involved="sick_room_availability",
                    required_count=1,
                    available_count=0,
                    explanation=f"Active slot {slot_id} has no available sick room.",
                    suggested_investigation="Verify room_availability.csv for sick room SICK.",
                )
            )
            continue
        sick_room_by_slot[slot_id] = sorted(avail_sick)[0]

    return sick_room_by_slot, findings


def _solve_faculty_staffing(
    problem: OptimizationProblem,
    active_slots: list[str],
    active_rooms_by_slot: dict[str, tuple[str, ...]],
    room_exams_by_slot: dict[tuple[str, str], tuple[str, ...]],
    sick_room_by_slot: dict[str, str],
    config: AllocationConfig,
    time_limit_seconds: float,
) -> tuple[
    AllocationStatus,
    list[FacultyDutyAssignment],
    list[ReserveDutyAssignment],
    list[SickRoomAssignment],
    list[ResourceShortageFinding],
]:
    """Solve regular classroom, sick-room, and reserve faculty assignments via CP-SAT."""
    findings: list[ResourceShortageFinding] = []
    faculty_ids = sorted(problem.staffing.faculty_ids)
    faculty_req_room = problem.staffing.faculty_per_regular_room
    faculty_req_sick = problem.staffing.faculty_per_sick_room
    min_reserve = problem.staffing.min_reserve_faculty_per_active_slot
    max_reserve = problem.staffing.max_reserve_faculty_per_active_slot

    model = cp_model.CpModel()
    accessible_rooms = set(problem.seating.accessible_room_ids)
    reg_vars: dict[tuple[str, str, str], cp_model.IntVar] = {}
    sick_vars: dict[tuple[str, str, str], cp_model.IntVar] = {}
    res_vars: dict[tuple[str, str], cp_model.IntVar] = {}

    # Track eligible choices for quick infeasibility diagnostics.
    for pid in faculty_ids:
        spec = problem.staffing.personnel_by_id[pid]
        reg_slots = set(problem.eligibility.personnel_eligible_regular_slots.get(pid, ()))
        sick_slots = set(problem.eligibility.personnel_eligible_sick_slots.get(pid, ()))
        res_slots = set(problem.eligibility.personnel_eligible_reserve_slots.get(pid, ()))

        for slot_id in active_slots:
            if slot_id in reg_slots and faculty_req_room > 0:
                for room_id in active_rooms_by_slot.get(slot_id, ()):
                    if spec.requires_ground_floor and room_id not in accessible_rooms:
                        continue
                    reg_vars[(pid, slot_id, room_id)] = model.NewBoolVar(
                        f"f_reg_{pid}_{slot_id}_{room_id}"
                    )

            if faculty_req_sick > 0 and slot_id in sick_room_by_slot and slot_id in sick_slots:
                sr = sick_room_by_slot[slot_id]
                if not (spec.requires_ground_floor and sr not in accessible_rooms):
                    sick_vars[(pid, slot_id, sr)] = model.NewBoolVar(
                        f"f_sick_{pid}_{slot_id}_{sr}"
                    )

            if max_reserve > 0 and slot_id in res_slots:
                res_vars[(pid, slot_id)] = model.NewBoolVar(f"f_res_{pid}_{slot_id}")

    # 1. Exact coverage of active regular rooms, active sick rooms, and reserve bounds.
    for slot_id in active_slots:
        for room_id in active_rooms_by_slot.get(slot_id, ()):
            eligible_f = [
                reg_vars[(pid, slot_id, room_id)]
                for pid in faculty_ids
                if (pid, slot_id, room_id) in reg_vars
            ]
            if len(eligible_f) < faculty_req_room:
                findings.append(
                    ResourceShortageFinding(
                        issue_id=f"FACULTY_ROOM_COVERAGE_SHORTAGE_{slot_id}_{room_id}",
                        category="faculty",
                        severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                        affected_slot=slot_id,
                        affected_resource=room_id,
                        constraint_involved="faculty_room_coverage",
                        required_count=faculty_req_room,
                        available_count=len(eligible_f),
                        explanation=(
                            f"Room {room_id} in slot {slot_id} needs {faculty_req_room} regular faculty, "
                            f"only {len(eligible_f)} eligible."
                        ),
                    )
                )
                return AllocationStatus.INFEASIBLE, [], [], [], findings
            model.Add(sum(eligible_f) == faculty_req_room)

        if faculty_req_sick > 0 and slot_id in sick_room_by_slot:
            sr = sick_room_by_slot[slot_id]
            eligible_s = [
                sick_vars[(pid, slot_id, sr)]
                for pid in faculty_ids
                if (pid, slot_id, sr) in sick_vars
            ]
            if len(eligible_s) < faculty_req_sick:
                findings.append(
                    ResourceShortageFinding(
                        issue_id=f"SICK_FACULTY_SHORTAGE_{slot_id}",
                        category="sick_room",
                        severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                        affected_slot=slot_id,
                        affected_resource=sr,
                        constraint_involved="sick_room_faculty_coverage",
                        required_count=faculty_req_sick,
                        available_count=len(eligible_s),
                        explanation=(
                            f"Sick room {sr} in slot {slot_id} needs {faculty_req_sick} faculty, "
                            f"only {len(eligible_s)} eligible."
                        ),
                    )
                )
                return AllocationStatus.INFEASIBLE, [], [], [], findings
            model.Add(sum(eligible_s) == faculty_req_sick)

        slot_res_vars = [res_vars[(pid, slot_id)] for pid in faculty_ids if (pid, slot_id) in res_vars]
        if len(slot_res_vars) < min_reserve:
            findings.append(
                ResourceShortageFinding(
                    issue_id=f"RESERVE_FACULTY_SHORTAGE_{slot_id}",
                    category="reserve",
                    severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                    affected_slot=slot_id,
                    constraint_involved="reserve_faculty_coverage",
                    required_count=min_reserve,
                    available_count=len(slot_res_vars),
                    explanation=(
                        f"Slot {slot_id} requires at least {min_reserve} reserve faculty, "
                        f"only {len(slot_res_vars)} eligible."
                    ),
                )
            )
            return AllocationStatus.INFEASIBLE, [], [], [], findings
        if slot_res_vars:
            model.Add(sum(slot_res_vars) >= min_reserve)
            model.Add(sum(slot_res_vars) <= max_reserve)

    # 2. Simultaneous duty exclusion per faculty per slot.
    for pid in faculty_ids:
        for slot_id in active_slots:
            duty_terms: list[cp_model.IntVar] = [
                reg_vars[(pid, slot_id, r)]
                for r in active_rooms_by_slot.get(slot_id, ())
                if (pid, slot_id, r) in reg_vars
            ]
            if slot_id in sick_room_by_slot:
                sr = sick_room_by_slot[slot_id]
                if (pid, slot_id, sr) in sick_vars:
                    duty_terms.append(sick_vars[(pid, slot_id, sr)])
            if (pid, slot_id) in res_vars:
                duty_terms.append(res_vars[(pid, slot_id)])
            if len(duty_terms) > 1:
                model.Add(sum(duty_terms) <= 1)

    # 3. Faculty regular and reserve quotas.
    for pid in faculty_ids:
        spec = problem.staffing.personnel_by_id[pid]
        reg_terms = [
            var for (p, _s, _r), var in reg_vars.items() if p == pid
        ]
        if problem.staffing.sick_room_duty_counts_as_regular:
            reg_terms.extend(
                var for (p, _s, _sr), var in sick_vars.items() if p == pid
            )

        if spec.regular_quota is not None:
            if config.exact_faculty_quotas:
                model.Add(sum(reg_terms) == spec.regular_quota)
            else:
                model.Add(sum(reg_terms) <= spec.regular_quota)

        res_terms = [var for (p, _s), var in res_vars.items() if p == pid]
        if config.exact_faculty_quotas:
            model.Add(sum(res_terms) == spec.reserve_quota)
        else:
            model.Add(sum(res_terms) <= spec.reserve_quota)

    # 4. Soft objective: minimize same-day multi-duties per faculty and spread reserve slots evenly.
    same_day_penalties: list[cp_model.IntVar] = []
    slots_by_date: dict[dt.date, list[str]] = defaultdict(list)
    for slot_id in active_slots:
        slots_by_date[problem.slots[slot_id].date].append(slot_id)

    for pid in faculty_ids:
        for d, day_slots in slots_by_date.items():
            if len(day_slots) < 2:
                continue
            day_duties: list[cp_model.IntVar] = []
            for slot_id in day_slots:
                day_duties.extend(
                    reg_vars[(pid, slot_id, r)]
                    for r in active_rooms_by_slot.get(slot_id, ())
                    if (pid, slot_id, r) in reg_vars
                )
                if slot_id in sick_room_by_slot:
                    sr = sick_room_by_slot[slot_id]
                    if (pid, slot_id, sr) in sick_vars:
                        day_duties.append(sick_vars[(pid, slot_id, sr)])
                if (pid, slot_id) in res_vars:
                    day_duties.append(res_vars[(pid, slot_id)])
            if len(day_duties) > 1:
                excess = model.NewIntVar(0, len(day_duties), f"f_sameday_{pid}_{d.isoformat()}")
                model.Add(excess >= sum(day_duties) - 1)
                same_day_penalties.append(excess)

    if same_day_penalties:
        model.Minimize(config.staff_fairness_weight * sum(same_day_penalties))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = max(0.5, time_limit_seconds)
    solver.parameters.num_search_workers = config.num_search_workers
    solver.parameters.random_seed = config.random_seed

    mapped = _map_solver_status(solver.Solve(model))
    if mapped not in (AllocationStatus.OPTIMAL, AllocationStatus.FEASIBLE):
        findings.append(
            ResourceShortageFinding(
                issue_id="FACULTY_STAFFING_INFEASIBLE",
                category="faculty",
                severity=(
                    ShortageSeverity.DEFINITE_INFEASIBILITY
                    if mapped == AllocationStatus.INFEASIBLE
                    else ShortageSeverity.FEASIBILITY_NOT_PROVEN
                ),
                constraint_involved="faculty_quotas_and_availability",
                explanation=(
                    f"Faculty staffing solver returned {mapped.value} across {len(active_slots)} active slots "
                    f"and {sum(len(v) for v in active_rooms_by_slot.values())} regular room-slots."
                ),
                suggested_investigation=(
                    "Check regular_quota + sick room demand, reserve quotas vs min/max reserve bounds, "
                    "and ground-floor accessibility restrictions on personnel."
                ),
            )
        )
        return mapped, [], [], [], findings

    reg_roster: list[FacultyDutyAssignment] = []
    res_roster: list[ReserveDutyAssignment] = []
    sick_roster: list[SickRoomAssignment] = []

    for (pid, slot_id, room_id), var in sorted(reg_vars.items()):
        if solver.Value(var) == 1:
            spec = problem.staffing.personnel_by_id[pid]
            exam_ids = room_exams_by_slot.get((slot_id, room_id), ())
            reg_roster.append(
                FacultyDutyAssignment(
                    person_id=pid,
                    designation=spec.designation,
                    exam_id=exam_ids[0] if exam_ids else "",
                    exam_ids=exam_ids,
                    room_id=room_id,
                    date=problem.slots[slot_id].date,
                    slot_id=slot_id,
                    duty_type="regular_invigilator",
                )
            )

    for (pid, slot_id, sr), var in sorted(sick_vars.items()):
        if solver.Value(var) == 1:
            spec = problem.staffing.personnel_by_id[pid]
            sick_roster.append(
                SickRoomAssignment(
                    person_id=pid,
                    designation=spec.designation,
                    duty_type="sick_room_invigilator",
                    sick_room_id=sr,
                    date=problem.slots[slot_id].date,
                    slot_id=slot_id,
                )
            )

    for (pid, slot_id), var in sorted(res_vars.items()):
        if solver.Value(var) == 1:
            spec = problem.staffing.personnel_by_id[pid]
            res_roster.append(
                ReserveDutyAssignment(
                    person_id=pid,
                    designation=spec.designation,
                    date=problem.slots[slot_id].date,
                    slot_id=slot_id,
                    duty_type="reserve",
                    reserve_base_room_id=problem.staffing.reserve_base_room_id,
                    reserve_category="general_reserve",
                )
            )

    return mapped, reg_roster, res_roster, sick_roster, findings


def _solve_ta_staffing(
    problem: OptimizationProblem,
    active_slots: list[str],
    active_rooms_by_slot: dict[str, tuple[str, ...]],
    room_exams_by_slot: dict[tuple[str, str], tuple[str, ...]],
    sick_room_by_slot: dict[str, str],
    config: AllocationConfig,
    time_limit_seconds: float,
) -> tuple[
    AllocationStatus,
    list[TADutyAssignment],
    list[ResourceShortageFinding],
]:
    """Solve Teaching Assistant room allocation with simultaneous-duty & diff<=1 fairness."""
    findings: list[ResourceShortageFinding] = []
    ta_ids = sorted(problem.staffing.teaching_assistant_ids)
    total_ta_demand = sum(
        problem.seating.room_required_tas[room_id]
        for slot_id in active_slots
        for room_id in active_rooms_by_slot.get(slot_id, ())
    ) + sum(
        problem.staffing.ta_per_sick_room
        for slot_id in active_slots
        if slot_id in sick_room_by_slot and problem.staffing.ta_per_sick_room > 0
    )

    if total_ta_demand == 0:
        return AllocationStatus.OPTIMAL, [], findings

    if not ta_ids:
        findings.append(
            ResourceShortageFinding(
                issue_id="NO_TAS_AVAILABLE",
                category="ta",
                severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                constraint_involved="ta_room_coverage",
                required_count=total_ta_demand,
                available_count=0,
                explanation=f"Active rooms require {total_ta_demand} TA duties, but zero TAs exist.",
            )
        )
        return AllocationStatus.INFEASIBLE, [], findings

    model = cp_model.CpModel()
    accessible_rooms = set(problem.seating.accessible_room_ids)
    ta_vars: dict[tuple[str, str, str], cp_model.IntVar] = {}
    ta_sick_vars: dict[tuple[str, str, str], cp_model.IntVar] = {}

    for tid in ta_ids:
        spec = problem.staffing.personnel_by_id[tid]
        reg_slots = set(problem.eligibility.personnel_eligible_regular_slots.get(tid, ()))
        sick_slots = set(problem.eligibility.personnel_eligible_sick_slots.get(tid, ()))
        for slot_id in active_slots:
            if slot_id in reg_slots:
                for room_id in active_rooms_by_slot.get(slot_id, ()):
                    if spec.requires_ground_floor and room_id not in accessible_rooms:
                        continue
                    ta_vars[(tid, slot_id, room_id)] = model.NewBoolVar(
                        f"ta_{tid}_{slot_id}_{room_id}"
                    )
            if problem.staffing.ta_per_sick_room > 0 and slot_id in sick_room_by_slot and slot_id in sick_slots:
                sr = sick_room_by_slot[slot_id]
                if not (spec.requires_ground_floor and sr not in accessible_rooms):
                    ta_sick_vars[(tid, slot_id, sr)] = model.NewBoolVar(
                        f"ta_sick_{tid}_{slot_id}_{sr}"
                    )

    # 1. Exact TA demand per active room (+ optional sick room).
    for slot_id in active_slots:
        req_slot_tas = 0
        avail_slot_tas: set[str] = set()
        for room_id in active_rooms_by_slot.get(slot_id, ()):
            req = problem.seating.room_required_tas[room_id]
            req_slot_tas += req
            elig = [
                ta_vars[(tid, slot_id, room_id)]
                for tid in ta_ids
                if (tid, slot_id, room_id) in ta_vars
            ]
            for tid in ta_ids:
                if (tid, slot_id, room_id) in ta_vars:
                    avail_slot_tas.add(tid)
            if len(elig) < req:
                findings.append(
                    ResourceShortageFinding(
                        issue_id=f"TA_ROOM_SHORTAGE_{slot_id}_{room_id}",
                        category="ta",
                        severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                        affected_slot=slot_id,
                        affected_resource=room_id,
                        constraint_involved="ta_room_coverage",
                        required_count=req,
                        available_count=len(elig),
                        explanation=(
                            f"Room {room_id} in slot {slot_id} requires {req} TAs, "
                            f"only {len(elig)} eligible."
                        ),
                    )
                )
                return AllocationStatus.INFEASIBLE, [], findings
            model.Add(sum(elig) == req)

        if problem.staffing.ta_per_sick_room > 0 and slot_id in sick_room_by_slot:
            sr = sick_room_by_slot[slot_id]
            req_sr = problem.staffing.ta_per_sick_room
            req_slot_tas += req_sr
            elig_sr = [
                ta_sick_vars[(tid, slot_id, sr)]
                for tid in ta_ids
                if (tid, slot_id, sr) in ta_sick_vars
            ]
            for tid in ta_ids:
                if (tid, slot_id, sr) in ta_sick_vars:
                    avail_slot_tas.add(tid)
            if len(elig_sr) < req_sr:
                findings.append(
                    ResourceShortageFinding(
                        issue_id=f"TA_SICK_ROOM_SHORTAGE_{slot_id}",
                        category="ta",
                        severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                        affected_slot=slot_id,
                        affected_resource=sr,
                        constraint_involved="ta_sick_room_coverage",
                        required_count=req_sr,
                        available_count=len(elig_sr),
                        explanation=f"Sick room {sr} in slot {slot_id} needs {req_sr} TAs, {len(elig_sr)} eligible.",
                    )
                )
                return AllocationStatus.INFEASIBLE, [], findings
            model.Add(sum(elig_sr) == req_sr)

        if len(avail_slot_tas) < req_slot_tas:
            findings.append(
                ResourceShortageFinding(
                    issue_id=f"TA_SLOT_SUPPLY_SHORTAGE_{slot_id}",
                    category="ta",
                    severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                    affected_slot=slot_id,
                    constraint_involved="ta_simultaneous_duty_and_coverage",
                    required_count=req_slot_tas,
                    available_count=len(avail_slot_tas),
                    explanation=(
                        f"Slot {slot_id} requires {req_slot_tas} TAs across active rooms, "
                        f"but only {len(avail_slot_tas)} TAs are available."
                    ),
                )
            )
            return AllocationStatus.INFEASIBLE, [], findings

    # 2. Simultaneous duty exclusion per TA per slot.
    for tid in ta_ids:
        for slot_id in active_slots:
            terms = [
                ta_vars[(tid, slot_id, r)]
                for r in active_rooms_by_slot.get(slot_id, ())
                if (tid, slot_id, r) in ta_vars
            ]
            if slot_id in sick_room_by_slot:
                sr = sick_room_by_slot[slot_id]
                if (tid, slot_id, sr) in ta_sick_vars:
                    terms.append(ta_sick_vars[(tid, slot_id, sr)])
            if len(terms) > 1:
                model.Add(sum(terms) <= 1)

    # 3. Workload fairness across all TAs: max_w - min_w <= ta_max_workload_difference.
    max_possible_w = len(active_slots)
    w_vars: dict[str, cp_model.IntVar] = {}
    for tid in ta_ids:
        terms = [var for (t, _s, _r), var in ta_vars.items() if t == tid]
        terms.extend(var for (t, _s, _sr), var in ta_sick_vars.items() if t == tid)
        w = model.NewIntVar(0, max_possible_w, f"ta_w_{tid}")
        model.Add(w == sum(terms))
        w_vars[tid] = w

    min_w = model.NewIntVar(0, max_possible_w, "ta_min_w")
    max_w = model.NewIntVar(0, max_possible_w, "ta_max_w")
    model.AddMinEquality(min_w, list(w_vars.values()))
    model.AddMaxEquality(max_w, list(w_vars.values()))
    diff_w = model.NewIntVar(0, max_possible_w, "ta_diff_w")
    model.Add(diff_w == max_w - min_w)
    model.Add(diff_w <= problem.staffing.ta_max_workload_difference)

    # Soft objective: minimize spread and same-day multiple duties.
    same_day_penalties: list[cp_model.IntVar] = []
    slots_by_date: dict[dt.date, list[str]] = defaultdict(list)
    for slot_id in active_slots:
        slots_by_date[problem.slots[slot_id].date].append(slot_id)
    for tid in ta_ids:
        for d, day_slots in slots_by_date.items():
            if len(day_slots) < 2:
                continue
            day_terms: list[cp_model.IntVar] = []
            for slot_id in day_slots:
                day_terms.extend(
                    ta_vars[(tid, slot_id, r)]
                    for r in active_rooms_by_slot.get(slot_id, ())
                    if (tid, slot_id, r) in ta_vars
                )
            if len(day_terms) > 1:
                ex = model.NewIntVar(0, len(day_terms), f"ta_sameday_{tid}_{d.isoformat()}")
                model.Add(ex >= sum(day_terms) - 1)
                same_day_penalties.append(ex)

    model.Minimize(
        config.staff_fairness_weight * diff_w + sum(same_day_penalties)
    )

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = max(0.5, time_limit_seconds)
    solver.parameters.num_search_workers = config.num_search_workers
    solver.parameters.random_seed = config.random_seed

    mapped = _map_solver_status(solver.Solve(model))
    if mapped not in (AllocationStatus.OPTIMAL, AllocationStatus.FEASIBLE):
        findings.append(
            ResourceShortageFinding(
                issue_id="TA_WORKLOAD_FAIRNESS_OR_COVERAGE_INFEASIBLE",
                category="ta",
                severity=(
                    ShortageSeverity.DEFINITE_INFEASIBILITY
                    if mapped == AllocationStatus.INFEASIBLE
                    else ShortageSeverity.FEASIBILITY_NOT_PROVEN
                ),
                constraint_involved="ta_fairness_and_availability",
                required_count=total_ta_demand,
                explanation=(
                    f"TA staffing solver returned {mapped.value} for {total_ta_demand} required TA duties "
                    f"across {len(ta_ids)} TAs with max workload difference <= "
                    f"{problem.staffing.ta_max_workload_difference}."
                ),
                suggested_investigation=(
                    "Verify TA availability slots against max_w - min_w <= "
                    f"{problem.staffing.ta_max_workload_difference} or reduce TA-heavy room activations."
                ),
            )
        )
        return mapped, [], findings

    totals = {tid: int(solver.Value(w_vars[tid])) for tid in ta_ids}
    ta_roster: list[TADutyAssignment] = []
    for (tid, slot_id, room_id), var in sorted(ta_vars.items()):
        if solver.Value(var) == 1:
            exam_ids = room_exams_by_slot.get((slot_id, room_id), ())
            ta_roster.append(
                TADutyAssignment(
                    person_id=tid,
                    room_id=room_id,
                    exam_id=exam_ids[0] if exam_ids else "",
                    exam_ids=exam_ids,
                    date=problem.slots[slot_id].date,
                    slot_id=slot_id,
                    workload_total=totals[tid],
                )
            )
    for (tid, slot_id, sr), var in sorted(ta_sick_vars.items()):
        if solver.Value(var) == 1:
            ta_roster.append(
                TADutyAssignment(
                    person_id=tid,
                    room_id=sr,
                    exam_id="",
                    exam_ids=(),
                    date=problem.slots[slot_id].date,
                    slot_id=slot_id,
                    workload_total=totals[tid],
                )
            )

    return mapped, ta_roster, findings


def solve_staffing(
    problem: OptimizationProblem,
    timetable: TimetableResult,
    room_solution: RoomSeatingSolution,
    config: AllocationConfig,
    *,
    time_limit_seconds: float | None = None,
) -> StaffingSolution:
    """Solve faculty, sick-room, reserve, and TA assignments for fixed active rooms."""
    active_slots = sorted(
        s for s, exams in timetable.session_wise_timetable.items() if exams
    )
    sick_room_by_slot, sick_findings = _select_sick_rooms_by_slot(problem, active_slots)
    if sick_findings:
        return StaffingSolution(
            status=AllocationStatus.INFEASIBLE,
            regular_faculty_roster=(),
            reserve_faculty_roster=(),
            sick_room_roster=(),
            ta_roster=(),
            shortage_findings=tuple(sick_findings),
        )

    total_budget = time_limit_seconds if time_limit_seconds is not None else config.max_time_seconds
    half_budget = max(0.5, total_budget / 2.0)

    f_status, reg_roster, res_roster, sick_roster, f_findings = _solve_faculty_staffing(
        problem=problem,
        active_slots=active_slots,
        active_rooms_by_slot=room_solution.active_rooms_by_slot,
        room_exams_by_slot=room_solution.room_exams_by_slot,
        sick_room_by_slot=sick_room_by_slot,
        config=config,
        time_limit_seconds=half_budget,
    )
    if f_status not in (AllocationStatus.OPTIMAL, AllocationStatus.FEASIBLE):
        return StaffingSolution(
            status=f_status,
            regular_faculty_roster=(),
            reserve_faculty_roster=(),
            sick_room_roster=(),
            ta_roster=(),
            shortage_findings=tuple(f_findings),
        )

    t_status, ta_roster, t_findings = _solve_ta_staffing(
        problem=problem,
        active_slots=active_slots,
        active_rooms_by_slot=room_solution.active_rooms_by_slot,
        room_exams_by_slot=room_solution.room_exams_by_slot,
        sick_room_by_slot=sick_room_by_slot,
        config=config,
        time_limit_seconds=half_budget,
    )
    if t_status not in (AllocationStatus.OPTIMAL, AllocationStatus.FEASIBLE):
        return StaffingSolution(
            status=t_status,
            regular_faculty_roster=tuple(reg_roster),
            reserve_faculty_roster=tuple(res_roster),
            sick_room_roster=tuple(sick_roster),
            ta_roster=(),
            shortage_findings=tuple(f_findings + t_findings),
        )

    combined_status = (
        AllocationStatus.OPTIMAL
        if f_status == AllocationStatus.OPTIMAL and t_status == AllocationStatus.OPTIMAL
        else AllocationStatus.FEASIBLE
    )
    return StaffingSolution(
        status=combined_status,
        regular_faculty_roster=tuple(reg_roster),
        reserve_faculty_roster=tuple(res_roster),
        sick_room_roster=tuple(sick_roster),
        ta_roster=tuple(ta_roster),
        shortage_findings=tuple(f_findings + t_findings),
    )
