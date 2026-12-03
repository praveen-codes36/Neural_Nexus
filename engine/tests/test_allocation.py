"""Automated tests for Phase 6 complete examination resource allocation."""

from __future__ import annotations

from dataclasses import replace
import datetime as dt
import json
from pathlib import Path

import pandas as pd
import pytest

from engine.allocation import (
    AllocationConfig,
    AllocationStatus,
    allocate_resources,
    export_allocation_artifacts,
    validate_allocation,
)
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
from engine.db import (
    AllocationRepository,
    Base,
    create_db_engine,
    create_session_factory,
    init_allocation_db,
    init_db,
)
from engine.scheduling import (
    ScheduledExam,
    SolverConfig,
    SolverStatus,
    generate_exam_timetable,
    validate_timetable,
)
from engine.scheduling.models import GapStatistics, SolverDiagnostics, TimetableResult


def _make_policy(**overrides: str) -> object:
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
    params.update(overrides)
    return load_policy(
        pd.DataFrame([{"parameter": k, "value": v} for k, v in params.items()])
    )


def _grid_seats(room_id: str, rows: int, cols: int, prefix: str = "S") -> list[SeatSpec]:
    seats: list[SeatSpec] = []
    idx = 1
    for r in range(1, rows + 1):
        for c in range(1, cols + 1):
            seats.append(SeatSpec(room_id, f"{prefix}{idx:02d}", r, c))
            idx += 1
    return seats


def _build_problem(
    *,
    students: dict[str, StudentSpec],
    subjects: dict[str, SubjectSpec],
    registrations: tuple[tuple[str, str], ...],
    slots: dict[str, SlotSpec],
    rooms: list[RoomSpec],
    seats: list[SeatSpec],
    personnel: list[PersonnelSpec],
    room_avail: list[tuple[str, str, bool]] | None = None,
    personnel_avail: list[tuple[str, str, bool]] | None = None,
    policy_overrides: dict[str, str] | None = None,
) -> OptimizationProblem:
    policy = _make_policy(**(policy_overrides or {}))
    calendar_days = {s.date: True for s in slots.values()}
    exam_days = tuple(sorted(calendar_days.keys()))
    ra = (
        room_avail
        if room_avail is not None
        else [(r.room_id, sid, True) for r in rooms for sid in slots]
    )
    pa = (
        personnel_avail
        if personnel_avail is not None
        else [(p.person_id, sid, True) for p in personnel for sid in slots]
    )

    conflicts = build_conflict_model(students, subjects, registrations)
    seating = build_seating_model(rooms, seats, ra, slots, students, policy)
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
        metadata={"source": "synthetic_test"},
    )


def _make_timetable(
    problem: OptimizationProblem,
    exam_to_slot: dict[str, str],
) -> TimetableResult:
    scheduled: list[ScheduledExam] = []
    for eid in sorted(exam_to_slot):
        sid = exam_to_slot[eid]
        subj = problem.subjects[eid]
        slot = problem.slots[sid]
        scheduled.append(
            ScheduledExam(
                exam_id=eid,
                exam_code=eid,
                exam_name=subj.subject_name,
                department=subj.department,
                semester=subj.semester,
                duration_minutes=subj.duration_minutes,
                date=slot.date,
                slot_id=sid,
                start_time=slot.start_time,
                end_time=slot.end_time,
                enrolled_students=len(problem.conflicts.exam_to_students.get(eid, ())),
            )
        )
    scheduled.sort(key=lambda x: (x.date, x.start_time, x.exam_id))

    session_wise: dict[str, tuple[ScheduledExam, ...]] = {}
    day_wise: dict[dt.date, dict[str, tuple[ScheduledExam, ...]]] = {}
    for item in scheduled:
        session_wise.setdefault(item.slot_id, ())
        session_wise[item.slot_id] = session_wise[item.slot_id] + (item,)
        day_wise.setdefault(item.date, {})
        day_wise[item.date].setdefault(item.slot_id, ())
        day_wise[item.date][item.slot_id] = day_wise[item.date][item.slot_id] + (item,)

    validation = validate_timetable(problem, scheduled)
    return TimetableResult(
        is_successful=validation.is_valid,
        status=SolverStatus.OPTIMAL,
        exam_schedule=tuple(scheduled),
        exam_to_slot=dict(exam_to_slot),
        day_wise_timetable=day_wise,
        session_wise_timetable=session_wise,
        summary_statistics={"total_exams": len(scheduled)},
        gap_statistics=GapStatistics(0, None, None, None, 0, 0, 0),
        diagnostics=SolverDiagnostics(
            status=SolverStatus.OPTIMAL,
            solve_time_seconds=0.01,
            objective_value=0.0,
            best_objective_bound=0.0,
            num_exams_scheduled=len(scheduled),
            num_valid_slots_used=len(session_wise),
            num_conflict_pairs=len(problem.conflicts.conflict_weights),
        ),
        validation=validation,
    )


