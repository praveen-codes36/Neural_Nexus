"""Automated tests for Phase 2 normalization, policy parsing, mappings, and pipeline."""

from __future__ import annotations

import datetime as dt
import hashlib
import json
from pathlib import Path

import pandas as pd
import pytest

from engine.data.loader import DEFAULT_DATASET_DIR, DatasetFileNotFoundError, MalformedCSVError
from engine.data.mappings import build_optimization_mappings
from engine.data.normalization import (
    DataNormalizationError,
    normalize_boolean_series,
    normalize_date_series,
    normalize_identifier_series,
    normalize_integer_series,
    normalize_time_series,
)
from engine.data.policy import PolicyParseError, load_policy
from engine.data.preprocessing import (
    DatasetValidationError,
    load_raw_dataset,
    preprocess_dataset,
)


def _write_minimal_dataset(root: Path) -> Path:
    """Write a complete valid 14-CSV institutional dataset in ``root``."""
    root.mkdir(parents=True, exist_ok=True)
    (root / "departments.csv").write_text(
        "department,student_count\nCSE,2\nME,1\n",
        encoding="utf-8",
    )
    (root / "cohorts.csv").write_text(
        "department,semester,student_count\nCSE,1,2\nME,3,1\n",
        encoding="utf-8",
    )
    # Leading-zero IDs '001', '002', '003' verify string ID preservation
    (root / "students.csv").write_text(
        "student_id,department,semester,requires_ground_floor\n"
        "001,CSE,1,1\n"
        "002,CSE,1,0\n"
        "003,ME,3,0\n",
        encoding="utf-8",
    )
    (root / "subjects.csv").write_text(
        "exam_id,department,semester,subject_name,duration_minutes\n"
        "CS101,CSE,1,Algorithms,180\n"
        "ME301,ME,3,Mechanics,180\n",
        encoding="utf-8",
    )
    (root / "registrations.csv").write_text(
        "student_id,exam_id\n001,CS101\n002,CS101\n003,ME301\n",
        encoding="utf-8",
    )
    (root / "personnel.csv").write_text(
        "person_id,designation,department,requires_ground_floor,regular_quota,reserve_quota\n"
        "F001,Professor,CSE,0,1,0\n"
        "TA01,Teaching Assistant,ME,1,,0\n",
        encoding="utf-8",
    )
    (root / "exam_days.csv").write_text(
        "date,is_exam_day\n2027-01-11,1\n2027-01-16,0\n",
        encoding="utf-8",
    )
    (root / "slots.csv").write_text(
        "slot_id,date,start_time,end_time\n"
        "T01,2027-01-11,09:00,12:00\n"
        "T02,2027-01-11,14:00,17:00\n",
        encoding="utf-8",
    )
    (root / "personnel_availability.csv").write_text(
        "person_id,slot_id,available\n"
        "F001,T01,0\nF001,T02,1\nTA01,T01,1\nTA01,T02,1\n",
        encoding="utf-8",
    )
    (root / "personnel_unavailability.csv").write_text(
        "person_id,start_date,end_date,scope\n"
        "F001,2027-01-11,2027-01-11,morning\n"
        "TA01,2027-01-16,2027-01-16,full_day\n",
        encoding="utf-8",
    )
    (root / "rooms.csv").write_text(
        "room_id,building,floor,exam_capacity,rows,columns,accessible,room_type,required_tas\n"
        "R101,Academic A,0,4,2,2,1,regular,1\n"
        "SICK,Academic A,0,2,1,2,1,sick,0\n",
        encoding="utf-8",
    )
    (root / "seats.csv").write_text(
        "room_id,seat_id,row,column\n"
        "R101,1-1,1,1\nR101,1-2,1,2\nR101,2-1,2,1\nR101,2-2,2,2\n"
        "SICK,1-1,1,1\nSICK,1-2,1,2\n",
        encoding="utf-8",
    )
    (root / "room_availability.csv").write_text(
        "room_id,slot_id,available\n"
        "R101,T01,1\nR101,T02,1\nSICK,T01,1\nSICK,T02,1\n",
        encoding="utf-8",
    )
    (root / "policy.csv").write_text(
        "parameter,value\n"
        "exam_start_date,2027-01-11\n"
        "exam_calendar_days,2\n"
        "allowed_weekdays,Monday-Friday\n"
        "slots_per_day,2\n"
        "faculty_per_regular_room,1\n"
        "ta_students_per_assistant,20\n"
        "min_departments_per_regular_room,2\n"
        "adjacency,horizontal_and_vertical\n"
        "ta_max_workload_difference,1\n"
        "min_reserve_faculty_per_active_slot,1\n"
        "max_reserve_faculty_per_active_slot,3\n"
        "faculty_per_sick_room,1\n"
        "ta_per_sick_room,0\n"
        "sick_room_duty_counts_as_regular,1\n"
        "reserve_base,SICK\n"
        "ground_floor_number,0\n",
        encoding="utf-8",
    )
    return root


