"""Automated tests for Phase 4 conflict, seating, staffing, and problem builder."""

from __future__ import annotations

import datetime as dt
from pathlib import Path

import pandas as pd
import pytest

from engine.constraints import (
    ConstraintCategory,
    FeasibilityStatus,
    OptimizationProblem,
    PersonnelSpec,
    RoomSpec,
    SeatSpec,
    SlotSpec,
    StudentSpec,
    SubjectSpec,
    build_conflict_model,
    build_optimization_problem,
    build_seating_model,
    build_staffing_model,
    compute_room_required_tas,
)
from engine.data.policy import load_policy
from engine.db import create_db_engine, import_dataset_from_dir, init_db


def _make_policy(**overrides: str):
    base = {
        "exam_start_date": "2027-01-11",
        "exam_calendar_days": "2",
        "allowed_weekdays": "Monday-Friday",
        "slots_per_day": "2",
        "faculty_per_regular_room": "1",
        "ta_students_per_assistant": "20",
        "min_departments_per_regular_room": "2",
        "adjacency": "horizontal_and_vertical",
        "ta_max_workload_difference": "1",
        "min_reserve_faculty_per_active_slot": "1",
        "max_reserve_faculty_per_active_slot": "3",
        "faculty_per_sick_room": "1",
        "ta_per_sick_room": "0",
        "sick_room_duty_counts_as_regular": "1",
        "reserve_base": "SICK",
        "ground_floor_number": "0",
    }
    base.update(overrides)
    df = pd.DataFrame([{"parameter": k, "value": v} for k, v in base.items()])
    return load_policy(df)


def test_conflict_model_symmetry_no_self_loops_and_registration_driven() -> None:
    students = {
        "S1": StudentSpec("S1", "CSE", 1, False),
        "S2": StudentSpec("S2", "CSE", 1, False),
        "S3": StudentSpec("S3", "CSE", 3, False),
    }
    subjects = {
        "E1": SubjectSpec("E1", "CSE", 1, "Course 1", 180),
        "E2": SubjectSpec("E2", "CSE", 1, "Course 2", 180),
        "E3": SubjectSpec("E3", "CSE", 1, "Course 3", 180),
    }
    # S1 takes E1 and E2; S2 takes E1 only; S3 takes E3 only (same dept as E1/E2, no shared student)
    regs = [("S1", "E1"), ("S1", "E2"), ("S2", "E1"), ("S3", "E3")]
    model = build_conflict_model(students, subjects, regs)

    assert model.exam_conflicts["E1"] == {"E2"}
    assert model.exam_conflicts["E2"] == {"E1"}
    assert model.exam_conflicts["E3"] == set()
    assert model.conflict_weights == {("E1", "E2"): 1}
    for eid, nbrs in model.exam_conflicts.items():
        assert eid not in nbrs


def test_seating_adjacency_boundaries_diagonals_and_accessibility() -> None:
    policy = _make_policy(ta_students_per_assistant="10", ta_per_sick_room="1")
    rooms = [
        RoomSpec("R101", "A", 0, 4, 2, 2, True, "regular", compute_room_required_tas(4, "regular", policy), 1),
        RoomSpec("R201", "A", 1, 25, 5, 5, False, "regular", compute_room_required_tas(25, "regular", policy), 2),
        RoomSpec("SICK", "A", 0, 2, 1, 2, True, "sick", compute_room_required_tas(2, "sick", policy), 0),
    ]
    # Note shared seat_id '1-1' across R101, R201, and SICK
    seats = [
        SeatSpec("R101", "1-1", 1, 1),
        SeatSpec("R101", "1-2", 1, 2),
        SeatSpec("R101", "2-1", 2, 1),
        SeatSpec("R101", "2-2", 2, 2),
        SeatSpec("R201", "1-1", 1, 1),
        SeatSpec("R201", "1-2", 1, 2),
        SeatSpec("SICK", "1-1", 1, 1),
        SeatSpec("SICK", "1-2", 1, 2),
    ]
    slots = {
        "T01": SlotSpec("T01", dt.date(2027, 1, 11), dt.time(9, 0), dt.time(12, 0), 180),
        "T02": SlotSpec("T02", dt.date(2027, 1, 11), dt.time(14, 0), dt.time(17, 0), 180),
    }
    room_avail = [
        ("R101", "T01", True),
        ("R101", "T02", False),
        ("R201", "T01", True),
        ("R201", "T02", True),
        ("SICK", "T01", True),
        ("SICK", "T02", True),
    ]
    students = {
        "S_GF": StudentSpec("S_GF", "CSE", 1, True),
        "S_ANY": StudentSpec("S_ANY", "ME", 1, False),
    }

    seating = build_seating_model(rooms, seats, room_avail, slots, students, policy)

    # Composite seat identity and horizontal/vertical adjacency (no diagonals, no cross-room)
    assert set(seating.horizontal_neighbors[("R101", "1-1")]) == {("R101", "1-2")}
    assert set(seating.vertical_neighbors[("R101", "1-1")]) == {("R101", "2-1")}
    assert set(seating.seat_adjacency[("R101", "1-1")]) == {("R101", "1-2"), ("R101", "2-1")}
    assert ("R101", "2-2") not in seating.seat_adjacency[("R101", "1-1")]
    assert ("R201", "1-1") not in seating.seat_adjacency[("R101", "1-1")]

    # Room availability, accessible rooms, and ceiling TA policy
    assert seating.room_to_available_slots["R101"] == ("T01",)
    assert seating.regular_room_ids == ("R101", "R201")
    assert seating.sick_room_ids == ("SICK",)
    assert seating.accessible_room_ids == ("R101", "SICK")
    assert seating.student_eligible_rooms["S_GF"] == ("R101",)
    assert seating.student_eligible_rooms["S_ANY"] == ("R101", "R201")
    assert seating.room_required_tas["R201"] == 3  # ceil(25 / 10)
    assert seating.room_required_tas["SICK"] == 1  # policy ta_per_sick_room=1


