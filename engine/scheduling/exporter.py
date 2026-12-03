"""Structured formatting and deterministic CSV/JSON export for generated timetables."""

from __future__ import annotations

import csv
from pathlib import Path
from typing import Any
import json

from engine.scheduling.models import TimetableResult

DEFAULT_OUTPUT_DIR = Path(__file__).resolve().parents[1] / "outputs" / "phase5"


def export_timetable_csv(
    result: TimetableResult,
    output_path: str | Path,
) -> Path:
    """Export the chronological examination-wise timetable to CSV."""
    if not result.is_successful:
        raise ValueError(
            "Cannot export an unsuccessful or invalid timetable to CSV."
        )

    target = Path(output_path)
    target.parent.mkdir(parents=True, exist_ok=True)

    fieldnames = [
        "exam_id",
        "exam_code",
        "exam_name",
        "department",
        "semester",
        "duration_minutes",
        "date",
        "slot_id",
        "start_time",
        "end_time",
        "enrolled_students",
    ]
    with target.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames)
        writer.writeheader()
        for item in result.exam_schedule:
            writer.writerow(item.to_dict())
    return target


def export_timetable_json(
    result: TimetableResult,
    output_path: str | Path,
) -> Path:
    """Export the complete timetable result (day/session views, stats, metadata) to JSON."""
    if not result.is_successful:
        raise ValueError(
            "Cannot export an unsuccessful or invalid timetable to JSON."
        )

    target = Path(output_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(
        json.dumps(result.to_dict(), indent=2) + "\n",
        encoding="utf-8",
    )
    return target


def export_timetable_artifacts(
    result: TimetableResult,
    output_dir: str | Path = DEFAULT_OUTPUT_DIR,
) -> dict[str, Path]:
    """Export standard Phase 5 timetable artifacts (CSV + JSON) to ``output_dir``."""
    base_dir = Path(output_dir)
    csv_path = export_timetable_csv(result, base_dir / "exam_schedule.csv")
    json_path = export_timetable_json(result, base_dir / "exam_timetable.json")
    return {
        "csv": csv_path,
        "json": json_path,
    }
