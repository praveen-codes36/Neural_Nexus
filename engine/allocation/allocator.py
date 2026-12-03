"""Main Phase 6 orchestrator coordinating demand, rooms, seating, staffing, and validation."""

from __future__ import annotations

from collections import Counter, defaultdict
import time
from typing import Any

from engine.allocation.demand import AllocationDemandReport, analyze_allocation_demand
from engine.allocation.models import (
    AllocationConfig,
    AllocationDiagnostics,
    AllocationResult,
    AllocationStatus,
    AllocationValidationReport,
    ResourceShortageFinding,
    ResourceUtilizationStats,
    ShortageSeverity,
    WorkloadFairnessStats,
)
from engine.allocation.room_seating_solver import (
    RoomSeatingSolution,
    solve_rooms_and_seating,
)
from engine.allocation.staffing_solver import StaffingSolution, solve_staffing
from engine.allocation.validator import validate_allocation
from engine.constraints.domain import OptimizationProblem
from engine.scheduling.models import TimetableResult


def _compute_utilization_stats(
    problem: OptimizationProblem,
    timetable: TimetableResult,
    room_sol: RoomSeatingSolution | None,
) -> ResourceUtilizationStats:
    """Summarize room activation counts, seat utilization, and accessibility."""
    active_slots = sorted(
        s for s, exams in timetable.session_wise_timetable.items() if exams
    )
    available_regular_room_slots = sum(
        len(problem.eligibility.slot_available_regular_rooms.get(s, ()))
        for s in active_slots
    )
    if room_sol is None:
        return ResourceUtilizationStats(
            active_regular_room_slots=0,
            available_regular_room_slots=available_regular_room_slots,
            total_seats_occupied=0,
            total_active_room_capacity=0,
            overall_seat_utilization=0.0,
            active_rooms_per_slot={s: 0 for s in active_slots},
            accessible_students_seated=0,
        )

    active_pairs = {
        (s, r) for s, rooms in room_sol.active_rooms_by_slot.items() for r in rooms
    }
    total_active_cap = sum(
        len(problem.seating.room_seats.get(r, ())) for _s, r in active_pairs
    )
    total_occ = len(room_sol.student_seat_assignments)
    accessible_seated = sum(
        1
        for sa in room_sol.student_seat_assignments
        if problem.students[sa.student_id].requires_ground_floor
    )
    active_per_slot = {
        s: len(room_sol.active_rooms_by_slot.get(s, ())) for s in active_slots
    }
    util = (total_occ / total_active_cap) if total_active_cap > 0 else 0.0
    return ResourceUtilizationStats(
        active_regular_room_slots=len(active_pairs),
        available_regular_room_slots=available_regular_room_slots,
        total_seats_occupied=total_occ,
        total_active_room_capacity=total_active_cap,
        overall_seat_utilization=util,
        active_rooms_per_slot=active_per_slot,
        accessible_students_seated=accessible_seated,
    )


def _compute_workload_stats(
    problem: OptimizationProblem,
    staff_sol: StaffingSolution | None,
) -> WorkloadFairnessStats:
    """Compute duty counts and fairness spread across faculty and TAs."""
    reg_counts = {pid: 0 for pid in sorted(problem.staffing.faculty_ids)}
    sick_counts = {pid: 0 for pid in sorted(problem.staffing.faculty_ids)}
    res_counts = {pid: 0 for pid in sorted(problem.staffing.faculty_ids)}
    ta_counts = {tid: 0 for tid in sorted(problem.staffing.teaching_assistant_ids)}
    faculty_day_duties: dict[tuple[str, str], int] = Counter()

    if staff_sol is not None:
        for f in staff_sol.regular_faculty_roster:
            reg_counts[f.person_id] = reg_counts.get(f.person_id, 0) + 1
            faculty_day_duties[(f.person_id, f.date.isoformat())] += 1
        for s in staff_sol.sick_room_roster:
            sick_counts[s.person_id] = sick_counts.get(s.person_id, 0) + 1
            faculty_day_duties[(s.person_id, s.date.isoformat())] += 1
        for r in staff_sol.reserve_faculty_roster:
            res_counts[r.person_id] = res_counts.get(r.person_id, 0) + 1
            faculty_day_duties[(r.person_id, r.date.isoformat())] += 1
        for t in staff_sol.ta_roster:
            ta_counts[t.person_id] = ta_counts.get(t.person_id, 0) + 1

    ta_vals = list(ta_counts.values())
    ta_min = min(ta_vals) if ta_vals else 0
    ta_max = max(ta_vals) if ta_vals else 0
    same_day_multi = sum(1 for c in faculty_day_duties.values() if c > 1)

    return WorkloadFairnessStats(
        faculty_regular_duties_by_person=reg_counts,
        faculty_sick_duties_by_person=sick_counts,
        faculty_reserve_duties_by_person=res_counts,
        ta_duties_by_person=ta_counts,
        ta_min_workload=ta_min,
        ta_max_workload=ta_max,
        ta_workload_difference=ta_max - ta_min,
        faculty_same_day_multi_duty_count=same_day_multi,
    )