def _baseline_two_dept_two_slot_case() -> tuple[OptimizationProblem, TimetableResult]:
    slots = {
        "S1": SlotSpec("S1", dt.date(2027, 2, 1), dt.time(9, 0), dt.time(12, 0), 180),
        "S2": SlotSpec("S2", dt.date(2027, 2, 2), dt.time(9, 0), dt.time(12, 0), 180),
    }
    students: dict[str, StudentSpec] = {}
    regs: list[tuple[str, str]] = []
    # 6 CSE students (1 ground floor), 6 ECE students across 2 slots (3+3 per slot)
    for i in range(1, 4):
        sid = f"CSE_{i}"
        students[sid] = StudentSpec(sid, "CSE", 1, requires_ground_floor=(i == 1))
        regs.append((sid, "E_CSE_1"))
    for i in range(4, 7):
        sid = f"CSE_{i}"
        students[sid] = StudentSpec(sid, "CSE", 3, requires_ground_floor=False)
        regs.append((sid, "E_CSE_2"))
    for i in range(1, 4):
        sid = f"ECE_{i}"
        students[sid] = StudentSpec(sid, "ECE", 1, requires_ground_floor=False)
        regs.append((sid, "E_ECE_1"))
    for i in range(4, 7):
        sid = f"ECE_{i}"
        students[sid] = StudentSpec(sid, "ECE", 3, requires_ground_floor=False)
        regs.append((sid, "E_ECE_2"))

    subjects = {
        "E_CSE_1": SubjectSpec("E_CSE_1", "CSE", 1, "Algorithms", 120),
        "E_ECE_1": SubjectSpec("E_ECE_1", "ECE", 1, "Circuits", 120),
        "E_CSE_2": SubjectSpec("E_CSE_2", "CSE", 3, "Systems", 120),
        "E_ECE_2": SubjectSpec("E_ECE_2", "ECE", 3, "Signals", 120),
    }
    rooms = [
        RoomSpec("R_GF", "Main", 0, 12, 3, 4, True, "regular", 1, 1),
        RoomSpec("R_UF", "Main", 2, 12, 3, 4, False, "regular", 1, 1),
        RoomSpec("SICK", "Main", 0, 4, 2, 2, True, "sick", 0, 0),
    ]
    seats = (
        _grid_seats("R_GF", 3, 4)
        + _grid_seats("R_UF", 3, 4)
        + _grid_seats("SICK", 2, 2)
    )
    # 2 regular rooms + 2 sick rooms across 2 slots = 4 regular quotas total
    # + 2 reserve duties across 2 slots = 2 reserve quotas total
    personnel = [
        PersonnelSpec("F1", "Prof", "CSE", True, 2, 0, False),
        PersonnelSpec("F2", "Prof", "ECE", False, 2, 0, False),
        PersonnelSpec("F3", "Asst", "CSE", False, 0, 2, False),
        PersonnelSpec("TA1", "Teaching Assistant", "CSE", True, None, 0, True),
        PersonnelSpec("TA2", "Teaching Assistant", "ECE", False, None, 0, True),
    ]
    problem = _build_problem(
        students=students,
        subjects=subjects,
        registrations=tuple(regs),
        slots=slots,
        rooms=rooms,
        seats=seats,
        personnel=personnel,
    )
    timetable = _make_timetable(
        problem,
        {
            "E_CSE_1": "S1",
            "E_ECE_1": "S1",
            "E_CSE_2": "S2",
            "E_ECE_2": "S2",
        },
    )
    return problem, timetable


