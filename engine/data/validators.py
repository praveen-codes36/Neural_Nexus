"""Cross-table validation, unavailability consistency, and aggregate verification."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
import datetime as dt
import math
from typing import Any

import pandas as pd

from engine.data.inspection import inspect_foreign_keys
from engine.data.policy import DEFAULT_REQUIRED_POLICY_PARAMETERS, PolicyConfig

REQUIRED_TABLE_COLUMNS: dict[str, tuple[str, ...]] = {
    "departments": ("department", "student_count"),
    "cohorts": ("department", "semester", "student_count"),
    "students": ("student_id", "department", "semester", "requires_ground_floor"),
    "subjects": ("exam_id", "department", "semester", "subject_name", "duration_minutes"),
    "registrations": ("student_id", "exam_id"),
    "personnel": (
        "person_id",
        "designation",
        "department",
        "requires_ground_floor",
        "regular_quota",
        "reserve_quota",
    ),
    "personnel_availability": ("person_id", "slot_id", "available"),
    "personnel_unavailability": ("person_id", "start_date", "end_date", "scope"),
    "rooms": (
        "room_id",
        "building",
        "floor",
        "exam_capacity",
        "rows",
        "columns",
        "accessible",
        "room_type",
        "required_tas",
    ),
    "seats": ("room_id", "seat_id", "row", "column"),
    "room_availability": ("room_id", "slot_id", "available"),
    "exam_days": ("date", "is_exam_day"),
    "slots": ("slot_id", "date", "start_time", "end_time"),
    "policy": ("parameter", "value"),
}

PRIMARY_KEY_DEFINITIONS: dict[str, tuple[str, ...]] = {
    "departments": ("department",),
    "cohorts": ("department", "semester"),
    "students": ("student_id",),
    "subjects": ("exam_id",),
    "registrations": ("student_id", "exam_id"),
    "personnel": ("person_id",),
    "personnel_availability": ("person_id", "slot_id"),
    "personnel_unavailability": ("person_id", "start_date", "end_date", "scope"),
    "rooms": ("room_id",),
    "seats": ("room_id", "seat_id"),
    "room_availability": ("room_id", "slot_id"),
    "exam_days": ("date",),
    "slots": ("slot_id",),
    "policy": ("parameter",),
}

DOCUMENTED_FOREIGN_KEYS: tuple[tuple[str, tuple[str, ...], str, tuple[str, ...]], ...] = (
    ("cohorts", ("department",), "departments", ("department",)),
    ("students", ("department",), "departments", ("department",)),
    ("students", ("department", "semester"), "cohorts", ("department", "semester")),
    ("subjects", ("department",), "departments", ("department",)),
    ("subjects", ("department", "semester"), "cohorts", ("department", "semester")),
    ("registrations", ("student_id",), "students", ("student_id",)),
    ("registrations", ("exam_id",), "subjects", ("exam_id",)),
    ("personnel", ("department",), "departments", ("department",)),
    ("personnel_availability", ("person_id",), "personnel", ("person_id",)),
    ("personnel_availability", ("slot_id",), "slots", ("slot_id",)),
    ("personnel_unavailability", ("person_id",), "personnel", ("person_id",)),
    ("seats", ("room_id",), "rooms", ("room_id",)),
    ("room_availability", ("room_id",), "rooms", ("room_id",)),
    ("room_availability", ("slot_id",), "slots", ("slot_id",)),
    ("slots", ("date",), "exam_days", ("date",)),
)

SUPPORTED_UNAVAILABILITY_SCOPES = frozenset({"full_day", "morning", "afternoon"})
_MORNING_CUTOFF = dt.time(12, 0)


@dataclass(frozen=True)
class ValidationCheckResult:
    """Result record for a single named validation check."""

    name: str
    passed: bool
    errors: list[dict[str, Any]] = field(default_factory=list)
    warnings: list[dict[str, Any]] = field(default_factory=list)
    details: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        """Serialize check result to a JSON-safe dictionary."""
        return {
            "name": self.name,
            "passed": self.passed,
            "error_count": len(self.errors),
            "warning_count": len(self.warnings),
            "errors": self.errors,
            "warnings": self.warnings,
            "details": self.details,
        }


@dataclass(frozen=True)
class ValidationReport:
    """Aggregated validation report across all Phase 2 dataset checks."""

    checks: list[ValidationCheckResult]
    table_statistics: dict[str, dict[str, Any]]
    referential_integrity_summary: dict[str, Any]
    availability_consistency_summary: dict[str, Any]
    aggregate_verification_summary: dict[str, Any]

    @property
    def total_checks(self) -> int:
        return len(self.checks)

    @property
    def passed_checks(self) -> int:
        return sum(1 for c in self.checks if c.passed)

    @property
    def failed_checks(self) -> int:
        return sum(1 for c in self.checks if not c.passed)

    @property
    def errors(self) -> list[dict[str, Any]]:
        collected: list[dict[str, Any]] = []
        for c in self.checks:
            for err in c.errors:
                collected.append({"check": c.name, **err})
        return collected

    @property
    def warnings(self) -> list[dict[str, Any]]:
        collected: list[dict[str, Any]] = []
        for c in self.checks:
            for warn in c.warnings:
                collected.append({"check": c.name, **warn})
        return collected

    @property
    def error_count(self) -> int:
        return sum(len(c.errors) for c in self.checks)

    @property
    def warning_count(self) -> int:
        return sum(len(c.warnings) for c in self.checks)

    @property
    def is_valid(self) -> bool:
        return self.failed_checks == 0 and self.error_count == 0

    def to_dict(self) -> dict[str, Any]:
        """Serialize the complete validation report to JSON-safe structure."""
        all_errors = self.errors
        all_warnings = self.warnings
        return {
            "is_valid": self.is_valid,
            "total_checks": self.total_checks,
            "passed_checks": self.passed_checks,
            "failed_checks": self.failed_checks,
            "error_count": len(all_errors),
            "warning_count": len(all_warnings),
            "errors": all_errors,
            "warnings": all_warnings,
            "table_statistics": self.table_statistics,
            "referential_integrity_summary": self.referential_integrity_summary,
            "availability_consistency_summary": self.availability_consistency_summary,
            "aggregate_verification_summary": self.aggregate_verification_summary,
            "checks": [c.to_dict() for c in self.checks],
        }


def _to_json_value(value: Any) -> Any:
    if isinstance(value, (dt.date, dt.time)):
        return value.isoformat()
    if pd.isna(value):
        return None
    if hasattr(value, "item"):
        return value.item()
    return value


def validate_required_columns(
    tables: Mapping[str, pd.DataFrame],
    required_columns: Mapping[str, Sequence[str]] = REQUIRED_TABLE_COLUMNS,
) -> ValidationCheckResult:
    """Verify every required table and its mandatory columns exist."""
    errors: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []
    extra_columns: dict[str, list[str]] = {}

    for table_name, expected_cols in required_columns.items():
        if table_name not in tables:
            errors.append(
                {"table": table_name, "message": f"Required table '{table_name}' is missing."}
            )
            continue
        actual_cols = list(tables[table_name].columns)
        missing = [col for col in expected_cols if col not in actual_cols]
        if missing:
            errors.append(
                {
                    "table": table_name,
                    "missing_columns": missing,
                    "message": f"Table '{table_name}' missing columns: {missing}",
                }
            )
        extras = [col for col in actual_cols if col not in expected_cols]
        if extras:
            extra_columns[table_name] = extras
            warnings.append(
                {
                    "table": table_name,
                    "extra_columns": extras,
                    "message": f"Table '{table_name}' has extra columns: {extras}",
                }
            )

    return ValidationCheckResult(
        name="required_columns",
        passed=len(errors) == 0,
        errors=errors,
        warnings=warnings,
        details={
            "checked_tables": len(required_columns),
            "extra_columns": extra_columns,
        },
    )


def validate_primary_keys(
    tables: Mapping[str, pd.DataFrame],
    primary_keys: Mapping[str, Sequence[str]] = PRIMARY_KEY_DEFINITIONS,
) -> ValidationCheckResult:
    """Validate non-nullness and uniqueness of declared primary keys."""
    errors: list[dict[str, Any]] = []
    checked: dict[str, list[str]] = {}

    for table_name, pk_cols in primary_keys.items():
        if table_name not in tables:
            errors.append(
                {"table": table_name, "message": f"Table '{table_name}' missing for PK check."}
            )
            continue
        df = tables[table_name]
        pk_list = list(pk_cols)
        checked[table_name] = pk_list

        missing_pk_cols = [c for c in pk_list if c not in df.columns]
        if missing_pk_cols:
            errors.append(
                {
                    "table": table_name,
                    "columns": pk_list,
                    "message": f"PK column(s) missing in '{table_name}': {missing_pk_cols}",
                }
            )
            continue

        null_counts = {c: int(df[c].isna().sum()) for c in pk_list if df[c].isna().any()}
        if null_counts:
            errors.append(
                {
                    "table": table_name,
                    "columns": pk_list,
                    "null_counts": null_counts,
                    "message": f"Primary key columns contain nulls in '{table_name}': {null_counts}",
                }
            )

        dup_mask = df.duplicated(subset=pk_list, keep=False)
        if dup_mask.any():
            dup_samples = [
                {col: _to_json_value(val) for col, val in row.items()}
                for row in df.loc[dup_mask, pk_list].drop_duplicates().head(5).to_dict("records")
            ]
            errors.append(
                {
                    "table": table_name,
                    "columns": pk_list,
                    "duplicate_row_count": int(df.duplicated(subset=pk_list).sum()),
                    "sample_duplicates": dup_samples,
                    "message": f"Duplicate primary key(s) in '{table_name}' on {pk_list}.",
                }
            )

    return ValidationCheckResult(
        name="primary_keys",
        passed=len(errors) == 0,
        errors=errors,
        details={"primary_keys": checked},
    )


def validate_foreign_keys(
    tables: Mapping[str, pd.DataFrame],
    relationships: Sequence[
        tuple[str, Sequence[str], str, Sequence[str]]
    ] = DOCUMENTED_FOREIGN_KEYS,
) -> ValidationCheckResult:
    """Validate all documented single-column and composite foreign keys."""
    errors: list[dict[str, Any]] = []
    fk_results: list[dict[str, Any]] = []

    try:
        fk_results = inspect_foreign_keys(tables, relationships=relationships)
    except KeyError as exc:
        errors.append({"message": f"Foreign key structure error: {exc}"})
        return ValidationCheckResult(
            name="foreign_keys",
            passed=False,
            errors=errors,
            details={"relationships": []},
        )

    for fk in fk_results:
        if not fk["is_valid"]:
            errors.append(
                {
                    "referencing_table": fk["referencing_table"],
                    "referencing_columns": fk["referencing_columns"],
                    "referenced_table": fk["referenced_table"],
                    "referenced_columns": fk["referenced_columns"],
                    "invalid_reference_count": fk["invalid_reference_count"],
                    "invalid_sample_values": [
                        _to_json_value(v) if not isinstance(v, list) else [_to_json_value(x) for x in v]
                        for v in fk["invalid_sample_values"]
                    ],
                    "message": (
                        f"Invalid FK references from {fk['referencing_table']}"
                        f"({fk['referencing_columns']}) -> {fk['referenced_table']}"
                        f"({fk['referenced_columns']}): {fk['invalid_reference_count']} row(s)."
                    ),
                }
            )

    return ValidationCheckResult(
        name="foreign_keys",
        passed=len(errors) == 0,
        errors=errors,
        details={
            "total_relationships": len(fk_results),
            "valid_relationships": sum(1 for fk in fk_results if fk["is_valid"]),
            "invalid_relationships": sum(1 for fk in fk_results if not fk["is_valid"]),
            "relationships": fk_results,
        },
    )


def validate_cohort_consistency(
    tables: Mapping[str, pd.DataFrame],
) -> ValidationCheckResult:
    """Verify every registration's student cohort matches the subject cohort."""
    errors: list[dict[str, Any]] = []
    regs = tables["registrations"]
    students = tables["students"][["student_id", "department", "semester"]]
    subjects = tables["subjects"][["exam_id", "department", "semester"]]

    merged = regs.merge(students, on="student_id", how="left").merge(
        subjects,
        on="exam_id",
        how="left",
        suffixes=("_student", "_subject"),
    )

    missing_join = merged[
        merged["department_student"].isna() | merged["department_subject"].isna()
    ]
    if not missing_join.empty:
        errors.append(
            {
                "unresolvable_count": int(len(missing_join)),
                "sample": missing_join[["student_id", "exam_id"]].head(5).to_dict("records"),
                "message": "Some registrations reference missing student or subject records.",
            }
        )

    resolvable = merged.dropna(subset=["department_student", "department_subject"])
    mismatch_mask = (
        resolvable["department_student"] != resolvable["department_subject"]
    ) | (resolvable["semester_student"] != resolvable["semester_subject"])

    mismatches = resolvable.loc[mismatch_mask]
    if not mismatches.empty:
        sample = [
            {col: _to_json_value(val) for col, val in rec.items()}
            for rec in mismatches.head(10).to_dict("records")
        ]
        errors.append(
            {
                "mismatch_count": int(len(mismatches)),
                "sample_mismatches": sample,
                "message": (
                    f"Found {len(mismatches)} registration(s) where student "
                    "(department, semester) does not match subject (department, semester)."
                ),
            }
        )

    return ValidationCheckResult(
        name="cohort_consistency",
        passed=len(errors) == 0,
        errors=errors,
        details={
            "registrations_checked": int(len(regs)),
            "mismatch_count": int(len(mismatches)),
        },
    )


