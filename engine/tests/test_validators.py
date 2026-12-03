"""Automated tests for Phase 2 cross-table validators and consistency checks."""

from __future__ import annotations

import datetime as dt
from pathlib import Path

import pandas as pd
import pytest

from engine.data.normalization import normalize_all_tables
from engine.data.policy import PolicyConfig, load_policy
from engine.data.validators import (
    validate_availability,
    validate_cohort_consistency,
    validate_dataset,
    validate_date_ranges,
    validate_derived_aggregates,
    validate_foreign_keys,
    validate_policy,
    validate_primary_keys,
    validate_registrations,
    validate_required_columns,
    validate_seat_identity,
    verify_unavailability_consistency,
)


def _build_valid_normalized_tables() -> tuple[dict[str, pd.DataFrame], PolicyConfig]:
    """Create a minimal valid normalized multi-table institutional fixture."""
    raw_tables: dict[str, pd.DataFrame] = {
        "departments": pd.DataFrame(
            {"department": ["CSE", "ME"], "student_count": [2, 1]}
        ),
        "cohorts": pd.DataFrame(
            {
                "department": ["CSE", "ME"],
                "semester": [1, 3],
                "student_count": [2, 1],
            }
        ),
        "students": pd.DataFrame(
            {
                "student_id": ["001", "002", "003"],
                "department": ["CSE", "CSE", "ME"],
                "semester": [1, 1, 3],
                "requires_ground_floor": [1, 0, 0],
            }
        ),
        "subjects": pd.DataFrame(
            {
                "exam_id": ["CS101", "ME301"],
                "department": ["CSE", "ME"],
                "semester": [1, 3],
                "subject_name": ["Algorithms", "Thermodynamics"],
                "duration_minutes": [180, 180],
            }
        ),
        "registrations": pd.DataFrame(
            {
                "student_id": ["001", "002", "003"],
                "exam_id": ["CS101", "CS101", "ME301"],
            }
        ),
        "personnel": pd.DataFrame(
            {
                "person_id": ["F001", "F002", "TA01"],
                "designation": ["Professor", "Assistant Professor", "Teaching Assistant"],
                "department": ["CSE", "ME", "CSE"],
                "requires_ground_floor": [0, 1, 0],
                "regular_quota": [1, 4, pd.NA],
                "reserve_quota": [0, 2, 0],
            }
        ),
        "exam_days": pd.DataFrame(
            {
                "date": ["2027-01-11", "2027-01-16"],
                "is_exam_day": [1, 0],
            }
        ),
        "slots": pd.DataFrame(
            {
                "slot_id": ["T01", "T02"],
                "date": ["2027-01-11", "2027-01-11"],
                "start_time": ["09:00", "14:00"],
                "end_time": ["12:00", "17:00"],
            }
        ),
        "personnel_availability": pd.DataFrame(
            {
                "person_id": ["F001", "F001", "F002", "F002", "TA01", "TA01"],
                "slot_id": ["T01", "T02", "T01", "T02", "T01", "T02"],
                "available": [0, 0, 1, 0, 1, 1],
            }
        ),
        "personnel_unavailability": pd.DataFrame(
            {
                "person_id": ["F001", "F001", "F002", "TA01"],
                "start_date": ["2027-01-11", "2027-01-11", "2027-01-11", "2027-01-16"],
                "end_date": ["2027-01-11", "2027-01-16", "2027-01-11", "2027-01-16"],
                "scope": ["full_day", "morning", "afternoon", "full_day"],
            }
        ),
        "rooms": pd.DataFrame(
            {
                "room_id": ["R101", "SICK"],
                "building": ["Main", "Main"],
                "floor": [0, 0],
                "exam_capacity": [4, 2],
                "rows": [2, 1],
                "columns": [2, 2],
                "accessible": [1, 1],
                "room_type": ["regular", "sick"],
                "required_tas": [1, 0],
            }
        ),
        "seats": pd.DataFrame(
            {
                "room_id": ["R101", "R101", "R101", "R101", "SICK", "SICK"],
                "seat_id": ["1-1", "1-2", "2-1", "2-2", "1-1", "1-2"],
                "row": [1, 1, 2, 2, 1, 1],
                "column": [1, 2, 1, 2, 1, 2],
            }
        ),
        "room_availability": pd.DataFrame(
            {
                "room_id": ["R101", "R101", "SICK", "SICK"],
                "slot_id": ["T01", "T02", "T01", "T02"],
                "available": [1, 1, 1, 1],
            }
        ),
        "policy": pd.DataFrame(
            {
                "parameter": [
                    "exam_start_date",
                    "exam_calendar_days",
                    "allowed_weekdays",
                    "slots_per_day",
                    "faculty_per_regular_room",
                    "ta_students_per_assistant",
                    "min_departments_per_regular_room",
                    "adjacency",
                    "ta_max_workload_difference",
                    "min_reserve_faculty_per_active_slot",
                    "max_reserve_faculty_per_active_slot",
                    "faculty_per_sick_room",
                    "ta_per_sick_room",
                    "sick_room_duty_counts_as_regular",
                    "reserve_base",
                    "ground_floor_number",
                ],
                "value": [
                    "2027-01-11",
                    "2",
                    "Monday-Friday",
                    "2",
                    "1",
                    "20",
                    "2",
                    "horizontal_and_vertical",
                    "1",
                    "1",
                    "3",
                    "1",
                    "0",
                    "1",
                    "SICK",
                    "0",
                ],
            }
        ),
    }
    tables = normalize_all_tables(raw_tables)
    policy = load_policy(tables["policy"])
    return tables, policy


