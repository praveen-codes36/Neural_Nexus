"""Automated tests for Phase 5 CP-SAT examination timetable generation."""

from __future__ import annotations

import csv
import datetime as dt
import json
from pathlib import Path

import pandas as pd
import pytest

from engine.constraints import (
    OptimizationProblem,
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
from engine.data.policy import load_policy
from engine.db import create_db_engine, import_dataset_from_dir, init_db
from engine.scheduling import (
    ScheduledExam,
    SolverConfig,
    SolverStatus,
    export_timetable_artifacts,
    generate_exam_timetable,
    validate_timetable,
)


def _policy():
    params = {
        "exam_start_date": "2027-01-11",
        "exam_calendar_days": "5",
        "allowed_weekdays": "Monday-Friday",
        "slots_per_day": "2",
        "faculty_per_regular_room": "1",
        "ta_students_per_assistant": "20",
        "min_departments_per_regular_room": "2",
        "adjacency": "horizontal_and_vertical",
        "ta_max_workload_difference": "1",
        "min_reserve_faculty_per_active_slot": "0",
        "max_reserve_faculty_per_active_slot": "3",
        "faculty_per_sick_room": "1",
        "ta_per_sick_room": "0",
        "sick_room_duty_counts_as_regular": "1",
        "reserve_base": "SICK",
        "ground_floor_number": "0",
    }
    return load_policy(pd.DataFrame([{"parameter": k, "value": v} for k, v in params.items()]))


def _build_synthetic_problem(
    *,
    students: dict[str, StudentSpec],
    subjects: dict[str, SubjectSpec],
    registrations: tuple[tuple[str, str], ...],
    slots: dict[str, SlotSpec],
    calendar_days: dict[dt.date, bool] | None = None,
) -> OptimizationProblem:
    policy = _policy()
    if calendar_days is None:
        calendar_days = {s.date: True for s in slots.values()}
    exam_days = tuple(sorted(d for d, active in calendar_days.items() if active))

    rooms = [
        RoomSpec("R101", "A", 0, 20, 4, 5, True, "regular", 1, 1),
        RoomSpec("SICK", "A", 0, 4, 2, 2, True, "sick", 0, 0),
    ]
    seats = [SeatSpec("R101", f"1-{i}", 1, i) for i in range(1, 21)] + [
        SeatSpec("SICK", f"1-{i}", 1, i) for i in range(1, 5)
    ]
    room_avail = [
        (r.room_id, sid, True) for r in rooms for sid in slots
    ]
    personnel = [
        PersonnelSpec("F1", "Professor", "CSE", False, 1, 0, False),
        PersonnelSpec("F2", "Professor", "ME", False, 1, 0, False),
        PersonnelSpec("TA1", "Teaching Assistant", "CSE", False, None, 0, True),
    ]
    pa = [(p.person_id, sid, True) for p in personnel for sid in slots]

    conflicts = build_conflict_model(students, subjects, registrations)
    seating = build_seating_model(rooms, seats, room_avail, slots, students, policy)
    staffing = build_staffing_model(personnel, pa, (), slots, policy)
    eligibility = build_eligibility_model(
        subjects=subjects,
        slots=slots,
        seating=seating,
        staffing=staffing,
    )
    constraints = build_constraint_registry(policy)
    feasibility = run_feasibility_analysis(
        students=students,
        subjects=subjects,
        registrations=registrations,
        slots=slots,
        conflicts=conflicts,
        seating=seating,
        staffing=staffing,
        eligibility=eligibility,
    )
    return OptimizationProblem(
        students=students,
        departments=tuple(sorted({s.department for s in students.values()})),
        cohorts=tuple(sorted({(s.department, s.semester) for s in students.values()})),
        subjects=subjects,
        registrations=registrations,
        calendar_days=calendar_days,
        exam_days=exam_days,
        slots=slots,
        policy=policy,
        conflicts=conflicts,
        seating=seating,
        staffing=staffing,
        eligibility=eligibility,
        constraints=constraints,
        feasibility=feasibility,
        metadata={"dataset_version": "synthetic"},
    )


def test_basic_single_and_non_conflicting_exams_including_same_department() -> None:
    students = {
        "S1": StudentSpec("S1", "CSE", 1, False),
        "S2": StudentSpec("S2", "CSE", 3, False),
    }
    # Two exams from the SAME department (CSE) with NO shared students
    subjects = {
        "CS101": SubjectSpec("CS101", "CSE", 1, "Intro CS", 180),
        "CS301": SubjectSpec("CS301", "CSE", 3, "Systems", 180),
    }
    slots = {
        "T01": SlotSpec("T01", dt.date(2027, 1, 11), dt.time(9, 0), dt.time(12, 0), 180),
    }
    problem = _build_synthetic_problem(
        students=students,
        subjects=subjects,
        registrations=(("S1", "CS101"), ("S2", "CS301")),
        slots=slots,
    )
    res = generate_exam_timetable(problem)
    assert res.is_successful is True
    assert res.status == SolverStatus.OPTIMAL
    assert res.exam_to_slot == {"CS101": "T01", "CS301": "T01"}
    assert res.validation.is_valid is True


def test_cross_department_overlap_prevented_and_duration_eligibility_respected() -> None:
    students = {"S1": StudentSpec("S1", "CSE", 1, False)}
    # Different departments, but S1 takes both! Also E_LONG only fits T03 (240 min).
    subjects = {
        "CS101": SubjectSpec("CS101", "CSE", 1, "CS", 180),
        "ME101": SubjectSpec("ME101", "ME", 1, "Mech", 240),
    }
    slots = {
        "T01": SlotSpec("T01", dt.date(2027, 1, 11), dt.time(9, 0), dt.time(12, 0), 180),
        "T03": SlotSpec("T03", dt.date(2027, 1, 12), dt.time(9, 0), dt.time(13, 0), 240),
    }
    problem = _build_synthetic_problem(
        students=students,
        subjects=subjects,
        registrations=(("S1", "CS101"), ("S1", "ME101")),
        slots=slots,
    )
    res = generate_exam_timetable(problem)
    assert res.is_successful is True
    assert res.status == SolverStatus.OPTIMAL
    assert res.exam_to_slot["ME101"] == "T03"
    assert res.exam_to_slot["CS101"] == "T01"
    assert res.validation.student_conflicts == []


def test_preparation_gap_optimization_prefers_wider_spacing() -> None:
    students = {"S1": StudentSpec("S1", "CSE", 1, False)}
    subjects = {
        "E1": SubjectSpec("E1", "CSE", 1, "Exam 1", 180),
        "E2": SubjectSpec("E2", "CSE", 1, "Exam 2", 180),
    }
    # Deliberately misordered slot IDs ('Z_SLOT' is earlier than 'A_SLOT') to verify chronological ordering
    slots = {
        "Z_MON_AM": SlotSpec("Z_MON_AM", dt.date(2027, 1, 11), dt.time(9, 0), dt.time(12, 0), 180),
        "M_MON_PM": SlotSpec("M_MON_PM", dt.date(2027, 1, 11), dt.time(14, 0), dt.time(17, 0), 180),
        "A_WED_AM": SlotSpec("A_WED_AM", dt.date(2027, 1, 13), dt.time(9, 0), dt.time(12, 0), 180),
    }
    problem = _build_synthetic_problem(
        students=students,
        subjects=subjects,
        registrations=(("S1", "E1"), ("S1", "E2")),
        slots=slots,
    )
    res = generate_exam_timetable(problem)
    assert res.is_successful is True
    assert res.status == SolverStatus.OPTIMAL
    chosen_slots = set(res.exam_to_slot.values())
    # Optimal spacing chooses Monday morning and Wednesday morning (2700 min gap, not 120 min)
    assert chosen_slots == {"Z_MON_AM", "A_WED_AM"}
    assert res.gap_statistics.min_gap_minutes == 2700
    assert res.gap_statistics.same_day_consecutive_pairs == 0


def test_infeasibility_cases_clique_and_no_eligible_slots() -> None:
    students = {"S1": StudentSpec("S1", "CSE", 1, False)}
    subjects = {
        "E1": SubjectSpec("E1", "CSE", 1, "E1", 180),
        "E2": SubjectSpec("E2", "CSE", 1, "E2", 180),
        "E3": SubjectSpec("E3", "CSE", 1, "E3", 180),
    }
    slots = {
        "T01": SlotSpec("T01", dt.date(2027, 1, 11), dt.time(9, 0), dt.time(12, 0), 180),
        "T02": SlotSpec("T02", dt.date(2027, 1, 11), dt.time(14, 0), dt.time(17, 0), 180),
    }
    # 3 mutually conflicting exams in 2 slots -> INFEASIBLE
    p_clique = _build_synthetic_problem(
        students=students,
        subjects=subjects,
        registrations=(("S1", "E1"), ("S1", "E2"), ("S1", "E3")),
        slots=slots,
    )
    res_clique = generate_exam_timetable(p_clique)
    assert res_clique.is_successful is False
    assert res_clique.status == SolverStatus.INFEASIBLE
    assert res_clique.exam_schedule == ()
    assert res_clique.diagnostics.infeasibility_reasons

    # Exam longer than all slots -> INFEASIBLE
    p_no_slot = _build_synthetic_problem(
        students=students,
        subjects={"E_LONG": SubjectSpec("E_LONG", "CSE", 1, "Long", 300)},
        registrations=(("S1", "E_LONG"),),
        slots=slots,
    )
    res_no_slot = generate_exam_timetable(p_no_slot)
    assert res_no_slot.is_successful is False
    assert res_no_slot.status == SolverStatus.INFEASIBLE


def test_independent_validator_catches_all_invalid_timetable_cases() -> None:
    students = {"S1": StudentSpec("S1", "CSE", 1, False)}
    subjects = {
        "E1": SubjectSpec("E1", "CSE", 1, "Course 1", 180),
        "E2": SubjectSpec("E2", "CSE", 1, "Course 2", 240),
    }
    slots = {
        "T01": SlotSpec("T01", dt.date(2027, 1, 11), dt.time(9, 0), dt.time(12, 0), 180),
        "T02": SlotSpec("T02", dt.date(2027, 1, 12), dt.time(9, 0), dt.time(13, 0), 240),
    }
    problem = _build_synthetic_problem(
        students=students,
        subjects=subjects,
        registrations=(("S1", "E1"), ("S1", "E2")),
        slots=slots,
    )

    # 1. Duplicate E1, missing E2, invalid slot, student overlap, wrong metadata
    bad_schedule = (
        ScheduledExam(
            "E1", "E1", "Wrong Name", "CSE", 1, 180,
            dt.date(2027, 1, 11), "T01", dt.time(9, 0), dt.time(12, 0), 1,
        ),
        ScheduledExam(
            "E1", "E1", "Course 1", "CSE", 1, 180,
            dt.date(2027, 1, 11), "T01", dt.time(9, 0), dt.time(12, 0), 1,
        ),
    )
    report1 = validate_timetable(problem, bad_schedule)
    assert report1.is_valid is False
    assert report1.duplicate_exams == ("E1",)
    assert report1.missing_exams == ("E2",)
    assert len(report1.metadata_errors) >= 1

    # 2. Student overlap + ineligible slot (E2 duration 240 placed in T01 duration 180)
    overlap_schedule = (
        ScheduledExam(
            "E1", "E1", "Course 1", "CSE", 1, 180,
            dt.date(2027, 1, 11), "T01", dt.time(9, 0), dt.time(12, 0), 1,
        ),
        ScheduledExam(
            "E2", "E2", "Course 2", "CSE", 1, 240,
            dt.date(2027, 1, 11), "T01", dt.time(9, 0), dt.time(12, 0), 1,
        ),
    )
    report2 = validate_timetable(problem, overlap_schedule)
    assert report2.is_valid is False
    assert ("E2", "T01") in report2.ineligible_slots
    assert len(report2.student_conflicts) == 1

    # 3. Unknown slot ID
    unknown_slot_schedule = (
        ScheduledExam(
            "E1", "E1", "Course 1", "CSE", 1, 180,
            dt.date(2027, 1, 11), "BAD_SLOT", dt.time(9, 0), dt.time(12, 0), 1,
        ),
        ScheduledExam(
            "E2", "E2", "Course 2", "CSE", 1, 240,
            dt.date(2027, 1, 12), "T02", dt.time(9, 0), dt.time(13, 0), 1,
        ),
    )
    report3 = validate_timetable(problem, unknown_slot_schedule)
    assert report3.is_valid is False
    assert report3.invalid_slots == (("E1", "BAD_SLOT"),)


def test_v4_timetable_generation_and_exports(tmp_path: Path) -> None:
    if not Path("engine/data/raw/v4").exists():
        pytest.skip("V4 raw dataset directory is not present locally.")

    db_url = f"sqlite:///{(tmp_path / 'v4_phase5.db').as_posix()}"
    engine = create_db_engine(db_url)
    init_db(engine=engine)
    import_dataset_from_dir(engine=engine)

    problem = build_optimization_problem(engine=engine, dataset_version="v4")
    result = generate_exam_timetable(
        problem,
        SolverConfig(max_time_seconds=8.0, num_search_workers=4, random_seed=42),
    )

    assert result.is_successful is True
    assert result.status in {SolverStatus.OPTIMAL, SolverStatus.FEASIBLE}
    assert result.validation.is_valid is True
    assert result.validation.student_conflicts == []
    assert len(result.exam_schedule) == 161
    assert result.gap_statistics.min_gap_minutes is not None
    assert result.gap_statistics.min_gap_minutes >= 1260

    exported = export_timetable_artifacts(result, output_dir=tmp_path / "outputs")
    assert exported["csv"].exists()
    assert exported["json"].exists()

    with exported["csv"].open("r", encoding="utf-8", newline="") as fh:
        rows = list(csv.DictReader(fh))
    assert len(rows) == 161

    parsed_json = json.loads(exported["json"].read_text(encoding="utf-8"))
    assert parsed_json["is_successful"] is True
    assert parsed_json["summary_statistics"]["scheduled_exams"] == 161