def validate_registrations(
    tables: Mapping[str, pd.DataFrame],
) -> ValidationCheckResult:
    """Validate registration integrity, coverage, and cohort alignment."""
    errors: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []

    regs = tables["registrations"]
    students = tables["students"]
    subjects = tables["subjects"]

    if regs.empty:
        errors.append({"message": "registrations table is empty."})

    dup_count = int(regs.duplicated(subset=["student_id", "exam_id"]).sum())
    if dup_count > 0:
        errors.append(
            {
                "duplicate_count": dup_count,
                "message": f"registrations contains {dup_count} duplicate (student_id, exam_id) pair(s).",
            }
        )

    valid_students = set(students["student_id"])
    valid_exams = set(subjects["exam_id"])
    bad_students = sorted(set(regs["student_id"]) - valid_students)
    bad_exams = sorted(set(regs["exam_id"]) - valid_exams)
    if bad_students:
        errors.append(
            {
                "invalid_student_ids": bad_students[:10],
                "message": f"registrations references {len(bad_students)} unknown student_id(s).",
            }
        )
    if bad_exams:
        errors.append(
            {
                "invalid_exam_ids": bad_exams[:10],
                "message": f"registrations references {len(bad_exams)} unknown exam_id(s).",
            }
        )

    unregistered_students = sorted(valid_students - set(regs["student_id"]))
    unregistered_exams = sorted(valid_exams - set(regs["exam_id"]))
    if unregistered_students:
        warnings.append(
            {
                "unregistered_student_count": len(unregistered_students),
                "sample": unregistered_students[:10],
                "message": f"{len(unregistered_students)} student(s) have zero registrations.",
            }
        )
    if unregistered_exams:
        warnings.append(
            {
                "unregistered_exam_count": len(unregistered_exams),
                "sample": unregistered_exams[:10],
                "message": f"{len(unregistered_exams)} subject(s) have zero registrations.",
            }
        )

    cohort_result = validate_cohort_consistency(tables)
    errors.extend(cohort_result.errors)

    return ValidationCheckResult(
        name="registrations",
        passed=len(errors) == 0,
        errors=errors,
        warnings=warnings,
        details={
            "total_registrations": int(len(regs)),
            "distinct_students": int(regs["student_id"].nunique()),
            "distinct_exams": int(regs["exam_id"].nunique()),
            "cohort_mismatches": cohort_result.details.get("mismatch_count", 0),
        },
    )


