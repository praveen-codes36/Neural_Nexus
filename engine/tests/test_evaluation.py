"""Automated tests for Phase 7 final validation, optimization metrics, and robustness."""

from __future__ import annotations

from dataclasses import replace
import datetime as dt
import json
from pathlib import Path

import pandas as pd
import pytest

from engine.allocation import (
    AllocationConfig,
    AllocationResult,
    AllocationStatus,
    allocate_resources,
)
from engine.constraints import (
    PersonnelSpec,
    RoomSpec,
    SeatSpec,
    SlotSpec,
    StudentSpec,
    SubjectSpec,
    build_conflict_model,
    build_constraint_registry,
    build_eligibility_model,
    build_optimization_problem,
    build_seating_model,
    build_staffing_model,
    run_feasibility_analysis,
)
from engine.constraints.domain import OptimizationProblem
from engine.data.policy import load_policy
from engine.evaluation import (
    OverallSolutionStatus,
    export_final_reports,
    finalize_and_validate_solution,
    perturb_problem,
    run_complete_system,
    validate_end_to_end,
)
from engine.scheduling import (
    ScheduledExam,
    SolverConfig,
    SolverStatus,
    validate_timetable,
)
from engine.scheduling.models import GapStatistics, SolverDiagnostics, TimetableResult


def _make_policy() -> object:
    params = {
        "exam_start_date": "2027-02-01",
        "exam_calendar_days": "3",
        "allowed_weekdays": "Monday-Friday",
        "slots_per_day": "2",
        "faculty_per_regular_room": "1",
        "ta_students_per_assistant": "20",
        "min_departments_per_regular_room": "2",
        "adjacency": "horizontal_and_vertical",
        "ta_max_workload_difference": "1",
        "min_reserve_faculty_per_active_slot": "1",
        "max_reserve_faculty_per_active_slot": "2",
        "faculty_per_sick_room": "1",
        "ta_per_sick_room": "0",
        "sick_room_duty_counts_as_regular": "1",
        "reserve_base": "SICK",
        "ground_floor_number": "0",
    }
    return load_policy(
        pd.DataFrame([{"parameter": k, "value": v} for k, v in params.items()])
    )


def _grid_seats(room_id: str, rows: int, cols: int) -> list[SeatSpec]:
    seats: list[SeatSpec] = []
    idx = 1
    for r in range(1, rows + 1):
        for c in range(1, cols + 1):
            seats.append(SeatSpec(room_id, f"S{idx:02d}", r, c))
            idx += 1
    return seats


