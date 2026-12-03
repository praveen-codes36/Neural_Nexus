"""Deterministic CSV and JSON export utilities for Phase 6 resource allocations."""

from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import Any

from engine.allocation.models import AllocationResult

DEFAULT_OUTPUT_DIR = Path(__file__).resolve().parents[1] / "outputs" / "phase6"


def _write_csv(
    path: Path,
    fieldnames: list[str],
    rows: list[dict[str, Any]],
) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            serialized = {
                k: ";".join(str(x) for x in v) if isinstance(v, (list, tuple)) else v
                for k, v in row.items()
            }
            writer.writerow(serialized)
    return path


def export_allocation_artifacts(
    result: AllocationResult,
    output_dir: str | Path = DEFAULT_OUTPUT_DIR,
) -> dict[str, Path]:
    """Export all Phase 6 rosters, seating plans, and diagnostics to CSV and JSON."""
    if not result.is_successful:
        raise ValueError("Cannot export an unsuccessful or invalid allocation result.")

    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)

    paths: dict[str, Path] = {}

    paths["room_allocations_csv"] = _write_csv(
        out / "room_allocations.csv",
        [
            "exam_id",
            "room_id",
            "date",
            "slot_id",
            "student_count",
            "room_capacity",
            "occupied_seat_count",
            "department_count",
            "utilization_ratio",
        ],
        [r.to_dict() for r in result.exam_room_allocations],
    )

    paths["student_seating_plan_csv"] = _write_csv(
        out / "student_seating_plan.csv",
        [
            "student_id",
            "exam_id",
            "room_id",
            "seat_id",
            "row",
            "column",
            "department",
            "semester",
            "date",
            "slot_id",
        ],
        [s.to_dict() for s in result.student_seat_assignments],
    )

    paths["faculty_roster_csv"] = _write_csv(
        out / "faculty_roster.csv",
        [
            "person_id",
            "designation",
            "exam_id",
            "exam_ids",
            "room_id",
            "date",
            "slot_id",
            "duty_type",
        ],
        [f.to_dict() for f in result.regular_faculty_roster],
    )

    paths["reserve_roster_csv"] = _write_csv(
        out / "reserve_roster.csv",
        [
            "person_id",
            "designation",
            "date",
            "slot_id",
            "duty_type",
            "reserve_base_room_id",
            "reserve_category",
        ],
        [r.to_dict() for r in result.reserve_faculty_roster],
    )

    paths["sick_room_roster_csv"] = _write_csv(
        out / "sick_room_roster.csv",
        [
            "person_id",
            "designation",
            "duty_type",
            "sick_room_id",
            "date",
            "slot_id",
        ],
        [s.to_dict() for s in result.sick_room_roster],
    )

    paths["ta_roster_csv"] = _write_csv(
        out / "ta_roster.csv",
        [
            "person_id",
            "room_id",
            "exam_id",
            "exam_ids",
            "date",
            "slot_id",
            "workload_total",
        ],
        [t.to_dict() for t in result.ta_roster],
    )

    json_path = out / "allocation_summary.json"
    with json_path.open("w", encoding="utf-8") as fh:
        json.dump(result.to_dict(), fh, indent=2, sort_keys=False)
    paths["allocation_summary_json"] = json_path

    return paths