def validate_availability(
    tables: Mapping[str, pd.DataFrame],
) -> ValidationCheckResult:
    """Validate authoritative personnel and room slot availability matrices."""
    errors: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []

    personnel_ids = set(tables["personnel"]["person_id"])
    room_ids = set(tables["rooms"]["room_id"])
    slot_ids = set(tables["slots"]["slot_id"])

    pa = tables["personnel_availability"]
    ra = tables["room_availability"]

    bad_pa_persons = sorted(set(pa["person_id"]) - personnel_ids)
    bad_pa_slots = sorted(set(pa["slot_id"]) - slot_ids)
    if bad_pa_persons:
        errors.append(
            {"invalid_person_ids": bad_pa_persons[:10], "message": "Unknown person_id in personnel_availability."}
        )
    if bad_pa_slots:
        errors.append(
            {"invalid_slot_ids": bad_pa_slots[:10], "message": "Unknown slot_id in personnel_availability."}
        )
    if not pa["available"].isin([True, False]).all():
        errors.append({"message": "personnel_availability.available must contain only boolean values."})

    expected_pa_pairs = len(personnel_ids) * len(slot_ids)
    actual_pa_pairs = len(pa[["person_id", "slot_id"]].drop_duplicates())
    if actual_pa_pairs != expected_pa_pairs:
        warnings.append(
            {
                "expected_pairs": expected_pa_pairs,
                "actual_pairs": actual_pa_pairs,
                "message": (
                    f"personnel_availability covers {actual_pa_pairs}/{expected_pa_pairs} "
                    "(person_id, slot_id) pairs."
                ),
            }
        )

    bad_ra_rooms = sorted(set(ra["room_id"]) - room_ids)
    bad_ra_slots = sorted(set(ra["slot_id"]) - slot_ids)
    if bad_ra_rooms:
        errors.append(
            {"invalid_room_ids": bad_ra_rooms[:10], "message": "Unknown room_id in room_availability."}
        )
    if bad_ra_slots:
        errors.append(
            {"invalid_slot_ids": bad_ra_slots[:10], "message": "Unknown slot_id in room_availability."}
        )
    if not ra["available"].isin([True, False]).all():
        errors.append({"message": "room_availability.available must contain only boolean values."})

    expected_ra_pairs = len(room_ids) * len(slot_ids)
    actual_ra_pairs = len(ra[["room_id", "slot_id"]].drop_duplicates())
    if actual_ra_pairs != expected_ra_pairs:
        warnings.append(
            {
                "expected_pairs": expected_ra_pairs,
                "actual_pairs": actual_ra_pairs,
                "message": (
                    f"room_availability covers {actual_ra_pairs}/{expected_ra_pairs} "
                    "(room_id, slot_id) pairs."
                ),
            }
        )

    return ValidationCheckResult(
        name="availability",
        passed=len(errors) == 0,
        errors=errors,
        warnings=warnings,
        details={
            "personnel_availability_rows": int(len(pa)),
            "personnel_available_slots": int(pa["available"].sum()),
            "personnel_unavailable_slots": int((~pa["available"]).sum()),
            "room_availability_rows": int(len(ra)),
            "room_available_slots": int(ra["available"].sum()),
            "room_unavailable_slots": int((~ra["available"]).sum()),
        },
    )


