"""Phase 2 preprocessing orchestration and processed artifact export."""

from __future__ import annotations

from dataclasses import dataclass
import datetime as dt
import json
from pathlib import Path
from typing import Any

import pandas as pd

from engine.data.loader import (
    DEFAULT_DATASET_DIR,
    discover_dataset_files,
    load_csv,
)
from engine.data.mappings import OptimizationMappings, build_optimization_mappings
from engine.data.normalization import get_table_read_dtypes, normalize_all_tables
from engine.data.policy import PolicyConfig, load_policy
from engine.data.validators import ValidationReport, validate_dataset

DEFAULT_PROCESSED_DIR = Path(__file__).resolve().parent / "processed"

REQUIRED_DATASET_TABLES: tuple[str, ...] = (
    "cohorts",
    "departments",
    "exam_days",
    "personnel",
    "personnel_availability",
    "personnel_unavailability",
    "policy",
    "registrations",
    "room_availability",
    "rooms",
    "seats",
    "slots",
    "students",
    "subjects",
)


class DatasetValidationError(ValueError):
    """Raised when preprocessed dataset validation detects blocking errors."""


@dataclass(frozen=True)
class ProcessedDataset:
    """Structured Phase 2 output containing normalized tables, policy, and lookups."""

    tables: dict[str, pd.DataFrame]
    policy: PolicyConfig
    validation: ValidationReport
    mappings: OptimizationMappings
    metadata: dict[str, Any]


def _json_default(obj: Any) -> Any:
    """Serialize dates, times, sets, and numpy/pandas scalars deterministically."""
    if isinstance(obj, (dt.datetime, dt.date, dt.time)):
        return obj.isoformat()
    if isinstance(obj, set):
        return sorted(obj)
    if isinstance(obj, Path):
        return str(obj)
    if pd.isna(obj):
        return None
    if hasattr(obj, "item"):
        return obj.item()
    raise TypeError(f"Object of type {type(obj).__name__} is not JSON serializable")


def load_raw_dataset(
    dataset_dir: str | Path = DEFAULT_DATASET_DIR,
    *,
    required_tables: tuple[str, ...] = REQUIRED_DATASET_TABLES,
) -> dict[str, pd.DataFrame]:
    """Load all required institutional CSV tables using Phase 1 loader utilities.

    Preserves string identifiers (via per-table dtype hints) without modifying
    raw CSV files on disk.
    """
    expected_csvs = [f"{name}.csv" for name in required_tables]
    discovered = discover_dataset_files(
        dataset_dir,
        extensions=(".csv",),
        expected_files=expected_csvs,
    )

    tables: dict[str, pd.DataFrame] = {}
    for filename, path in discovered.items():
        table_name = Path(filename).stem
        id_dtypes = get_table_read_dtypes(table_name)
        tables[table_name] = load_csv(
            path,
            dtype=id_dtypes if id_dtypes else None,
        )
    return tables


def export_processed_artifacts(
    processed: ProcessedDataset,
    output_dir: str | Path = DEFAULT_PROCESSED_DIR,
    *,
    docs_dir: str | Path | None = None,
) -> dict[str, Path]:
    """Export normalized tables (Parquet) and JSON metadata/reports cleanly."""
    out_path = Path(output_dir)
    tables_dir = out_path / "tables"
    tables_dir.mkdir(parents=True, exist_ok=True)

    exported: dict[str, Path] = {}

    for table_name in sorted(processed.tables):
        df = processed.tables[table_name]
        table_path = tables_dir / f"{table_name}.parquet"
        df.to_parquet(table_path, index=False)
        exported[f"table:{table_name}"] = table_path

    policy_path = out_path / "policy.json"
    policy_path.write_text(
        json.dumps(processed.policy.to_dict(), indent=2, default=_json_default) + "\n",
        encoding="utf-8",
    )
    exported["policy"] = policy_path

    validation_payload = processed.validation.to_dict()
    validation_path = out_path / "validation_report.json"
    validation_path.write_text(
        json.dumps(validation_payload, indent=2, default=_json_default) + "\n",
        encoding="utf-8",
    )
    exported["validation_report"] = validation_path

    if docs_dir is not None:
        docs_report_path = Path(docs_dir) / "validation_report.json"
        docs_report_path.parent.mkdir(parents=True, exist_ok=True)
        docs_report_path.write_text(
            json.dumps(validation_payload, indent=2, default=_json_default) + "\n",
            encoding="utf-8",
        )
        exported["docs_validation_report"] = docs_report_path

    metadata_payload = {
        **processed.metadata,
        "exported_artifacts": {
            key: str(path) for key, path in sorted(exported.items())
        },
    }
    metadata_path = out_path / "metadata.json"
    metadata_path.write_text(
        json.dumps(metadata_payload, indent=2, default=_json_default) + "\n",
        encoding="utf-8",
    )
    exported["metadata"] = metadata_path

    return exported


def preprocess_dataset(
    dataset_dir: str | Path = DEFAULT_DATASET_DIR,
    *,
    output_dir: str | Path | None = None,
    docs_dir: str | Path | None = None,
    raise_on_error: bool = True,
) -> ProcessedDataset:
    """Run the full Phase 2 ingestion, normalization, validation, and mapping pipeline."""
    source_path = Path(dataset_dir)

    # 1. Load raw CSV tables
    raw_tables = load_raw_dataset(source_path)
    raw_row_counts = {name: int(len(df)) for name, df in sorted(raw_tables.items())}

    # 2. Normalize column data types
    normalized_tables = normalize_all_tables(raw_tables)
    normalized_row_counts = {
        name: int(len(df)) for name, df in sorted(normalized_tables.items())
    }

    # 3. Parse policy configuration
    policy = load_policy(normalized_tables["policy"])

    # 4-10. Execute full cross-table, availability, date, seat, and aggregate validation
    validation = validate_dataset(normalized_tables, policy)

    if raise_on_error and not validation.is_valid:
        error_msgs = "; ".join(err.get("message", str(err)) for err in validation.errors[:5])
        raise DatasetValidationError(
            f"Dataset validation failed with {len(validation.errors)} error(s): {error_msgs}"
        )

    # 11. Build optimization-ready lookup mappings
    mappings = build_optimization_mappings(normalized_tables)

    # 12. Assemble preprocessing metadata
    metadata: dict[str, Any] = {
        "phase": "phase_2_preprocessing",
        "source_dataset_dir": str(source_path),
        "artifact_format": "parquet",
        "table_count": len(normalized_tables),
        "raw_row_counts": raw_row_counts,
        "normalized_row_counts": normalized_row_counts,
        "total_rows": sum(normalized_row_counts.values()),
        "rows_preserved": raw_row_counts == normalized_row_counts,
        "mapping_summary": mappings.summary(),
        "validation_summary": {
            "is_valid": validation.is_valid,
            "total_checks": validation.total_checks,
            "passed_checks": validation.passed_checks,
            "failed_checks": validation.failed_checks,
            "error_count": len(validation.errors),
            "warning_count": len(validation.warnings),
        },
    }

    processed = ProcessedDataset(
        tables=normalized_tables,
        policy=policy,
        validation=validation,
        mappings=mappings,
        metadata=metadata,
    )

    if output_dir is not None:
        export_processed_artifacts(
            processed,
            output_dir=output_dir,
            docs_dir=docs_dir,
        )

    return processed