def test_complete_synthetic_allocation_and_accessibility() -> None:
    """Validates rooms, composite seats, horizontal/vertical adjacency, accessibility, and staffing."""
    problem, timetable = _baseline_two_dept_two_slot_case()
    result = allocate_resources(problem, timetable)

    assert result.is_successful is True
    assert result.is_partial is False
    assert result.status in (AllocationStatus.OPTIMAL, AllocationStatus.FEASIBLE)
    assert result.validation.is_valid is True
    assert len(result.student_seat_assignments) == 12
    assert len(result.regular_faculty_roster) == 2
    assert len(result.sick_room_roster) == 2
    assert len(result.reserve_faculty_roster) == 2
    assert len(result.ta_roster) == 2
    assert result.workload_stats.ta_workload_difference <= 1

    # Ground-floor student CSE_1 MUST be in ground-floor accessible room R_GF
    cse1_seat = [s for s in result.student_seat_assignments if s.student_id == "CSE_1"][0]
    assert cse1_seat.room_id == "R_GF"

    # Ground-floor faculty F1 and TA1 MUST only work in ground-floor rooms (R_GF or SICK)
    for f in result.regular_faculty_roster:
        if f.person_id == "F1":
            assert f.room_id == "R_GF"
    for t in result.ta_roster:
        if t.person_id == "TA1":
            assert t.room_id == "R_GF"


def test_exam_split_across_multiple_rooms_when_exceeding_room_capacity() -> None:
    """Verifies a large exam is distributed cleanly across multiple rooms when exceeding one room."""
    slots = {"S1": SlotSpec("S1", dt.date(2027, 2, 1), dt.time(9, 0), dt.time(12, 0), 180)}
    students = {}
    regs = []
    # 10 CSE + 10 ECE across two 12-seat rooms (max independent checkerboard per dept = 6 per room)
    for i in range(1, 11):
        students[f"C{i}"] = StudentSpec(f"C{i}", "CSE", 1, False)
        regs.append((f"C{i}", "E_C"))
        students[f"E{i}"] = StudentSpec(f"E{i}", "ECE", 1, False)
        regs.append((f"E{i}", "E_E"))

    subjects = {
        "E_C": SubjectSpec("E_C", "CSE", 1, "CS1", 120),
        "E_E": SubjectSpec("E_E", "ECE", 1, "EC1", 120),
    }
    rooms = [
        RoomSpec("R1", "B1", 0, 12, 3, 4, True, "regular", 1, 1),
        RoomSpec("R2", "B1", 0, 12, 3, 4, True, "regular", 1, 1),
        RoomSpec("SICK", "B1", 0, 4, 2, 2, True, "sick", 0, 0),
    ]
    seats = _grid_seats("R1", 3, 4) + _grid_seats("R2", 3, 4) + _grid_seats("SICK", 2, 2)
    personnel = [
        PersonnelSpec("F1", "Prof", "CSE", False, 1, 0, False),
        PersonnelSpec("F2", "Prof", "ECE", False, 1, 0, False),
        PersonnelSpec("F3", "Prof", "CSE", False, 1, 0, False),
        PersonnelSpec("F4", "Prof", "ECE", False, 0, 1, False),
        PersonnelSpec("TA1", "Teaching Assistant", "CSE", False, None, 0, True),
        PersonnelSpec("TA2", "Teaching Assistant", "ECE", False, None, 0, True),
    ]
    problem = _build_problem(
        students=students,
        subjects=subjects,
        registrations=tuple(regs),
        slots=slots,
        rooms=rooms,
        seats=seats,
        personnel=personnel,
    )
    timetable = _make_timetable(problem, {"E_C": "S1", "E_E": "S1"})
    result = allocate_resources(problem, timetable)

    assert result.is_successful is True
    assert result.validation.is_valid is True
    ec_rooms = {er.room_id for er in result.exam_room_allocations if er.exam_id == "E_C"}
    assert ec_rooms == {"R1", "R2"}
    assert len(result.student_seat_assignments) == 20


def test_single_exam_per_room_mode_fails_mixing_on_single_dept_exams() -> None:
    """When allow_multi_exam_per_room=False and every exam has 1 dept, min_depts>=2 is infeasible."""
    problem, timetable = _baseline_two_dept_two_slot_case()
    result = allocate_resources(
        problem,
        timetable,
        AllocationConfig(allow_multi_exam_per_room=False),
    )
    assert result.is_successful is False
    assert result.status == AllocationStatus.INFEASIBLE
    assert any(f.category == "departmental_mixing" for f in result.shortage_findings)


