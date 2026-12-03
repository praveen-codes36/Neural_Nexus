"""Automated tests for Phase 4 preliminary feasibility and shortage detection."""

from __future__ import annotations

import datetime as dt

import pandas as pd

from engine.constraints import (
    EligibilityModel,
    FeasibilityStatus,
    PersonnelSpec,
    RoomSpec,
    SeatSpec,
    SlotSpec,
    StudentSpec,
    SubjectSpec,
    build_conflict_model,
    build_eligibility_model,
    build_seating_model,
    build_staffing_model,
    compute_room_required_tas,
    run_feasibility_analysis,
)
from engine.data.policy import load_policy


def _default_policy():
    params = {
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
    return load_policy(pd.DataFrame([{"parameter": k, "value": v} for k, v in params.items()]))


def _build_synthetic_inputs(
    *,
    room_capacity: int = 10,
    room_floor: int = 0,
    room_accessible: bool = True,
    student_requires_gf: bool = False,
    faculty_available_t01: bool = True,
    ta_available_t01: bool = True,
    sick_room_present: bool = True,
    faculty_reg_quota: int = 2,
    faculty_res_quota: int = 1,
    exam_duration: int = 180,
):
    policy = _default_policy()
    students = {
        "S1": StudentSpec("S1", "CSE", 1, student_requires_gf),
        "S2": StudentSpec("S2", "ME", 1, student_requires_gf),
    }
    subjects = {
        "E1": SubjectSpec("E1", "CSE", 1, "C1", exam_duration),
        "E2": SubjectSpec("E2", "ME", 1, "C2", exam_duration),
    }
    regs = (("S1", "E1"), ("S2", "E2"))
    slots = {
        "T01": SlotSpec("T01", dt.date(2027, 1, 11), dt.time(9, 0), dt.time(12, 0), 180),
    }

    rooms = [
        RoomSpec(
            "R101",
            "A",
            room_floor,
            room_capacity,
            1,
            room_capacity,
            room_accessible,
            "regular",
            compute_room_required_tas(room_capacity, "regular", policy),
            1,
        )
    ]
    seats = [SeatSpec("R101", f"1-{i}", 1, i) for i in range(1, room_capacity + 1)]
    room_avail = [("R101", "T01", True)]
    if sick_room_present:
        rooms.append(RoomSpec("SICK", "A", 0, 2, 1, 2, True, "sick", 0, 0))
        seats.extend([SeatSpec("SICK", "1-1", 1, 1), SeatSpec("SICK", "1-2", 1, 2)])
        room_avail.append(("SICK", "T01", True))

    personnel = [
        PersonnelSpec("F001", "Professor", "CSE", False, faculty_reg_quota, 0, False),
        PersonnelSpec("F002", "Associate Professor", "ME", False, 0, faculty_res_quota, False),
        PersonnelSpec("F003", "Assistant Professor", "CSE", False, 1, 0, False),
        PersonnelSpec("TA01", "Teaching Assistant", "CSE", False, None, 0, True),
    ]
    pa = [
        ("F001", "T01", faculty_available_t01),
        ("F002", "T01", True),
        ("F003", "T01", True),
        ("TA01", "T01", ta_available_t01),
    ]

    conflicts = build_conflict_model(students, subjects, regs)
    seating = build_seating_model(rooms, seats, room_avail, slots, students, policy)
    staffing = build_staffing_model(personnel, pa, (), slots, policy)
    eligibility = build_eligibility_model(
        subjects=subjects,
        slots=slots,
        seating=seating,
        staffing=staffing,
    )
    report = run_feasibility_analysis(
        students=students,
        subjects=subjects,
        registrations=regs,
        slots=slots,
        conflicts=conflicts,
        seating=seating,
        staffing=staffing,
        eligibility=eligibility,
    )
    return report


def test_passing_preliminary_checks_never_claims_proven_feasible() -> None:
    report = _build_synthetic_inputs(room_capacity=4, faculty_reg_quota=1)
    assert report.overall_status == FeasibilityStatus.FEASIBILITY_NOT_PROVEN
    assert report.has_definite_infeasibility is False


def test_warnings_are_not_misclassified_as_definite_infeasibility() -> None:
    # Two rooms available (total 2 regular room-slots + 1 sick room = 3) while faculty
    # regular_quota sums to 2 (sufficient for 1 regular + 1 sick, tight vs all rooms).
    policy = _default_policy()
    students = {
        "S1": StudentSpec("S1", "CSE", 1, False),
        "S2": StudentSpec("S2", "ME", 1, False),
    }
    subjects = {
        "E1": SubjectSpec("E1", "CSE", 1, "C1", 180),
        "E2": SubjectSpec("E2", "ME", 1, "C2", 180),
    }
    regs = (("S1", "E1"), ("S2", "E2"))
    slots = {
        "T01": SlotSpec("T01", dt.date(2027, 1, 11), dt.time(9, 0), dt.time(12, 0), 180),
    }
    rooms = [
        RoomSpec("R101", "A", 0, 4, 2, 2, True, "regular", 1, 1),
        RoomSpec("R102", "A", 0, 4, 2, 2, True, "regular", 1, 1),
        RoomSpec("SICK", "A", 0, 2, 1, 2, True, "sick", 0, 0),
    ]
    seats = [
        SeatSpec("R101", "1-1", 1, 1), SeatSpec("R101", "1-2", 1, 2),
        SeatSpec("R101", "2-1", 2, 1), SeatSpec("R101", "2-2", 2, 2),
        SeatSpec("R102", "1-1", 1, 1), SeatSpec("R102", "1-2", 1, 2),
        SeatSpec("R102", "2-1", 2, 1), SeatSpec("R102", "2-2", 2, 2),
        SeatSpec("SICK", "1-1", 1, 1), SeatSpec("SICK", "1-2", 1, 2),
    ]
    room_avail = [("R101", "T01", True), ("R102", "T01", True), ("SICK", "T01", True)]
    personnel = [
        PersonnelSpec("F001", "Professor", "CSE", False, 1, 0, False),
        PersonnelSpec("F002", "Associate Professor", "ME", False, 0, 1, False),
        PersonnelSpec("F003", "Assistant Professor", "CSE", False, 1, 0, False),
        PersonnelSpec("TA01", "Teaching Assistant", "CSE", False, None, 0, True),
    ]
    pa = [
        ("F001", "T01", True),
        ("F002", "T01", True),
        ("F003", "T01", True),
        ("TA01", "T01", True),
    ]

    conflicts = build_conflict_model(students, subjects, regs)
    seating = build_seating_model(rooms, seats, room_avail, slots, students, policy)
    staffing = build_staffing_model(personnel, pa, (), slots, policy)
    eligibility = build_eligibility_model(
        subjects=subjects,
        slots=slots,
        seating=seating,
        staffing=staffing,
    )
    report = run_feasibility_analysis(
        students=students,
        subjects=subjects,
        registrations=regs,
        slots=slots,
        conflicts=conflicts,
        seating=seating,
        staffing=staffing,
        eligibility=eligibility,
    )
    assert report.overall_status == FeasibilityStatus.FEASIBILITY_NOT_PROVEN
    assert any(f.finding_id == "TIGHT_REGULAR_FACULTY_BUDGET" and f.status == FeasibilityStatus.WARNING for f in report.findings)
    assert report.has_definite_infeasibility is False


def test_detects_insufficient_room_capacity() -> None:
    # 2 registrations vs 1 seat capacity
    report = _build_synthetic_inputs(room_capacity=1)
    assert report.overall_status == FeasibilityStatus.DEFINITE_INFEASIBILITY
    assert any(f.finding_id == "INSUFFICIENT_TOTAL_ROOM_CAPACITY" for f in report.findings)


def test_detects_insufficient_faculty_availability() -> None:
    # F001 has regular_quota=2 in only 1 slot (and unavailable in T01)
    report = _build_synthetic_inputs(faculty_available_t01=False, faculty_reg_quota=2)
    assert report.overall_status == FeasibilityStatus.DEFINITE_INFEASIBILITY
    assert any(f.finding_id == "FACULTY_INSUFFICIENT_AVAILABLE_SLOTS" for f in report.findings)


def test_detects_insufficient_ta_availability() -> None:
    report = _build_synthetic_inputs(ta_available_t01=False)
    assert report.overall_status == FeasibilityStatus.DEFINITE_INFEASIBILITY
    assert any(f.finding_id == "INSUFFICIENT_TA_AVAILABILITY" for f in report.findings)


def test_detects_accessible_capacity_shortage() -> None:
    # Students require ground floor, but R101 is on floor 1 / inaccessible
    report = _build_synthetic_inputs(
        room_floor=1,
        room_accessible=False,
        student_requires_gf=True,
    )
    assert report.overall_status == FeasibilityStatus.DEFINITE_INFEASIBILITY
    assert any(f.finding_id == "INSUFFICIENT_ACCESSIBLE_SEAT_CAPACITY" for f in report.findings)


def test_detects_missing_sick_room() -> None:
    report = _build_synthetic_inputs(sick_room_present=False)
    assert report.overall_status == FeasibilityStatus.DEFINITE_INFEASIBILITY
    assert any(f.finding_id == "NO_SICK_ROOM_CONFIGURED" for f in report.findings)


def test_detects_exam_longer_than_all_slots() -> None:
    report = _build_synthetic_inputs(exam_duration=240)
    assert report.overall_status == FeasibilityStatus.DEFINITE_INFEASIBILITY
    assert any(f.finding_id == "EXAM_NO_ELIGIBLE_SLOT" for f in report.findings)