def validate_date_ranges(
    tables: Mapping[str, pd.DataFrame],
) -> ValidationCheckResult:
    """Validate slot calendar alignment, time order, and unavailability ranges."""
    errors: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []

    exam_days = tables["exam_days"]
    slots = tables["slots"]
    unavail = tables["personnel_unavailability"]

    active_dates = set(exam_days.loc[exam_days["is_exam_day"], "date"])
    inactive_dates = set(exam_days.loc[~exam_days["is_exam_day"], "date"])
    all_calendar_dates = set(exam_days["date"])

    slot_dates = set(slots["date"])
    inactive_slot_dates = sorted(slot_dates & inactive_dates)
    if inactive_slot_dates:
        errors.append(
            {
                "inactive_dates": [d.isoformat() for d in inactive_slot_dates],
                "message": "Inactive calendar dates were assigned examination slots.",
            }
        )

    outside_slot_dates = sorted(slot_dates - all_calendar_dates)
    if outside_slot_dates:
        errors.append(
            {
                "unknown_dates": [d.isoformat() for d in outside_slot_dates],
                "message": "slots.date contains dates missing from exam_days.",
            }
        )

    bad_time_order = slots[slots["start_time"] >= slots["end_time"]]
    if not bad_time_order.empty:
        errors.append(
            {
                "slot_ids": bad_time_order["slot_id"].tolist(),
                "message": "slots must satisfy start_time < end_time.",
            }
        )

    bad_ranges = unavail[unavail["start_date"] > unavail["end_date"]]
    if not bad_ranges.empty:
        errors.append(
            {
                "invalid_rows": [
                    {col: _to_json_value(v) for col, v in rec.items()}
                    for rec in bad_ranges.to_dict("records")
                ],
                "message": "personnel_unavailability has rows with start_date > end_date.",
            }
        )

    invalid_scopes = sorted(set(unavail["scope"]) - SUPPORTED_UNAVAILABILITY_SCOPES)
    if invalid_scopes:
        errors.append(
            {
                "invalid_scopes": invalid_scopes,
                "message": (
                    f"Unsupported unavailability scope(s): {invalid_scopes}. "
                    f"Supported: {sorted(SUPPORTED_UNAVAILABILITY_SCOPES)}"
                ),
            }
        )

    if not exam_days.empty:
        min_cal = min(all_calendar_dates)
        max_cal = max(all_calendar_dates)
        out_of_window = unavail[
            (unavail["end_date"] < min_cal) | (unavail["start_date"] > max_cal)
        ]
        if not out_of_window.empty:
            warnings.append(
                {
                    "count": int(len(out_of_window)),
                    "message": "Some unavailability records fall completely outside exam_days window.",
                }
            )

    # Detect overlapping or nested unavailability intervals per person.
    overlaps: list[dict[str, Any]] = []
    for person_id, group in unavail.groupby("person_id", sort=True):
        if len(group) < 2:
            continue
        ordered = group.sort_values(["start_date", "end_date"]).to_dict("records")
        for i in range(len(ordered) - 1):
            curr_rec = ordered[i]
            next_rec = ordered[i + 1]
            if next_rec["start_date"] <= curr_rec["end_date"]:
                overlaps.append(
                    {
                        "person_id": str(person_id),
                        "interval_a": {
                            "start_date": curr_rec["start_date"].isoformat(),
                            "end_date": curr_rec["end_date"].isoformat(),
                            "scope": str(curr_rec["scope"]),
                        },
                        "interval_b": {
                            "start_date": next_rec["start_date"].isoformat(),
                            "end_date": next_rec["end_date"].isoformat(),
                            "scope": str(next_rec["scope"]),
                        },
                    }
                )
    if overlaps:
        warnings.append(
            {
                "overlapping_interval_count": len(overlaps),
                "overlaps": overlaps,
                "message": (
                    f"Found {len(overlaps)} overlapping/nested unavailability interval pair(s); "
                    "union semantics apply."
                ),
            }
        )

    # Note intervals touching only non-exam dates.
    weekend_only_rows = 0
    for rec in unavail.itertuples(index=False):
        has_active = any(
            rec.start_date <= d <= rec.end_date for d in active_dates
        )
        if not has_active:
            weekend_only_rows += 1
    if weekend_only_rows > 0:
        warnings.append(
            {
                "non_exam_day_only_intervals": weekend_only_rows,
                "message": (
                    f"{weekend_only_rows} unavailability row(s) span only inactive "
                    "(non-exam) calendar dates."
                ),
            }
        )

    return ValidationCheckResult(
        name="date_ranges",
        passed=len(errors) == 0,
        errors=errors,
        warnings=warnings,
        details={
            "active_exam_days": len(active_dates),
            "inactive_calendar_days": len(inactive_dates),
            "total_slots": int(len(slots)),
            "unavailability_rows": int(len(unavail)),
            "overlapping_intervals": len(overlaps),
            "non_exam_day_only_intervals": weekend_only_rows,
        },
    )