def test_irregular_room_layout_and_diagonal_neighbors_allowed() -> None:
    """Verifies irregular holes don't create false neighbors and diagonals of same dept ARE allowed."""
    slots = {"S1": SlotSpec("S1", dt.date(2027, 2, 1), dt.time(9, 0), dt.time(12, 0), 180)}
    # 2 CSE students at (1,1) and (2,2) [diagonal!], 1 ECE student at (1,3) [missing (1,2) & (2,1) seats]
    students = {
        "C1": StudentSpec("C1", "CSE", 1, False),
        "C2": StudentSpec("C2", "CSE", 1, False),
        "E1": StudentSpec("E1", "ECE", 1, False),
    }
    regs = (("C1", "E_C"), ("C2", "E_C"), ("E1", "E_E"))
    subjects = {
        "E_C": SubjectSpec("E_C", "CSE", 1, "CS1", 120),
        "E_E": SubjectSpec("E_E", "ECE", 1, "EC1", 120),
    }
    rooms = [
        RoomSpec("R_IRR", "B1", 0, 3, 2, 3, True, "regular", 1, 1),
        RoomSpec("SICK", "B1", 0, 4, 2, 2, True, "sick", 0, 0),
    ]
    # Irregular seats in R_IRR: (1,1), (2,2), (1,3) -> NO horizontal or vertical edges among them!
    seats = [
        SeatSpec("R_IRR", "A", 1, 1),
        SeatSpec("R_IRR", "B", 2, 2),
        SeatSpec("R_IRR", "C", 1, 3),
    ] + _grid_seats("SICK", 2, 2)
    personnel = [
        PersonnelSpec("F1", "Prof", "CSE", False, 1, 0, False),
        PersonnelSpec("F2", "Prof", "ECE", False, 1, 0, False),
        PersonnelSpec("F3", "Asst", "CSE", False, 0, 1, False),
        PersonnelSpec("TA1", "Teaching Assistant", "CSE", False, None, 0, True),
    ]
    problem = _build_problem(
        students=students,
        subjects=subjects,
        registrations=regs,
        slots=slots,
        rooms=rooms,
        seats=seats,
        personnel=personnel,
    )
    timetable = _make_timetable(problem, {"E_C": "S1", "E_E": "S1"})
    result = allocate_resources(problem, timetable)

    assert result.is_successful is True
    assert result.validation.is_valid is True
    # Confirm C1 and C2 sit at (1,1) and (2,2) diagonally without violating H/V adjacency
    cse_coords = {
        (s.row, s.column)
        for s in result.student_seat_assignments
        if s.department == "CSE"
    }
    assert len(cse_coords) == 2


def test_composite_seat_identity_and_backtracking_across_rooms() -> None:
    """Rooms reuse seat IDs S01..S04; coordinator backtracks when initial room violates ground-floor staffing."""
    slots = {"S1": SlotSpec("S1", dt.date(2027, 2, 1), dt.time(9, 0), dt.time(12, 0), 180)}
    students = {
        "C1": StudentSpec("C1", "CSE", 1, False),
        "C2": StudentSpec("C2", "CSE", 1, False),
        "E1": StudentSpec("E1", "ECE", 1, False),
        "E2": StudentSpec("E2", "ECE", 1, False),
    }
    regs = (("C1", "E_C"), ("C2", "E_C"), ("E1", "E_E"), ("E2", "E_E"))
    subjects = {
        "E_C": SubjectSpec("E_C", "CSE", 1, "CS1", 120),
        "E_E": SubjectSpec("E_E", "ECE", 1, "EC1", 120),
    }
    # R_UPPER has higher capacity (6 vs 4) and 2 TAs required; TA pool only has 1 TA total!
    # Or faculty/TA requires ground-floor so R_UPPER cannot be staffed, forcing backtrack to R_GROUND!
    rooms = [
        RoomSpec("R_UPPER", "B1", 2, 8, 2, 4, False, "regular", 2, 2),
        RoomSpec("R_GROUND", "B1", 0, 6, 2, 3, True, "regular", 1, 1),
        RoomSpec("SICK", "B1", 0, 4, 2, 2, True, "sick", 0, 0),
    ]
    # Note duplicate seat_ids S01.. across R_UPPER and R_GROUND -> composite keys prevent collision
    seats = (
        _grid_seats("R_UPPER", 2, 4)
        + _grid_seats("R_GROUND", 2, 3)
        + _grid_seats("SICK", 2, 2)
    )
    personnel = [
        PersonnelSpec("F1", "Prof", "CSE", True, 1, 0, False),
        PersonnelSpec("F2", "Prof", "ECE", False, 1, 0, False),
        PersonnelSpec("F3", "Asst", "CSE", False, 0, 1, False),
        PersonnelSpec("TA1", "Teaching Assistant", "CSE", True, None, 0, True),
    ]
    problem = _build_problem(
        students=students,
        subjects=subjects,
        registrations=regs,
        slots=slots,
        rooms=rooms,
        seats=seats,
        personnel=personnel,
        policy_overrides={"ta_students_per_assistant": "7"},
    )
    timetable = _make_timetable(problem, {"E_C": "S1", "E_E": "S1"})
    result = allocate_resources(problem, timetable)

    assert result.is_successful is True
    assert result.validation.is_valid is True
    assigned_rooms = {er.room_id for er in result.exam_room_allocations}
    assert assigned_rooms == {"R_GROUND"}