def test_load_raw_dataset_missing_and_malformed(tmp_path: Path) -> None:
    ds_dir = _write_minimal_dataset(tmp_path)
    tables = load_raw_dataset(ds_dir)
    assert len(tables) == 14
    # Leading zeros preserved on load
    assert tables["students"]["student_id"].tolist() == ["001", "002", "003"]

    # Missing file
    (ds_dir / "policy.csv").unlink()
    with pytest.raises(DatasetFileNotFoundError):
        load_raw_dataset(ds_dir)

    # Malformed CSV (inconsistent field count across data rows)
    (ds_dir / "policy.csv").write_text(
        "parameter,value\nexam_start_date,2027-01-11\na,1,extra\n",
        encoding="utf-8",
    )
    with pytest.raises(MalformedCSVError):
        load_raw_dataset(ds_dir)


def test_normalization_primitives() -> None:
    ids = normalize_identifier_series(pd.Series([" 001 ", "CSE "]), "student_id")
    assert ids.tolist() == ["001", "CSE"]

    ints = normalize_integer_series(pd.Series(["1", 2.0, 3]), "semester")
    assert str(ints.dtype) == "int64"
    assert ints.tolist() == [1, 2, 3]

    with pytest.raises(DataNormalizationError):
        normalize_integer_series(pd.Series([1.5]), "semester")

    nullable_ints = normalize_integer_series(pd.Series([1, pd.NA, "4"]), "regular_quota", nullable=True)
    assert str(nullable_ints.dtype) == "Int64"
    assert nullable_ints.iloc[0] == 1
    assert pd.isna(nullable_ints.iloc[1])
    assert nullable_ints.iloc[2] == 4

    bools = normalize_boolean_series(pd.Series([0, 1, "true", "No"]), "flag")
    assert bools.tolist() == [False, True, True, False]
    with pytest.raises(DataNormalizationError):
        normalize_boolean_series(pd.Series([2]), "flag")

    dates = normalize_date_series(pd.Series(["2027-01-11"]), "date")
    assert dates.tolist() == [dt.date(2027, 1, 11)]
    with pytest.raises(DataNormalizationError):
        normalize_date_series(pd.Series(["2027-02-30"]), "date")

    times = normalize_time_series(pd.Series(["09:00", "14:00:00"]), "start_time")
    assert times.tolist() == [dt.time(9, 0), dt.time(14, 0)]
    with pytest.raises(DataNormalizationError):
        normalize_time_series(pd.Series(["25:99"]), "start_time")


def test_policy_parsing_types_and_errors() -> None:
    policy_df = pd.DataFrame(
        {
            "parameter": [
                "int_param",
                "float_param",
                "bool_param",
                "date_param",
                "time_param",
                "list_param",
                "str_param",
            ],
            "value": [
                "20",
                "1.5",
                "true",
                "2027-01-11",
                "09:00",
                "Mon, Wed, Fri",
                "SICK",
            ],
        }
    )
    cfg = load_policy(policy_df, required_parameters=None)
    assert cfg.value("int_param") == 20 and cfg.parameters["int_param"].value_type == "int"
    assert cfg.value("float_param") == 1.5 and cfg.parameters["float_param"].value_type == "float"
    assert cfg.value("bool_param") is True and cfg.parameters["bool_param"].value_type == "bool"
    assert cfg.value("date_param") == dt.date(2027, 1, 11)
    assert cfg.value("time_param") == dt.time(9, 0)
    assert cfg.value("list_param") == ["Mon", "Wed", "Fri"]
    assert cfg.value("str_param") == "SICK"

    # Missing required parameter
    with pytest.raises(PolicyParseError, match="Missing required"):
        load_policy(policy_df, required_parameters=["exam_start_date"])

    # Duplicate parameter
    dup_df = pd.concat([policy_df, policy_df.iloc[[0]]], ignore_index=True)
    with pytest.raises(PolicyParseError, match="Duplicate"):
        load_policy(dup_df, required_parameters=None)