def validate_seat_identity(
    tables: Mapping[str, pd.DataFrame],
) -> ValidationCheckResult:
    """Validate composite (room_id, seat_id) identity and grid coordinates."""
    errors: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []

    rooms = tables["rooms"]
    seats = tables["seats"]

    dup_room_seat = seats.duplicated(subset=["room_id", "seat_id"])
    if dup_room_seat.any():
        errors.append(
            {
                "duplicate_count": int(dup_room_seat.sum()),
                "message": "Duplicate (room_id, seat_id) pairs found in seats.",
            }
        )

    dup_coords = seats.duplicated(subset=["room_id", "row", "column"])
    if dup_coords.any():
        errors.append(
            {
                "duplicate_count": int(dup_coords.sum()),
                "message": "Duplicate (room_id, row, column) coordinates found in seats.",
            }
        )

    # Check if seat_id repeats across rooms (expected informational warning).
    seat_id_global_dups = int(seats["seat_id"].duplicated().sum())
    if seat_id_global_dups > 0:
        warnings.append(
            {
                "repeated_seat_id_rows": seat_id_global_dups,
                "message": (
                    "seat_id is repeated across rooms (expected); always key seats by (room_id, seat_id)."
                ),
            }
        )

    merged = seats.merge(
        rooms[["room_id", "rows", "columns", "exam_capacity"]],
        on="room_id",
        how="left",
    )
    missing_room = merged[merged["rows"].isna()]
    if not missing_room.empty:
        errors.append(
            {
                "unknown_room_ids": sorted(missing_room["room_id"].unique().tolist()),
                "message": "seats references unknown room_id(s).",
            }
        )

    valid_merged = merged.dropna(subset=["rows", "columns"])
    out_of_bounds = valid_merged[
        (valid_merged["row"] < 1)
        | (valid_merged["row"] > valid_merged["rows"])
        | (valid_merged["column"] < 1)
        | (valid_merged["column"] > valid_merged["columns"])
    ]
    if not out_of_bounds.empty:
        errors.append(
            {
                "out_of_bounds_count": int(len(out_of_bounds)),
                "sample": out_of_bounds[["room_id", "seat_id", "row", "column"]]
                .head(5)
                .to_dict("records"),
                "message": "Seat row/column coordinates exceed room grid dimensions.",
            }
        )

    seat_counts = seats.groupby("room_id").size()
    capacity_mismatches: list[dict[str, Any]] = []
    for rec in rooms.itertuples(index=False):
        actual_seats = int(seat_counts.get(rec.room_id, 0))
        grid_cap = int(rec.rows * rec.columns)
        if actual_seats != int(rec.exam_capacity) or grid_cap != int(rec.exam_capacity):
            capacity_mismatches.append(
                {
                    "room_id": str(rec.room_id),
                    "exam_capacity": int(rec.exam_capacity),
                    "grid_rows_x_cols": grid_cap,
                    "actual_seat_rows": actual_seats,
                }
            )
    if capacity_mismatches:
        errors.append(
            {
                "mismatches": capacity_mismatches,
                "message": "Room exam_capacity, rows*columns, or seat counts do not match.",
            }
        )

    return ValidationCheckResult(
        name="seat_identity",
        passed=len(errors) == 0,
        errors=errors,
        warnings=warnings,
        details={
            "total_seats": int(len(seats)),
            "unique_seat_id_strings": int(seats["seat_id"].nunique()),
            "rooms_checked": int(len(rooms)),
        },
    )