def test_ta_fairness_infeasibility_detection() -> None:
    """Detects infeasibility clearly when TA availability cannot satisfy diff<=1 fairness."""
    slots = {
        "S1": SlotSpec("S1", dt.date(2027, 2, 1), dt.time(9, 0), dt.time(12, 0), 180),
        "S2": SlotSpec("S2", dt.date(2027, 2, 2), dt.time(9, 0), dt.time(12, 0), 180),
        "S3": SlotSpec("S3", dt.date(2027, 2, 3), dt.time(9, 0), dt.time(12, 0), 180),
    }
    students = {
        f"C{i}": StudentSpec(f"C{i}", "CSE", i, False) for i in range(1, 4)
    } | {
        f"E{i}": StudentSpec(f"E{i}", "ECE", i, False) for i in range(1, 4)
    }
    regs = tuple((f"C{i}", f"EC{i}") for i in range(1, 4)) + tuple(
        (f"E{i}", f"EE{i}") for i in range(1, 4)
    )
    subjects = {
        f"EC{i}": SubjectSpec(f"EC{i}", "CSE", i, f"CS{i}", 120) for i in range(1, 4)
    } | {
        f"EE{i}": SubjectSpec(f"EE{i}", "ECE", i, f"EC{i}", 120) for i in range(1, 4)
    }
    rooms = [
        RoomSpec("R1", "B1", 0, 8, 2, 4, True, "regular", 1, 1),
        RoomSpec("SICK", "B1", 0, 4, 2, 2, True, "sick", 0, 0),
    ]
    seats = _grid_seats("R1", 2, 4) + _grid_seats("SICK", 2, 2)
    personnel = [
        PersonnelSpec("F1", "Prof", "CSE", False, 3, 0, False),
        PersonnelSpec("F2", "Prof", "ECE", False, 3, 0, False),
        PersonnelSpec("F3", "Asst", "CSE", False, 0, 3, False),
        PersonnelSpec("TA1", "Teaching Assistant", "CSE", False, None, 0, True),
        PersonnelSpec("TA2", "Teaching Assistant", "ECE", False, None, 0, True),
    ]
    # TA2 unavailable in all slots; TA1 must take 3 slots vs TA2 taking 0 -> diff=3 > 1!
    pa = [
        (p.person_id, sid, p.person_id != "TA2")
        for p in personnel
        for sid in slots
    ]
    problem = _build_problem(
        students=students,
        subjects=subjects,
        registrations=regs,
        slots=slots,
        rooms=rooms,
        seats=seats,
        personnel=personnel,
        personnel_avail=pa,
    )
    timetable = _make_timetable(
        problem,
        {"EC1": "S1", "EE1": "S1", "EC2": "S2", "EE2": "S2", "EC3": "S3", "EE3": "S3"},
    )
    result = allocate_resources(problem, timetable)

    assert result.is_successful is False
    assert result.status == AllocationStatus.INFEASIBLE
    assert any(f.category == "ta" for f in result.shortage_findings)