def test_full_valid_fixture_passes() -> None:
    tables, policy = _build_valid_normalized_tables()
    report = validate_dataset(tables, policy)
    assert report.is_valid is True
    assert report.failed_checks == 0
    assert report.error_count == 0


def test_required_columns_and_primary_keys() -> None:
    tables, _ = _build_valid_normalized_tables()
    assert validate_required_columns(tables).passed is True
    assert validate_primary_keys(tables).passed is True

    # Single-column PK duplicate
    dup_students = tables["students"].copy()
    dup_students.loc[1, "student_id"] = "001"
    bad_tables = {**tables, "students": dup_students}
    pk_res = validate_primary_keys(bad_tables)
    assert pk_res.passed is False
    assert any(e["table"] == "students" for e in pk_res.errors)

    # Composite PK duplicate on cohorts
    dup_cohorts = pd.concat([tables["cohorts"], tables["cohorts"].iloc[[0]]], ignore_index=True)
    bad_comp = {**tables, "cohorts": dup_cohorts}
    comp_res = validate_primary_keys(bad_comp)
    assert comp_res.passed is False
    assert any(e["table"] == "cohorts" for e in comp_res.errors)


def test_foreign_keys_and_composite_foreign_keys() -> None:
    tables, _ = _build_valid_normalized_tables()
    assert validate_foreign_keys(tables).passed is True

    # Break composite (department, semester) FK on students while keeping department valid
    bad_students = tables["students"].copy()
    bad_students.loc[0, "semester"] = 7  # CSE sem 7 does not exist in cohorts
    fk_res = validate_foreign_keys({**tables, "students": bad_students})
    assert fk_res.passed is False
    assert any(
        e["referencing_table"] == "students"
        and e["referencing_columns"] == ["department", "semester"]
        for e in fk_res.errors
    )


def test_cohort_mismatch_and_invalid_registration_detection() -> None:
    tables, _ = _build_valid_normalized_tables()
    # Student 003 (ME, sem 3) registered for CS101 (CSE, sem 1)
    bad_regs = tables["registrations"].copy()
    bad_regs.loc[2, "exam_id"] = "CS101"
    cohort_res = validate_cohort_consistency({**tables, "registrations": bad_regs})
    assert cohort_res.passed is False
    assert cohort_res.details["mismatch_count"] == 1

    # Duplicate + unknown registration
    bad_regs2 = pd.concat(
        [
            tables["registrations"],
            pd.DataFrame({"student_id": ["001", "999"], "exam_id": ["CS101", "NONE"]}),
        ],
        ignore_index=True,
    )
    reg_res = validate_registrations({**tables, "registrations": bad_regs2})
    assert reg_res.passed is False
    assert len(reg_res.errors) >= 3