def validate_policy(
    policy: PolicyConfig,
    tables: Mapping[str, pd.DataFrame] | None = None,
) -> ValidationCheckResult:
    """Validate parsed policy parameters and cross-check against calendar/rooms."""
    errors: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []

    missing = [p for p in DEFAULT_REQUIRED_POLICY_PARAMETERS if p not in policy]
    if missing:
        errors.append(
            {
                "missing_parameters": missing,
                "message": f"Policy configuration missing required parameter(s): {missing}",
            }
        )

    positive_int_params = (
        "exam_calendar_days",
        "slots_per_day",
        "faculty_per_regular_room",
        "ta_students_per_assistant",
        "min_departments_per_regular_room",
    )
    for param_name in positive_int_params:
        val = policy.get(param_name)
        if val is not None and (not isinstance(val, int) or isinstance(val, bool) or val <= 0):
            errors.append(
                {
                    "parameter": param_name,
                    "value": _to_json_value(val),
                    "message": f"Policy parameter '{param_name}' must be a positive integer.",
                }
            )

    non_negative_int_params = (
        "faculty_per_sick_room",
        "ta_per_sick_room",
        "ta_max_workload_difference",
        "min_reserve_faculty_per_active_slot",
        "max_reserve_faculty_per_active_slot",
        "ground_floor_number",
    )
    for param_name in non_negative_int_params:
        val = policy.get(param_name)
        if val is not None and (not isinstance(val, int) or isinstance(val, bool) or val < 0):
            errors.append(
                {
                    "parameter": param_name,
                    "value": _to_json_value(val),
                    "message": f"Policy parameter '{param_name}' must be a non-negative integer.",
                }
            )

    min_res = policy.get("min_reserve_faculty_per_active_slot")
    max_res = policy.get("max_reserve_faculty_per_active_slot")
    if (
        isinstance(min_res, int)
        and isinstance(max_res, int)
        and min_res > max_res
    ):
        errors.append(
            {
                "min_reserve_faculty_per_active_slot": min_res,
                "max_reserve_faculty_per_active_slot": max_res,
                "message": "min_reserve_faculty_per_active_slot exceeds max_reserve_faculty_per_active_slot.",
            }
        )

    if tables is not None:
        if "exam_days" in tables and not tables["exam_days"].empty:
            cal_dates = sorted(tables["exam_days"]["date"].tolist())
            start_date = policy.get("exam_start_date")
            cal_days = policy.get("exam_calendar_days")
            if isinstance(start_date, dt.date) and cal_dates[0] != start_date:
                errors.append(
                    {
                        "policy_exam_start_date": start_date.isoformat(),
                        "actual_first_exam_day": cal_dates[0].isoformat(),
                        "message": "exam_days first date does not match policy.exam_start_date.",
                    }
                )
            if isinstance(cal_days, int) and len(cal_dates) != cal_days:
                errors.append(
                    {
                        "policy_exam_calendar_days": cal_days,
                        "actual_exam_days_rows": len(cal_dates),
                        "message": "exam_days row count does not match policy.exam_calendar_days.",
                    }
                )

        if "rooms" in tables and "reserve_base" in policy:
            reserve_base = str(policy.value("reserve_base"))
            if reserve_base not in set(tables["rooms"]["room_id"]):
                errors.append(
                    {
                        "reserve_base": reserve_base,
                        "message": f"policy.reserve_base '{reserve_base}' not found in rooms.room_id.",
                    }
                )

    return ValidationCheckResult(
        name="policy",
        passed=len(errors) == 0,
        errors=errors,
        warnings=warnings,
        details={"parameter_count": len(policy.parameters)},
    )