def allocate_resources(
    problem: OptimizationProblem,
    timetable: TimetableResult,
    config: AllocationConfig | None = None,
) -> AllocationResult:
    """Coordinate Phase 6 resource allocation from an immutable Phase 5 timetable."""
    cfg = config or AllocationConfig()
    start_clock = time.perf_counter()

    if not timetable.is_successful or not timetable.exam_schedule:
        finding = ResourceShortageFinding(
            issue_id="INVALID_TIMETABLE_INPUT",
            category="timetable",
            severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
            constraint_involved="valid_phase5_timetable",
            explanation="Phase 6 cannot allocate resources for an unsuccessful or empty timetable.",
            suggested_investigation="Resolve Phase 5 timetable errors before running Phase 6.",
        )
        empty_val = AllocationValidationReport(
            is_valid=False,
            total_scheduled_exams=len(timetable.exam_schedule),
            total_registrations_seated=0,
            total_active_regular_rooms=0,
            total_seat_assignments=0,
            total_regular_faculty_assignments=0,
            total_reserve_assignments=0,
            total_sick_room_assignments=0,
            total_ta_assignments=0,
            violations_by_category={"timetable": [finding.explanation]},
            warnings=[],
        )
        return AllocationResult(
            is_successful=False,
            is_partial=False,
            status=AllocationStatus.INFEASIBLE,
            timetable_status=timetable.status.value,
            exam_room_allocations=(),
            student_seat_assignments=(),
            regular_faculty_roster=(),
            reserve_faculty_roster=(),
            sick_room_roster=(),
            ta_roster=(),
            shortage_findings=(finding,),
            validation=empty_val,
            utilization_stats=_compute_utilization_stats(problem, timetable, None),
            workload_stats=_compute_workload_stats(problem, None),
            diagnostics=AllocationDiagnostics(
                status=AllocationStatus.INFEASIBLE,
                solve_time_seconds=time.perf_counter() - start_clock,
                backtrack_attempts=0,
            ),
        )

    # Stage 1: Slot-wise demand vs capacity analysis.
    demand: AllocationDemandReport = analyze_allocation_demand(problem, timetable, cfg)
    all_findings: list[ResourceShortageFinding] = list(demand.findings)
    if demand.has_definite_infeasibility:
        val = validate_allocation(
            problem,
            timetable,
            exam_room_allocations=(),
            student_seat_assignments=(),
            regular_faculty_roster=(),
            reserve_faculty_roster=(),
            sick_room_roster=(),
            ta_roster=(),
            config=cfg,
        )
        return AllocationResult(
            is_successful=False,
            is_partial=False,
            status=AllocationStatus.INFEASIBLE,
            timetable_status=timetable.status.value,
            exam_room_allocations=(),
            student_seat_assignments=(),
            regular_faculty_roster=(),
            reserve_faculty_roster=(),
            sick_room_roster=(),
            ta_roster=(),
            shortage_findings=tuple(all_findings),
            validation=val,
            utilization_stats=_compute_utilization_stats(problem, timetable, None),
            workload_stats=_compute_workload_stats(problem, None),
            diagnostics=AllocationDiagnostics(
                status=AllocationStatus.INFEASIBLE,
                solve_time_seconds=time.perf_counter() - start_clock,
                backtrack_attempts=0,
                model_stats={"demand_active_slots": len(demand.active_slot_ids)},
            ),
        )

    # Coordinated solve with bounded backtracking between room selection and staffing.
    forbidden_patterns: list[dict[tuple[str, str], int]] = []
    best_room_sol: RoomSeatingSolution | None = None
    best_staff_sol: StaffingSolution | None = None
    attempts = 0
    final_status = AllocationStatus.INFEASIBLE

    for attempt in range(1, max(1, cfg.max_backtrack_attempts) + 1):
        elapsed = time.perf_counter() - start_clock
        remaining = max(1.0, cfg.max_time_seconds - elapsed)
        attempts = attempt

        room_sol = solve_rooms_and_seating(
            problem=problem,
            timetable=timetable,
            demand=demand,
            config=cfg,
            time_limit_seconds=remaining * 0.7,
            forbidden_room_patterns=tuple(forbidden_patterns),
        )
        best_room_sol = room_sol
        all_findings.extend(room_sol.shortage_findings)

        if room_sol.status not in (AllocationStatus.OPTIMAL, AllocationStatus.FEASIBLE):
            final_status = room_sol.status
            best_staff_sol = None
            break

        staff_remaining = max(1.0, cfg.max_time_seconds - (time.perf_counter() - start_clock))
        staff_sol = solve_staffing(
            problem=problem,
            timetable=timetable,
            room_solution=room_sol,
            config=cfg,
            time_limit_seconds=staff_remaining,
        )
        best_staff_sol = staff_sol
        all_findings.extend(staff_sol.shortage_findings)

        if staff_sol.status in (AllocationStatus.OPTIMAL, AllocationStatus.FEASIBLE):
            if (
                room_sol.status == AllocationStatus.OPTIMAL
                and staff_sol.status == AllocationStatus.OPTIMAL
            ):
                final_status = AllocationStatus.OPTIMAL
            else:
                final_status = AllocationStatus.FEASIBLE
            break

        # Staffing failed for this room activation pattern -> add nogood cut and retry.
        final_status = staff_sol.status
        if room_sol.nogood_patterns:
            forbidden_patterns.extend(room_sol.nogood_patterns)
        else:
            break

    # Deduplicate findings while preserving order.
    dedup_findings: list[ResourceShortageFinding] = []
    seen_ids: set[str] = set()
    for f in all_findings:
        if f.issue_id not in seen_ids:
            seen_ids.add(f.issue_id)
            dedup_findings.append(f)

    er_allocs = best_room_sol.exam_room_allocations if best_room_sol else ()
    seat_assigns = best_room_sol.student_seat_assignments if best_room_sol else ()
    reg_fac = best_staff_sol.regular_faculty_roster if best_staff_sol else ()
    res_fac = best_staff_sol.reserve_faculty_roster if best_staff_sol else ()
    sick_fac = best_staff_sol.sick_room_roster if best_staff_sol else ()
    ta_ros = best_staff_sol.ta_roster if best_staff_sol else ()

    validation = validate_allocation(
        problem,
        timetable,
        exam_room_allocations=er_allocs,
        student_seat_assignments=seat_assigns,
        regular_faculty_roster=reg_fac,
        reserve_faculty_roster=res_fac,
        sick_room_roster=sick_fac,
        ta_roster=ta_ros,
        config=cfg,
    )

    solved = final_status in (AllocationStatus.OPTIMAL, AllocationStatus.FEASIBLE)
    is_successful = solved and validation.is_valid
    is_partial = (not is_successful) and (len(seat_assigns) > 0 or len(reg_fac) > 0)

    return AllocationResult(
        is_successful=is_successful,
        is_partial=is_partial,
        status=final_status,
        timetable_status=timetable.status.value,
        exam_room_allocations=er_allocs,
        student_seat_assignments=seat_assigns,
        regular_faculty_roster=reg_fac,
        reserve_faculty_roster=res_fac,
        sick_room_roster=sick_fac,
        ta_roster=ta_ros,
        shortage_findings=tuple(dedup_findings),
        validation=validation,
        utilization_stats=_compute_utilization_stats(problem, timetable, best_room_sol),
        workload_stats=_compute_workload_stats(problem, best_staff_sol),
        diagnostics=AllocationDiagnostics(
            status=final_status,
            solve_time_seconds=time.perf_counter() - start_clock,
            backtrack_attempts=attempts,
            model_stats={
                "active_slots": len(demand.active_slot_ids),
                "total_registrations": demand.total_students_to_seat,
                "forbidden_patterns_added": len(forbidden_patterns),
            },
        ),
        metadata={
            "allow_multi_exam_per_room": cfg.allow_multi_exam_per_room,
            "exact_faculty_quotas": cfg.exact_faculty_quotas,
            "min_departments_per_regular_room": problem.seating.min_departments_per_regular_room,
            "adjacency_mode": problem.seating.adjacency_mode,
        },
    )