def _baseline_problem_and_timetable() -> tuple[OptimizationProblem, TimetableResult]:
    policy = _make_policy()
    slots = {
        "S1": SlotSpec("S1", dt.date(2027, 2, 1), dt.time(9, 0), dt.time(12, 0), 180),
        "S2": SlotSpec("S2", dt.date(2027, 2, 2), dt.time(9, 0), dt.time(12, 0), 180),
    }
    calendar_days = {s.date: True for s in slots.values()}
    students: dict[str, StudentSpec] = {}
    regs: list[tuple[str, str]] = []
    for i in range(1, 4):
        students[f"C{i}"] = StudentSpec(f"C{i}", "CSE", 1, requires_ground_floor=(i == 1))
        regs.append((f"C{i}", "EC1"))
        students[f"E{i}"] = StudentSpec(f"E{i}", "ECE", 1, requires_ground_floor=False)
        regs.append((f"E{i}", "EE1"))
    for i in range(4, 7):
        students[f"C{i}"] = StudentSpec(f"C{i}", "CSE", 3, requires_ground_floor=False)
        regs.append((f"C{i}", "EC2"))
        students[f"E{i}"] = StudentSpec(f"E{i}", "ECE", 3, requires_ground_floor=False)
        regs.append((f"E{i}", "EE2"))

    subjects = {
        "EC1": SubjectSpec("EC1", "CSE", 1, "Alg", 120),
        "EE1": SubjectSpec("EE1", "ECE", 1, "Circ", 120),
        "EC2": SubjectSpec("EC2", "CSE", 3, "Sys", 120),
        "EE2": SubjectSpec("EE2", "ECE", 3, "Sig", 120),
    }
    rooms = [
        RoomSpec("R_GF", "Main", 0, 12, 3, 4, True, "regular", 1, 1),
        RoomSpec("R_UF", "Main", 2, 12, 3, 4, False, "regular", 1, 1),
        RoomSpec("SICK", "Main", 0, 4, 2, 2, True, "sick", 0, 0),
    ]
    seats = _grid_seats("R_GF", 3, 4) + _grid_seats("R_UF", 3, 4) + _grid_seats("SICK", 2, 2)
    personnel = [
        PersonnelSpec("F1", "Prof", "CSE", True, 2, 0, False),
        PersonnelSpec("F2", "Prof", "ECE", False, 2, 0, False),
        PersonnelSpec("F3", "Asst", "CSE", False, 0, 2, False),
        PersonnelSpec("TA1", "Teaching Assistant", "CSE", True, None, 0, True),
        PersonnelSpec("TA2", "Teaching Assistant", "ECE", False, None, 0, True),
    ]
    ra = [(r.room_id, sid, True) for r in rooms for sid in slots]
    pa = [(p.person_id, sid, True) for p in personnel for sid in slots]

    conflicts = build_conflict_model(students, subjects, tuple(regs))
    seating = build_seating_model(rooms, seats, ra, slots, students, policy)
    staffing = build_staffing_model(personnel, pa, (), slots, policy)
    eligibility = build_eligibility_model(
        subjects=subjects, slots=slots, seating=seating, staffing=staffing
    )
    constraints = build_constraint_registry(policy)
    feasibility = run_feasibility_analysis(
        students=students,
        subjects=subjects,
        registrations=tuple(regs),
        slots=slots,
        conflicts=conflicts,
        seating=seating,
        staffing=staffing,
        eligibility=eligibility,
    )
    problem = OptimizationProblem(
        students=students,
        departments=("CSE", "ECE"),
        cohorts=(("CSE", 1), ("CSE", 3), ("ECE", 1), ("ECE", 3)),
        subjects=subjects,
        registrations=tuple(regs),
        calendar_days=calendar_days,
        exam_days=tuple(sorted(calendar_days)),
        slots=slots,
        policy=policy,
        conflicts=conflicts,
        seating=seating,
        staffing=staffing,
        eligibility=eligibility,
        constraints=constraints,
        feasibility=feasibility,
    )
    exam_to_slot = {"EC1": "S1", "EE1": "S1", "EC2": "S2", "EE2": "S2"}
    scheduled = tuple(
        ScheduledExam(
            eid,
            eid,
            subjects[eid].subject_name,
            subjects[eid].department,
            subjects[eid].semester,
            subjects[eid].duration_minutes,
            slots[sid].date,
            sid,
            slots[sid].start_time,
            slots[sid].end_time,
            len(conflicts.exam_to_students[eid]),
        )
        for eid, sid in sorted(exam_to_slot.items())
    )
    tt_val = validate_timetable(problem, scheduled)
    s1_exams = tuple(e for e in scheduled if exam_to_slot[e.exam_id] == "S1")
    s2_exams = tuple(e for e in scheduled if exam_to_slot[e.exam_id] == "S2")
    timetable = TimetableResult(
        is_successful=True,
        status=SolverStatus.OPTIMAL,
        exam_schedule=scheduled,
        exam_to_slot=exam_to_slot,
        day_wise_timetable={
            slots["S1"].date: {"S1": s1_exams},
            slots["S2"].date: {"S2": s2_exams},
        },
        session_wise_timetable={"S1": s1_exams, "S2": s2_exams},
        summary_statistics={"total_exams": 4},
        gap_statistics=GapStatistics(0, None, None, None, 0, 0, 0),
        diagnostics=SolverDiagnostics(SolverStatus.OPTIMAL, 0.01, 0.0, 0.0, 4, 2, 0),
        validation=tt_val,
    )
    return problem, timetable


def test_final_validation_metrics_and_exports(tmp_path: Path) -> None:
    """Verifies HC_01..HC_19 validation, metrics calculation, OPTIMAL status, and CSV/JSON export."""
    problem, timetable = _baseline_problem_and_timetable()
    allocation = allocate_resources(problem, timetable)
    final = finalize_and_validate_solution(problem, timetable, allocation)

    assert final.is_successful is True
    assert final.overall_status == OverallSolutionStatus.OPTIMAL
    assert final.validation.is_valid is True
    assert final.validation.total_checks_performed == len(problem.constraints.hard_constraints)
    assert final.validation.passed_checks == final.validation.total_checks_performed
    assert final.validation.failed_checks == 0
    assert 0.0 <= final.optimization_metrics.overall_efficiency_score <= 100.0

    paths = export_final_reports(final, output_dir=tmp_path / "phase7")
    assert set(paths.keys()) == {
        "validation_checks_csv",
        "optimization_metrics_csv",
        "final_report_json",
    }
    parsed = json.loads(paths["final_report_json"].read_text(encoding="utf-8"))
    assert parsed["is_successful"] is True
    assert parsed["overall_status"] == "OPTIMAL"