def verify_unavailability_consistency(
    personnel_unavailability_df: pd.DataFrame,
    slots_df: pd.DataFrame,
    personnel_availability_df: pd.DataFrame,
) -> ValidationCheckResult:
    """Independently check personnel_unavailability against authoritative personnel_availability.

    Expands inclusive unavailability intervals over ``slots_df`` using union
    semantics and compares against ``available == False`` entries in
    ``personnel_availability_df`` without modifying the authoritative matrix.
    """
    errors: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []

    slots_by_date: dict[dt.date, list[tuple[str, dt.time]]] = {}
    for rec in slots_df.itertuples(index=False):
        slots_by_date.setdefault(rec.date, []).append((str(rec.slot_id), rec.start_time))

    expected_unavailable: set[tuple[str, str]] = set()
    invalid_rows = 0

    for rec in personnel_unavailability_df.itertuples(index=False):
        if rec.start_date > rec.end_date or rec.scope not in SUPPORTED_UNAVAILABILITY_SCOPES:
            invalid_rows += 1
            continue
        cursor = rec.start_date
        while cursor <= rec.end_date:
            day_slots = slots_by_date.get(cursor)
            if day_slots:
                for slot_id, start_time in day_slots:
                    if rec.scope == "full_day":
                        expected_unavailable.add((str(rec.person_id), slot_id))
                    elif rec.scope == "morning" and start_time < _MORNING_CUTOFF:
                        expected_unavailable.add((str(rec.person_id), slot_id))
                    elif rec.scope == "afternoon" and start_time >= _MORNING_CUTOFF:
                        expected_unavailable.add((str(rec.person_id), slot_id))
            cursor += dt.timedelta(days=1)

    actual_unavailable: set[tuple[str, str]] = set(
        zip(
            personnel_availability_df.loc[~personnel_availability_df["available"], "person_id"].astype(str),
            personnel_availability_df.loc[~personnel_availability_df["available"], "slot_id"].astype(str),
        )
    )

    missing_from_matrix = sorted(expected_unavailable - actual_unavailable)
    extra_in_matrix = sorted(actual_unavailable - expected_unavailable)
    mismatch_count = len(missing_from_matrix) + len(extra_in_matrix)

    if invalid_rows > 0:
        errors.append(
            {
                "invalid_unavailability_rows": invalid_rows,
                "message": f"Skipped {invalid_rows} invalid unavailability row(s) during consistency check.",
            }
        )

    if mismatch_count > 0:
        warnings.append(
            {
                "missing_from_matrix_count": len(missing_from_matrix),
                "extra_in_matrix_count": len(extra_in_matrix),
                "missing_from_matrix_sample": [list(pair) for pair in missing_from_matrix[:10]],
                "extra_in_matrix_sample": [list(pair) for pair in extra_in_matrix[:10]],
                "message": (
                    f"Detected {mismatch_count} discrepancy(ies) between personnel_unavailability "
                    "and authoritative personnel_availability."
                ),
            }
        )

    return ValidationCheckResult(
        name="unavailability_consistency",
        passed=len(errors) == 0 and mismatch_count == 0,
        errors=errors,
        warnings=warnings,
        details={
            "expected_unavailable_count": len(expected_unavailable),
            "actual_unavailable_count": len(actual_unavailable),
            "missing_from_matrix_count": len(missing_from_matrix),
            "extra_in_matrix_count": len(extra_in_matrix),
            "mismatch_count": mismatch_count,
            "is_consistent": mismatch_count == 0 and invalid_rows == 0,
            "authoritative_source": "personnel_availability",
        },
    )


def validate_derived_aggregates(
    tables: Mapping[str, pd.DataFrame],
    policy: PolicyConfig,
) -> ValidationCheckResult:
    """Independently recompute and verify derived aggregate/policy columns."""
    errors: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []

    students = tables["students"]
    departments = tables["departments"]
    cohorts = tables["cohorts"]
    rooms = tables["rooms"]

    # A. Department student_count
    actual_dept_counts = students.groupby("department").size().to_dict()
    dept_discrepancies: list[dict[str, Any]] = []
    for rec in departments.itertuples(index=False):
        computed = int(actual_dept_counts.get(rec.department, 0))
        if int(rec.student_count) != computed:
            dept_discrepancies.append(
                {
                    "department": str(rec.department),
                    "reported_student_count": int(rec.student_count),
                    "computed_student_count": computed,
                }
            )
    if dept_discrepancies:
        errors.append(
            {
                "discrepancies": dept_discrepancies,
                "message": "departments.student_count disagrees with students.csv counts.",
            }
        )

    # B. Cohort student_count
    actual_cohort_counts = students.groupby(["department", "semester"]).size().to_dict()
    cohort_discrepancies: list[dict[str, Any]] = []
    for rec in cohorts.itertuples(index=False):
        computed = int(actual_cohort_counts.get((rec.department, int(rec.semester)), 0))
        if int(rec.student_count) != computed:
            cohort_discrepancies.append(
                {
                    "department": str(rec.department),
                    "semester": int(rec.semester),
                    "reported_student_count": int(rec.student_count),
                    "computed_student_count": computed,
                }
            )
    if cohort_discrepancies:
        errors.append(
            {
                "discrepancies": cohort_discrepancies,
                "message": "cohorts.student_count disagrees with students.csv counts.",
            }
        )

    # C. Room required_tas & D. Room accessibility
    ta_divisor = int(policy.value("ta_students_per_assistant"))
    ta_sick = int(policy.value("ta_per_sick_room"))
    ground_floor_num = int(policy.value("ground_floor_number"))

    ta_discrepancies: list[dict[str, Any]] = []
    acc_discrepancies: list[dict[str, Any]] = []
    for rec in rooms.itertuples(index=False):
        if str(rec.room_type).lower() == "sick":
            expected_tas = ta_sick
        else:
            expected_tas = math.ceil(int(rec.exam_capacity) / ta_divisor)
        if int(rec.required_tas) != expected_tas:
            ta_discrepancies.append(
                {
                    "room_id": str(rec.room_id),
                    "reported_required_tas": int(rec.required_tas),
                    "computed_required_tas": expected_tas,
                }
            )

        expected_accessible = int(rec.floor) == ground_floor_num
        if bool(rec.accessible) != expected_accessible:
            acc_discrepancies.append(
                {
                    "room_id": str(rec.room_id),
                    "floor": int(rec.floor),
                    "ground_floor_number": ground_floor_num,
                    "reported_accessible": bool(rec.accessible),
                    "expected_accessible": expected_accessible,
                }
            )

    if ta_discrepancies:
        errors.append(
            {
                "discrepancies": ta_discrepancies,
                "message": "rooms.required_tas disagrees with configured TA policy ratio.",
            }
        )
    if acc_discrepancies:
        errors.append(
            {
                "discrepancies": acc_discrepancies,
                "message": "rooms.accessible disagrees with floor == ground_floor_number.",
            }
        )

    return ValidationCheckResult(
        name="derived_aggregates",
        passed=len(errors) == 0,
        errors=errors,
        warnings=warnings,
        details={
            "department_count_checked": int(len(departments)),
            "department_discrepancies": len(dept_discrepancies),
            "cohort_count_checked": int(len(cohorts)),
            "cohort_discrepancies": len(cohort_discrepancies),
            "rooms_checked": int(len(rooms)),
            "ta_discrepancies": len(ta_discrepancies),
            "accessibility_discrepancies": len(acc_discrepancies),
        },
    )


