"""Unit and integration tests for Phase 1 dataset loading and inspection."""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd
import pytest

from engine.data.inspection import (
    generate_dataset_profile,
    identify_candidate_primary_keys,
    inspect_csv_schema,
    inspect_duplicates,
    inspect_foreign_keys,
    inspect_missing_values,
    write_dataset_profile,
)
from engine.data.loader import (
    DEFAULT_DATASET_DIR,
    DatasetFileNotFoundError,
    MalformedCSVError,
    discover_dataset_files,
    load_all_csvs,
    load_csv,
)


@pytest.fixture()
def sample_dataset_dir(tmp_path: Path) -> Path:
    """Create an isolated temporary dataset fixture for inspection tests."""
    (tmp_path / "README.txt").write_text("Synthetic fixture", encoding="utf-8")

    (tmp_path / "departments.csv").write_text(
        "department,student_count\nCSE,2\nME,1\n",
        encoding="utf-8",
    )
    (tmp_path / "students.csv").write_text(
        "student_id,department,semester,requires_ground_floor\n"
        "S01,CSE,1,0\n"
        "S02,CSE,1,1\n"
        "S03,ME,3,0\n",
        encoding="utf-8",
    )
    (tmp_path / "rooms.csv").write_text(
        "room_id,exam_capacity,accessible\nR101,4,1\nR201,4,0\n",
        encoding="utf-8",
    )
    # Intentionally reuse seat_id '1-1' across two rooms to verify composite key logic.
    (tmp_path / "seats.csv").write_text(
        "room_id,seat_id,row,column\n"
        "R101,1-1,1,1\n"
        "R101,1-2,1,2\n"
        "R101,2-1,2,1\n"
        "R101,2-2,2,2\n"
        "R201,1-1,1,1\n"
        "R201,1-2,1,2\n"
        "R201,2-1,2,1\n"
        "R201,2-2,2,2\n",
        encoding="utf-8",
    )
    (tmp_path / "personnel.csv").write_text(
        "person_id,designation,department,regular_quota\n"
        "F001,Professor,CSE,1\n"
        "F002,Associate Professor,CSE,3\n"
        "TA01,Teaching Assistant,ME,\n",
        encoding="utf-8",
    )
    (tmp_path / "exam_days.csv").write_text(
        "date,is_exam_day\n2027-01-11,1\n2027-01-16,0\n",
        encoding="utf-8",
    )
    (tmp_path / "slots.csv").write_text(
        "slot_id,date,start_time,end_time\n"
        "T01,2027-01-11,09:00,12:00\n"
        "T02,2027-01-11,14:00,17:00\n",
        encoding="utf-8",
    )
    return tmp_path


def test_dataset_file_discovery(sample_dataset_dir: Path) -> None:
    """Discover CSV and README files in a temporary dataset directory."""
    discovered = discover_dataset_files(
        sample_dataset_dir,
        expected_files=["departments.csv", "students.csv", "README.txt"],
    )
    assert "README.txt" in discovered
    assert "departments.csv" in discovered
    assert "students.csv" in discovered
    assert all(path.is_file() for path in discovered.values())


def test_csv_loading(sample_dataset_dir: Path) -> None:
    """Load single CSV and all CSVs from a dataset directory."""
    students_df = load_csv(sample_dataset_dir / "students.csv")
    assert len(students_df) == 3
    assert list(students_df.columns) == [
        "student_id",
        "department",
        "semester",
        "requires_ground_floor",
    ]

    all_tables = load_all_csvs(sample_dataset_dir)
    assert set(all_tables.keys()) == {
        "departments",
        "exam_days",
        "personnel",
        "rooms",
        "seats",
        "slots",
        "students",
    }


def test_missing_file_handling(tmp_path: Path) -> None:
    """Raise DatasetFileNotFoundError when directory, file, or expected entry is missing."""
    with pytest.raises(DatasetFileNotFoundError):
        discover_dataset_files(tmp_path / "does_not_exist")

    with pytest.raises(DatasetFileNotFoundError):
        load_csv(tmp_path / "missing.csv")

    (tmp_path / "only.csv").write_text("a\n1\n", encoding="utf-8")
    with pytest.raises(DatasetFileNotFoundError, match="absent.csv"):
        discover_dataset_files(tmp_path, expected_files=["only.csv", "absent.csv"])


def test_malformed_file_handling(tmp_path: Path) -> None:
    """Raise MalformedCSVError on empty, ragged, or undecodable CSV files."""
    empty_csv = tmp_path / "empty.csv"
    empty_csv.write_text("", encoding="utf-8")
    with pytest.raises(MalformedCSVError):
        load_csv(empty_csv)

    ragged_csv = tmp_path / "ragged.csv"
    ragged_csv.write_text("col1,col2\n1,2\n3,4,5\n", encoding="utf-8")
    with pytest.raises(MalformedCSVError):
        load_csv(ragged_csv)

    bad_encoding_csv = tmp_path / "bad_bytes.csv"
    bad_encoding_csv.write_bytes(b"\xff\xfe\x00\x80\x81")
    with pytest.raises(MalformedCSVError):
        load_csv(bad_encoding_csv)


def test_schema_extraction_and_record_counting(sample_dataset_dir: Path) -> None:
    """Verify schema metadata, semantic kinds, and exact row counts."""
    tables = load_all_csvs(sample_dataset_dir)
    slots_schema = inspect_csv_schema(tables["slots"], table_name="slots")
    assert slots_schema["row_count"] == 2
    assert slots_schema["column_count"] == 4
    cols_by_name = {c["name"]: c for c in slots_schema["columns"]}
    assert cols_by_name["slot_id"]["is_unique_non_null"] is True
    assert cols_by_name["date"]["inferred_kind"] == "date"
    assert cols_by_name["start_time"]["inferred_kind"] == "time"

    students_schema = inspect_csv_schema(tables["students"], table_name="students")
    assert students_schema["row_count"] == 3
    stu_cols = {c["name"]: c for c in students_schema["columns"]}
    assert stu_cols["requires_ground_floor"]["is_binary_flag"] is True


