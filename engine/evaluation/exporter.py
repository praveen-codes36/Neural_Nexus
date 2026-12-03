"""Deterministic CSV and JSON exports for Phase 7 final validation & evaluation reports."""

from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import Any

from engine.evaluation.models import FinalSystemResult

DEFAULT_PHASE7_OUTPUT_DIR = Path(__file__).resolve().parents[1] / "outputs" / "phase7"


def _write_csv(path: Path, fieldnames: list[str], rows: list[dict[str, Any]]) -> Path:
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


def export_final_reports(
    result: FinalSystemResult,
    output_dir: str | Path = DEFAULT_PHASE7_OUTPUT_DIR,
) -> dict[str, Path]:
    """Export final consolidated JSON report and CSV audit/metric tables."""
    out = Path(output_dir)
    out.mkdir(parents=True, exist_ok=True)
    paths: dict[str, Path] = {}

    paths["validation_checks_csv"] = _write_csv(
        out / "validation_checks.csv",
        [
            "check_id",
            "name",
            "category",
            "severity",
            "passed",
            "violation_count",
            "affected_exams",
            "affected_slots",
            "affected_rooms",
            "affected_personnel",
            "explanation",
            "suggested_correction",
        ],
        [c.to_dict() for c in result.validation.checks],
    )

    metrics_dict = result.optimization_metrics.to_dict()
    metric_rows: list[dict[str, Any]] = []
    for k, v in metrics_dict.items():
        if k == "score_breakdown" and isinstance(v, dict):
            for bk, bv in v.items():
                metric_rows.append({"metric": f"score_breakdown.{bk}", "value": bv})
        else:
            metric_rows.append({"metric": k, "value": v})

    paths["optimization_metrics_csv"] = _write_csv(
        out / "optimization_metrics.csv",
        ["metric", "value"],
        metric_rows,
    )

    json_path = out / "final_report.json"
    with json_path.open("w", encoding="utf-8") as fh:
        json.dump(result.to_dict(), fh, indent=2, sort_keys=False)
    paths["final_report_json"] = json_path

    return paths