def test_staffing_classification_by_designation_and_null_ta_quotas() -> None:
    policy = _make_policy()
    # Non-standard IDs ('STAFF_X', 'PERSON_Y') confirm classification uses designation, not ID prefix
    personnel = [
        PersonnelSpec("STAFF_X", "Teaching Assistant", "CSE", True, None, 0, True),
        PersonnelSpec("PERSON_Y", "Professor", "ME", False, 1, 0, False),
    ]
    slots = {
        "T01": SlotSpec("T01", dt.date(2027, 1, 11), dt.time(9, 0), dt.time(12, 0), 180),
        "T02": SlotSpec("T02", dt.date(2027, 1, 11), dt.time(14, 0), dt.time(17, 0), 180),
    }
    pa = [
        ("STAFF_X", "T01", False),
        ("STAFF_X", "T02", True),
        ("PERSON_Y", "T01", True),
        ("PERSON_Y", "T02", True),
    ]
    # Overlapping unavailability for STAFF_X in morning -> T01 unavailable
    pu = [
        ("STAFF_X", dt.date(2027, 1, 11), dt.date(2027, 1, 11), "morning"),
        ("STAFF_X", dt.date(2027, 1, 11), dt.date(2027, 1, 11), "morning"),
    ]

    staffing = build_staffing_model(personnel, pa, pu, slots, policy)

    assert staffing.teaching_assistant_ids == ("STAFF_X",)
    assert staffing.faculty_ids == ("PERSON_Y",)
    assert staffing.regular_quotas["STAFF_X"] is None
    assert staffing.regular_quotas["PERSON_Y"] == 1
    assert staffing.personnel_available_slots["STAFF_X"] == ("T02",)
    assert staffing.personnel_unavailable_slots["STAFF_X"] == ("T01",)
    assert staffing.availability_consistency_passed is True
    assert staffing.availability_consistency_mismatches == 0


def test_build_optimization_problem_from_v4_db_is_solver_independent(tmp_path: Path) -> None:
    if not Path("engine/data/raw/v4").exists():
        pytest.skip("V4 raw dataset directory is not present locally.")

    db_url = f"sqlite:///{(tmp_path / 'v4_phase4.db').as_posix()}"
    engine = create_db_engine(db_url)
    init_db(engine=engine)
    import_dataset_from_dir(engine=engine)

    problem = build_optimization_problem(engine=engine, dataset_version="v4")
    assert isinstance(problem, OptimizationProblem)

    summary = problem.summary()
    assert summary["entity_counts"]["students"] == 600
    assert summary["entity_counts"]["exams"] == 161
    assert summary["entity_counts"]["registrations"] == 3016
    assert summary["entity_counts"]["slots"] == 20
    assert summary["entity_counts"]["seats"] == 250
    assert summary["conflict_edges"] == 331
    assert summary["adjacency_edges"] == 417
    assert summary["hard_constraints"] == 19
    assert summary["soft_objectives"] == 7
    assert problem.feasibility.overall_status == FeasibilityStatus.FEASIBILITY_NOT_PROVEN

    # Verify symmetry and absence of self-conflicts across all 161 V4 exams
    for e1, neighbors in problem.conflicts.exam_conflicts.items():
        assert e1 not in neighbors
        for e2 in neighbors:
            assert e1 in problem.conflicts.exam_conflicts[e2]

    # Verify constraint registry categories
    assert all(c.category == ConstraintCategory.HARD for c in problem.constraints.hard_constraints)
    assert all(c.category == ConstraintCategory.SOFT for c in problem.constraints.soft_objectives)
    assert problem.staffing.availability_consistency_passed is True