def test_invalid_seat_identity_detection() -> None:
    tables, _ = _build_valid_normalized_tables()
    # Cross-room seat_id '1-1' reuse is valid
    assert validate_seat_identity(tables).passed is True

    # Duplicate (room_id, seat_id) within same room and out-of-bounds coordinate
    bad_seats = tables["seats"].copy()
    bad_seats.loc[1, "seat_id"] = "1-1"
    bad_seats.loc[1, "row"] = 99
    seat_res = validate_seat_identity({**tables, "seats": bad_seats})
    assert seat_res.passed is False
    assert len(seat_res.errors) >= 2


def test_availability_validation() -> None:
    tables, _ = _build_valid_normalized_tables()
    assert validate_availability(tables).passed is True

    bad_pa = tables["personnel_availability"].copy()
    bad_pa.loc[0, "person_id"] = "UNKNOWN"
    bad_ra = tables["room_availability"].copy()
    bad_ra.loc[0, "room_id"] = "UNKNOWN"
    res = validate_availability({**tables, "personnel_availability": bad_pa, "room_availability": bad_ra})
    assert res.passed is False
    assert len(res.errors) == 2


def test_date_ranges_overlapping_and_weekend_handling() -> None:
    tables, _ = _build_valid_normalized_tables()
    res = validate_date_ranges(tables)
    assert res.passed is True
    # Fixture has overlapping interval for F001 and weekend-only interval for TA01
    assert res.details["overlapping_intervals"] == 1
    assert res.details["non_exam_day_only_intervals"] == 1

    # Invalid range start_date > end_date and slot on inactive weekend date
    bad_unavail = tables["personnel_unavailability"].copy()
    bad_unavail.loc[0, "start_date"] = dt.date(2027, 1, 15)
    bad_unavail.loc[0, "end_date"] = dt.date(2027, 1, 11)
    bad_unavail.loc[1, "scope"] = "midnight"

    bad_slots = tables["slots"].copy()
    bad_slots.loc[1, "date"] = dt.date(2027, 1, 16)  # inactive exam day

    bad_res = validate_date_ranges(
        {**tables, "personnel_unavailability": bad_unavail, "slots": bad_slots}
    )
    assert bad_res.passed is False
    assert len(bad_res.errors) == 3


def test_unavailability_consistency_verification() -> None:
    tables, _ = _build_valid_normalized_tables()
    # F001 full_day Jan 11 + morning Jan 11..16 (overlaps, union = T01 & T02)
    # F002 afternoon Jan 11 (= T02)
    # TA01 weekend Jan 16 (ignored) -> total 3 unavailable slots
    res = verify_unavailability_consistency(
        tables["personnel_unavailability"],
        tables["slots"],
        tables["personnel_availability"],
    )
    assert res.passed is True
    assert res.details["expected_unavailable_count"] == 3
    assert res.details["mismatch_count"] == 0

    # Flip one entry in authoritative matrix -> mismatch detected, matrix untouched
    altered_pa = tables["personnel_availability"].copy()
    altered_pa.loc[0, "available"] = True
    res_mismatch = verify_unavailability_consistency(
        tables["personnel_unavailability"],
        tables["slots"],
        altered_pa,
    )
    assert res_mismatch.passed is False
    assert res_mismatch.details["mismatch_count"] == 1
    assert bool(altered_pa.loc[0, "available"]) is True


def test_derived_aggregates_and_policy_validation() -> None:
    tables, policy = _build_valid_normalized_tables()
    assert validate_policy(policy, tables=tables).passed is True
    assert validate_derived_aggregates(tables, policy).passed is True

    bad_depts = tables["departments"].copy()
    bad_depts.loc[0, "student_count"] = 99
    bad_cohorts = tables["cohorts"].copy()
    bad_cohorts.loc[0, "student_count"] = 99
    bad_rooms = tables["rooms"].copy()
    bad_rooms.loc[0, "required_tas"] = 5
    bad_rooms.loc[0, "accessible"] = False

    agg_res = validate_derived_aggregates(
        {
            **tables,
            "departments": bad_depts,
            "cohorts": bad_cohorts,
            "rooms": bad_rooms,
        },
        policy,
    )
    assert agg_res.passed is False
    assert len(agg_res.errors) == 4