def test_status_classification_prevents_false_optimality_or_success() -> None:
    """Verifies UNKNOWN timeout vs INVALID tampered allocation vs PROVEN_INFEASIBLE."""
    problem, timetable = _baseline_problem_and_timetable()
    allocation = allocate_resources(problem, timetable)

    # 1. Timeout / UNKNOWN status never reported as successful
    timed_out_tt = replace(timetable, is_successful=False, status=SolverStatus.UNKNOWN)
    res_to = finalize_and_validate_solution(problem, timed_out_tt, allocation)
    assert res_to.is_successful is False
    assert res_to.overall_status == OverallSolutionStatus.UNKNOWN_TIMEOUT

    # 2. Tampered allocation violating accessibility reported as INVALID (never successful)
    tampered_alloc = replace(
        allocation,
        student_seat_assignments=tuple(
            replace(sa, room_id="R_UF") if sa.student_id == "C1" else sa
            for sa in allocation.student_seat_assignments
        ),
    )
    res_bad = finalize_and_validate_solution(problem, timetable, tampered_alloc)
    assert res_bad.is_successful is False
    assert res_bad.overall_status == OverallSolutionStatus.INVALID
    hc17 = [
        c for c in res_bad.validation.checks if c.check_id == "HC_17_ACCESSIBLE_GROUND_FLOOR_ALLOCATION"
    ][0]
    assert hc17.passed is False
    assert "C1" not in hc17.affected_exams and "R_UF" in hc17.affected_rooms
    assert hc17.suggested_correction != ""


def test_robustness_infeasibility_scenarios() -> None:
    """Tests insufficient rooms, faculty, reserves, TAs, accessibility, and invalid timetables."""
    problem, timetable = _baseline_problem_and_timetable()

    # 1. Insufficient classrooms/seats
    no_rooms = perturb_problem(problem, remove_regular_rooms={"R_GF", "R_UF"})
    r_rooms = finalize_and_validate_solution(
        no_rooms, timetable, allocate_resources(no_rooms, timetable)
    )
    assert r_rooms.is_successful is False
    assert r_rooms.overall_status == OverallSolutionStatus.PROVEN_INFEASIBLE

    # 2. Unavailable faculty
    no_fac = perturb_problem(problem, unavailable_faculty_ids={"F1", "F2"})
    r_fac = finalize_and_validate_solution(
        no_fac, timetable, allocate_resources(no_fac, timetable)
    )
    assert r_fac.is_successful is False
    assert r_fac.overall_status == OverallSolutionStatus.PROVEN_INFEASIBLE

    # 3. Insufficient reserve personnel
    no_res = perturb_problem(problem, remove_reserve_quotas=True)
    r_res = finalize_and_validate_solution(
        no_res, timetable, allocate_resources(no_res, timetable)
    )
    assert r_res.is_successful is False
    assert r_res.overall_status == OverallSolutionStatus.PROVEN_INFEASIBLE

    # 4. TA shortage
    no_ta = perturb_problem(problem, remove_ta_count=2)
    r_ta = finalize_and_validate_solution(
        no_ta, timetable, allocate_resources(no_ta, timetable)
    )
    assert r_ta.is_successful is False
    assert r_ta.overall_status == OverallSolutionStatus.PROVEN_INFEASIBLE

    # 5. Accessibility shortage (all regular rooms moved off ground floor)
    no_acc = perturb_problem(problem, make_accessible_rooms_upper_floor=True)
    r_acc = finalize_and_validate_solution(
        no_acc, timetable, allocate_resources(no_acc, timetable)
    )
    assert r_acc.is_successful is False
    assert r_acc.overall_status == OverallSolutionStatus.PROVEN_INFEASIBLE

    # 6. Impossible departmental seating (single exam per room on single-dept exams)
    single_mode_cfg = AllocationConfig(allow_multi_exam_per_room=False)
    r_mix = finalize_and_validate_solution(
        problem,
        timetable,
        allocate_resources(problem, timetable, single_mode_cfg),
        allocation_config=single_mode_cfg,
    )
    assert r_mix.is_successful is False
    assert r_mix.overall_status == OverallSolutionStatus.PROVEN_INFEASIBLE

    # 7. Incomplete timetable missing an exam -> INVALID
    incomplete_tt = replace(timetable, exam_schedule=timetable.exam_schedule[:2])
    alloc_good = allocate_resources(problem, timetable)
    r_inc = finalize_and_validate_solution(problem, incomplete_tt, alloc_good)
    assert r_inc.is_successful is False
    assert r_inc.overall_status == OverallSolutionStatus.INVALID


def test_real_v4_end_to_end_system_and_exports(tmp_path: Path) -> None:
    """Runs Phase 5->6->7 complete service pipeline on V4 institutional database."""
    if not Path("engine/data/examsync.db").exists():
        pytest.skip("V4 institutional SQLite database not present.")

    final = run_complete_system(
        solver_config=SolverConfig(max_time_seconds=12.0, num_search_workers=1, random_seed=42),
        allocation_config=AllocationConfig(max_time_seconds=20.0, num_search_workers=4, random_seed=42),
        enable_targeted_refinement=True,
    )
    assert final.is_successful is True
    assert final.overall_status in {
        OverallSolutionStatus.OPTIMAL,
        OverallSolutionStatus.FEASIBLE_OPTIMIZED,
        OverallSolutionStatus.FEASIBLE,
    }
    assert final.validation.is_valid is True
    assert final.validation.failed_checks == 0
    assert final.validation.total_checks_performed == 19
    assert len(final.allocation_result.student_seat_assignments) == 3016

    exported = export_final_reports(final, output_dir=tmp_path / "phase7_v4")
    assert all(p.exists() and p.stat().st_size > 0 for p in exported.values())