def validate_dataset(
    tables: Mapping[str, pd.DataFrame],
    policy: PolicyConfig,
) -> ValidationReport:
    """Execute the full suite of Phase 2 structural and cross-table validators."""
    req_check = validate_required_columns(tables)
    checks: list[ValidationCheckResult] = [req_check]

    if req_check.passed:
        pk_check = validate_primary_keys(tables)
        fk_check = validate_foreign_keys(tables)
        reg_check = validate_registrations(tables)
        avail_check = validate_availability(tables)
        date_check = validate_date_ranges(tables)
        seat_check = validate_seat_identity(tables)
        policy_check = validate_policy(policy, tables=tables)
        unavail_check = verify_unavailability_consistency(
            tables["personnel_unavailability"],
            tables["slots"],
            tables["personnel_availability"],
        )
        agg_check = validate_derived_aggregates(tables, policy)

        # Explicitly surface personnel regular_quota intentional TA nulls & duty budget info.
        personnel_df = tables["personnel"]
        ta_mask = personnel_df["designation"] == "Teaching Assistant"
        ta_nulls = int(personnel_df.loc[ta_mask, "regular_quota"].isna().sum())
        non_ta_nulls = int(personnel_df.loc[~ta_mask, "regular_quota"].isna().sum())
        quota_errors: list[dict[str, Any]] = []
        quota_warnings: list[dict[str, Any]] = []
        if non_ta_nulls > 0:
            quota_errors.append(
                {
                    "non_ta_null_regular_quota": non_ta_nulls,
                    "message": "Non-TA faculty rows have missing regular_quota.",
                }
            )
        if ta_nulls > 0:
            quota_warnings.append(
                {
                    "ta_null_regular_quota": ta_nulls,
                    "message": (
                        f"Preserved {ta_nulls} intentional null regular_quota value(s) on "
                        "Teaching Assistant rows."
                    ),
                }
            )
        quota_check = ValidationCheckResult(
            name="personnel_quotas",
            passed=len(quota_errors) == 0,
            errors=quota_errors,
            warnings=quota_warnings,
            details={
                "faculty_count": int((~ta_mask).sum()),
                "ta_count": int(ta_mask.sum()),
                "ta_null_regular_quota": ta_nulls,
                "total_faculty_regular_quota": int(
                    personnel_df.loc[~ta_mask, "regular_quota"].sum()
                ),
                "total_reserve_quota": int(personnel_df["reserve_quota"].sum()),
            },
        )

        checks.extend(
            [
                pk_check,
                fk_check,
                reg_check,
                avail_check,
                date_check,
                seat_check,
                policy_check,
                unavail_check,
                agg_check,
                quota_check,
            ]
        )
        ref_summary = fk_check.details
        avail_summary = {
            **avail_check.details,
            "unavailability_consistency": unavail_check.details,
        }
        agg_summary = agg_check.details
    else:
        ref_summary = {"skipped": True}
        avail_summary = {"skipped": True}
        agg_summary = {"skipped": True}

    table_stats = {
        name: {
            "row_count": int(len(df)),
            "column_count": int(len(df.columns)),
            "null_cells": int(df.isna().sum().sum()),
            "dtypes": {str(col): str(dtype) for col, dtype in df.dtypes.items()},
        }
        for name, df in sorted(tables.items())
    }

    return ValidationReport(
        checks=checks,
        table_statistics=table_stats,
        referential_integrity_summary=ref_summary,
        availability_consistency_summary=avail_summary,
        aggregate_verification_summary=agg_summary,
    )