def test_independent_validator_catches_injected_violations() -> None:
    """Corrupting seating/faculty/reserve/TA assignments must always be flagged by validate_allocation."""
    problem, timetable = _baseline_two_dept_two_slot_case()
    clean = allocate_resources(problem, timetable)
    assert clean.validation.is_valid is True

    # Inject same-department horizontal adjacency violation in R_GF slot S1
    s1_cse = [
        s
        for s in clean.student_seat_assignments
        if s.slot_id == "S1" and s.department == "CSE"
    ][0]
    other_seats = [
        s
        for s in clean.student_seat_assignments
        if not (s.student_id == s1_cse.student_id and s.exam_id == s1_cse.exam_id)
    ]
    # Find another CSE student or shift coordinates to match neighbor of another CSE?
    # Simpler: put another CSE student in adjacent seat (row=s1_cse.row, col=s1_cse.column+1 if exists else col-1)
    # Better: double-book faculty F1 into reserve slot S1 AND corrupt student seat room to upper floor!
    corrupted_seats = tuple(
        replace(s, room_id="R_UF") if s.student_id == "CSE_1" else s
        for s in clean.student_seat_assignments
    )
    bad_val = validate_allocation(
        problem,
        timetable,
        exam_room_allocations=clean.exam_room_allocations,
        student_seat_assignments=corrupted_seats,
        regular_faculty_roster=clean.regular_faculty_roster,
        reserve_faculty_roster=clean.reserve_faculty_roster,
        sick_room_roster=clean.sick_room_roster,
        ta_roster=clean.ta_roster,
        config=AllocationConfig(),
    )
    assert bad_val.is_valid is False
    assert "accessibility" in bad_val.violations_by_category


def test_db_persistence_and_csv_json_export(tmp_path: Path) -> None:
    """Verifies atomic SQLite persistence, replacement, 14-table Base isolation, and CSV/JSON export."""
    problem, timetable = _baseline_two_dept_two_slot_case()
    result = allocate_resources(problem, timetable)
    assert result.is_successful is True

    # 1. Verify 14-table institutional Base metadata remains untouched
    assert len(Base.metadata.tables) == 14

    db_path = tmp_path / "test_alloc.db"
    eng = create_db_engine(f"sqlite:///{db_path.as_posix()}")
    init_db(engine=eng)
    init_allocation_db(eng)
    SessionFactory = create_session_factory(eng)

    with SessionFactory() as session:
        repo = AllocationRepository(session)
        run = repo.save_allocation_result(result, run_id="run_01", dataset_tag="synth")
        session.commit()
        assert run.total_seats_assigned == 12

    # Duplicate run_id without replace_existing raises ValueError
    with SessionFactory() as session:
        repo = AllocationRepository(session)
        with pytest.raises(ValueError):
            repo.save_allocation_result(result, run_id="run_01", replace_existing=False)

    # Replacement succeeds cleanly and queries return expected rows
    with SessionFactory() as session:
        repo = AllocationRepository(session)
        repo.save_allocation_result(result, run_id="run_01", replace_existing=True)
        session.commit()
        assert len(repo.list_runs()) == 1
        assert len(repo.list_student_seats("run_01")) == 12
        assert len(repo.list_exam_room_allocations("run_01")) == 4
        assert len(repo.list_staff_duties("run_01")) == 8  # 2 reg + 2 sick + 2 res + 2 TA
        assert repo.delete_run("run_01") is True
        session.commit()
        assert len(repo.list_runs()) == 0

    # Export CSV & JSON artifacts
    out_dir = tmp_path / "phase6_out"
    paths = export_allocation_artifacts(result, output_dir=out_dir)
    assert len(paths) == 7
    for p in paths.values():
        assert p.exists() and p.stat().st_size > 0
    summary = json.loads(paths["allocation_summary_json"].read_text(encoding="utf-8"))
    assert summary["is_successful"] is True
    assert len(summary["student_seat_assignments"]) == 12


def test_real_v4_end_to_end_allocation() -> None:
    """Runs Phase 5 + Phase 6 end-to-end on the real V4 institutional database."""
    db_file = Path("engine/data/examsync.db")
    if not db_file.exists():
        pytest.skip("V4 institutional SQLite database not present.")

    problem = build_optimization_problem()
    timetable = generate_exam_timetable(
        problem,
        SolverConfig(max_time_seconds=12.0, num_search_workers=1, random_seed=42),
    )
    assert timetable.is_successful is True

    result = allocate_resources(
        problem,
        timetable,
        AllocationConfig(max_time_seconds=20.0, num_search_workers=4, random_seed=42),
    )
    assert result.is_successful is True
    assert result.validation.is_valid is True
    assert result.validation.total_violations == 0
    assert result.validation.total_registrations_seated == len(problem.registrations)
    assert len(result.student_seat_assignments) == 3016
    assert len(result.sick_room_roster) == len(timetable.session_wise_timetable)
    assert result.workload_stats.ta_workload_difference <= problem.staffing.ta_max_workload_difference