def test_mappings_and_artifact_serialization(tmp_path: Path) -> None:
    ds_dir = _write_minimal_dataset(tmp_path / "raw")
    out_dir = tmp_path / "processed"
    docs_dir = tmp_path / "docs"

    processed = preprocess_dataset(ds_dir, output_dir=out_dir, docs_dir=docs_dir)
    m = processed.mappings

    assert m.student_to_exams == {"001": {"CS101"}, "002": {"CS101"}, "003": {"ME301"}}
    assert m.exam_to_students == {"CS101": {"001", "002"}, "ME301": {"003"}}
    assert m.exam_to_departments == {"CS101": "CSE", "ME301": "ME"}
    assert m.exam_to_semesters == {"CS101": 1, "ME301": 3}

    assert m.personnel_by_designation["Teaching Assistant"] == ["TA01"]
    assert m.personnel_regular_quota == {"F001": 1, "TA01": None}
    assert m.personnel_reserve_quota == {"F001": 0, "TA01": 0}
    assert m.personnel_availability_map[("F001", "T01")] is False

    assert len(m.room_seats["R101"]) == 4
    assert m.room_accessibility == {"R101": True, "SICK": True}
    assert m.room_capacity == {"R101": 4, "SICK": 2}
    assert m.room_availability_map[("R101", "T01")] is True

    assert m.exam_days == [dt.date(2027, 1, 11)]
    assert m.calendar_days == {dt.date(2027, 1, 11): True, dt.date(2027, 1, 16): False}
    assert m.slots_by_date[dt.date(2027, 1, 11)] == ["T01", "T02"]
    assert m.slots_by_id["T01"]["start_time"] == dt.time(9, 0)

    # Parquet & JSON artifact round-trip
    personnel_back = pd.read_parquet(out_dir / "tables" / "personnel.parquet")
    assert pd.isna(personnel_back.loc[1, "regular_quota"])
    policy_json = json.loads((out_dir / "policy.json").read_text(encoding="utf-8"))
    assert policy_json["parameter_count"] == 16
    val_json = json.loads((docs_dir / "validation_report.json").read_text(encoding="utf-8"))
    assert val_json["is_valid"] is True
    meta_json = json.loads((out_dir / "metadata.json").read_text(encoding="utf-8"))
    assert meta_json["rows_preserved"] is True


def test_preprocess_raises_on_validation_error(tmp_path: Path) -> None:
    ds_dir = _write_minimal_dataset(tmp_path)
    # Corrupt registration cohort alignment
    (ds_dir / "registrations.csv").write_text(
        "student_id,exam_id\n001,ME301\n002,CS101\n003,ME301\n",
        encoding="utf-8",
    )
    with pytest.raises(DatasetValidationError):
        preprocess_dataset(ds_dir)


def test_v4_preprocessing_and_raw_immutability(tmp_path: Path) -> None:
    if not DEFAULT_DATASET_DIR.exists():
        pytest.skip("V4 raw dataset directory is not present locally.")

    before_hashes = {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(DEFAULT_DATASET_DIR.iterdir())
        if p.is_file()
    }

    processed = preprocess_dataset(
        DEFAULT_DATASET_DIR,
        output_dir=tmp_path / "v4_processed",
        docs_dir=tmp_path / "v4_docs",
    )
    assert processed.validation.is_valid is True
    assert processed.metadata["rows_preserved"] is True
    assert processed.metadata["total_rows"] == 5633
    assert int(processed.tables["personnel"]["regular_quota"].isna().sum()) == 23

    after_hashes = {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(DEFAULT_DATASET_DIR.iterdir())
        if p.is_file()
    }
    assert before_hashes == after_hashes