def test_duplicate_detection() -> None:
    """Detect full-row and subset duplicates accurately."""
    df = pd.DataFrame(
        {
            "student_id": ["S1", "S1", "S2", "S3"],
            "exam_id": ["E1", "E1", "E1", "E2"],
        }
    )
    full_dup = inspect_duplicates(df, table_name="regs")
    assert full_dup["has_duplicates"] is True
    assert full_dup["duplicate_row_count"] == 1
    assert full_dup["duplicate_group_count"] == 1

    exam_dup = inspect_duplicates(df, subset=["exam_id"], table_name="regs")
    assert exam_dup["has_duplicates"] is True
    assert exam_dup["duplicate_row_count"] == 2
    assert exam_dup["duplicate_group_count"] == 1


def test_missing_value_detection(sample_dataset_dir: Path) -> None:
    """Detect missing cells and percentages per column."""
    personnel_df = load_csv(sample_dataset_dir / "personnel.csv")
    missing = inspect_missing_values(personnel_df, table_name="personnel")
    assert missing["has_missing_values"] is True
    assert missing["total_missing_cells"] == 1
    assert missing["columns_with_missing"]["regular_quota"]["null_count"] == 1
    assert missing["columns_with_missing"]["regular_quota"]["null_percentage"] == pytest.approx(33.3333, abs=1e-3)


def test_candidate_primary_key_detection(sample_dataset_dir: Path) -> None:
    """Identify composite keys and flag non-globally-unique *_id columns."""
    seats_df = load_csv(sample_dataset_dir / "seats.csv")
    keys = identify_candidate_primary_keys(seats_df, table_name="seats")
    assert keys["single_column_keys"] == []
    assert ["room_id", "seat_id"] in keys["composite_keys"]
    assert ["room_id", "row", "column"] in keys["composite_keys"]
    assert "seat_id" in keys["non_unique_id_columns"]

    # Columns with nulls or measure/label columns must not be treated as candidate PKs.
    personnel_df = load_csv(sample_dataset_dir / "personnel.csv")
    p_keys = identify_candidate_primary_keys(personnel_df, table_name="personnel")
    assert "person_id" in p_keys["single_column_keys"]
    assert "regular_quota" not in p_keys["single_column_keys"]

    dept_df = load_csv(sample_dataset_dir / "departments.csv")
    d_keys = identify_candidate_primary_keys(dept_df, table_name="departments")
    assert d_keys["single_column_keys"] == ["department"]
    assert ["student_count"] in d_keys["accidental_unique_combinations"]


def test_foreign_key_inspection() -> None:
    """Verify both valid foreign keys and invalid orphan reference reporting."""
    tables = {
        "departments": pd.DataFrame({"department": ["CSE", "ME"]}),
        "students": pd.DataFrame(
            {
                "student_id": ["S1", "S2", "S3", "S4"],
                "department": ["CSE", "CSE", "ME", "UNKNOWN"],
            }
        ),
    }
    results = inspect_foreign_keys(tables)
    assert len(results) == 1
    fk = results[0]
    assert fk["referencing_table"] == "students"
    assert fk["referenced_table"] == "departments"
    assert fk["is_valid"] is False
    assert fk["invalid_reference_count"] == 1
    assert fk["invalid_sample_values"] == ["UNKNOWN"]


def test_dataset_profile_generation_and_json_parsing(
    sample_dataset_dir: Path,
    tmp_path: Path,
) -> None:
    """Generate a dataset profile, write JSON, and parse it back cleanly."""
    profile = generate_dataset_profile(
        sample_dataset_dir,
        dataset_version="test-fixture",
    )
    assert profile["dataset_version"] == "test-fixture"
    assert profile["overall_statistics"]["total_csv_tables"] == 7
    assert profile["overall_statistics"]["total_rows"] == 22
    assert profile["overall_statistics"]["invalid_foreign_key_checks"] == 0

    out_path = tmp_path / "profile.json"
    written_path = write_dataset_profile(profile, out_path)
    assert written_path.exists()
    parsed = json.loads(written_path.read_text(encoding="utf-8"))
    assert parsed["row_counts"]["students"] == 3
    assert parsed["missing_values"]["personnel"]["total_missing_cells"] == 1


def test_v4_dataset_read_only_inspection_and_committed_profile() -> None:
    """Verify V4 dataset profile invariants without modifying raw V4 files."""
    if not DEFAULT_DATASET_DIR.exists():
        pytest.skip("V4 raw dataset directory is not present locally.")

    profile = generate_dataset_profile(DEFAULT_DATASET_DIR, dataset_version="v4")
    stats = profile["overall_statistics"]
    assert stats["total_files"] == 15
    assert stats["total_csv_tables"] == 14
    assert stats["total_rows"] == 5633
    assert stats["tables_with_duplicates"] == []
    assert stats["tables_with_missing_values"] == ["personnel"]
    assert stats["total_missing_cells"] == 23
    assert stats["invalid_foreign_key_checks"] == 0

    profile_json_path = Path(__file__).resolve().parents[1] / "docs" / "dataset_profile.json"
    parsed_doc = json.loads(profile_json_path.read_text(encoding="utf-8"))
    assert parsed_doc["overall_statistics"] == stats
