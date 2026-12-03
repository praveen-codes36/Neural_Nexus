"""Transactional importer from Phase 2 ProcessedDataset into the database."""

from __future__ import annotations

from dataclasses import dataclass
import datetime as dt
from pathlib import Path
from typing import Any, Literal

import pandas as pd
from sqlalchemy import Engine, delete, func, insert, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from engine.data.loader import DEFAULT_DATASET_DIR
from engine.data.preprocessing import ProcessedDataset, preprocess_dataset
from engine.db.database import create_session_factory, get_engine, session_scope
from engine.db.init_db import init_db
from engine.db.models import (
    Base,
    Cohort,
    Department,
    ExamDay,
    Personnel,
    PersonnelAvailability,
    PersonnelUnavailability,
    PolicyEntry,
    Registration,
    Room,
    RoomAvailability,
    Seat,
    Slot,
    Student,
    Subject,
)

ImportMode = Literal["fail_if_exists", "skip_if_unchanged", "replace"]

TABLE_IMPORT_ORDER: tuple[tuple[str, type[Base]], ...] = (
    ("departments", Department),
    ("cohorts", Cohort),
    ("students", Student),
    ("subjects", Subject),
    ("registrations", Registration),
    ("personnel", Personnel),
    ("exam_days", ExamDay),
    ("slots", Slot),
    ("personnel_availability", PersonnelAvailability),
    ("personnel_unavailability", PersonnelUnavailability),
    ("rooms", Room),
    ("seats", Seat),
    ("room_availability", RoomAvailability),
    ("policy", PolicyEntry),
)


class ImportConflictError(RuntimeError):
    """Raised when importing into a non-empty database conflicts with import mode."""


class DatasetImportError(RuntimeError):
    """Raised when a transactional dataset import fails and is rolled back."""


@dataclass(frozen=True)
class ImportResult:
    """Summary of a completed or skipped Phase 2 database import."""

    status: str
    mode: str
    table_row_counts: dict[str, int]
    total_rows: int


def _convert_scalar(value: Any) -> Any:
    """Convert pandas/numpy scalars (including pd.NA) to native Python values."""
    if isinstance(value, (dt.datetime, dt.date, dt.time)):
        return value
    if pd.isna(value):
        return None
    if hasattr(value, "item"):
        return value.item()
    return value


def _dataframe_to_records(
    df: pd.DataFrame,
    model_cls: type[Base],
) -> list[dict[str, Any]]:
    """Extract native Python record dicts matching the ORM model's columns."""
    model_cols = [col.name for col in model_cls.__table__.columns]
    missing = [col for col in model_cols if col not in df.columns]
    if missing:
        raise DatasetImportError(
            f"Normalized DataFrame for '{model_cls.__tablename__}' is missing columns: {missing}"
        )
    subset = df[model_cols]
    return [
        {col: _convert_scalar(val) for col, val in zip(model_cols, row)}
        for row in subset.itertuples(index=False, name=None)
    ]


def _fetch_existing_counts(session: Session) -> dict[str, int]:
    """Count existing rows across all 14 institutional tables."""
    return {
        table_name: int(
            session.execute(select(func.count()).select_from(model_cls)).scalar_one()
        )
        for table_name, model_cls in TABLE_IMPORT_ORDER
    }


def _dataset_matches_database(
    session: Session,
    processed: ProcessedDataset,
    existing_counts: dict[str, int],
) -> bool:
    """Check whether non-empty database contents exactly match ``processed``."""
    for table_name, model_cls in TABLE_IMPORT_ORDER:
        df = processed.tables[table_name]
        if existing_counts[table_name] != len(df):
            return False
        db_rows = session.execute(select(model_cls)).scalars().all()
        pk_cols = [col.name for col in model_cls.__table__.primary_key.columns]
        db_by_pk = {
            tuple(getattr(row, col) for col in pk_cols): row.to_dict()
            for row in db_rows
        }
        expected_records = _dataframe_to_records(df, model_cls)
        if len(db_by_pk) != len(expected_records):
            return False
        for rec in expected_records:
            pk_key = tuple(rec[col] for col in pk_cols)
            if db_by_pk.get(pk_key) != rec:
                return False
    return True


def import_processed_dataset(
    processed: ProcessedDataset,
    *,
    database_url: str | None = None,
    engine: Engine | None = None,
    session_factory: sessionmaker[Session] | None = None,
    mode: ImportMode = "fail_if_exists",
) -> ImportResult:
    """Import a validated Phase 2 ``ProcessedDataset`` inside a single transaction.

    Modes:
        - ``fail_if_exists`` (default): refuses to overwrite non-empty tables.
        - ``skip_if_unchanged``: skips cleanly if stored records already match
          ``processed`` exactly; raises ``ImportConflictError`` if records differ.
        - ``replace``: explicitly clears existing rows in reverse dependency order
          and re-imports all 14 tables atomically.
    """
    if mode not in {"fail_if_exists", "skip_if_unchanged", "replace"}:
        raise ValueError(f"Unsupported import mode: {mode!r}")

    if not processed.validation.is_valid:
        raise DatasetImportError(
            "Cannot import a ProcessedDataset whose validation report has errors."
        )

    target_engine = engine or get_engine(database_url)
    init_db(engine=target_engine)
    factory = session_factory or create_session_factory(target_engine)

    try:
        with session_scope(factory) as session:
            existing_counts = _fetch_existing_counts(session)
            has_existing_data = any(count > 0 for count in existing_counts.values())

            if has_existing_data:
                if mode == "fail_if_exists":
                    non_empty = {k: v for k, v in existing_counts.items() if v > 0}
                    raise ImportConflictError(
                        "Database already contains existing records "
                        f"({non_empty}). Use mode='replace' for an explicit refresh."
                    )
                if mode == "skip_if_unchanged":
                    if _dataset_matches_database(session, processed, existing_counts):
                        return ImportResult(
                            status="skipped_unchanged",
                            mode=mode,
                            table_row_counts=existing_counts,
                            total_rows=sum(existing_counts.values()),
                        )
                    raise ImportConflictError(
                        "Database contains records that differ from the incoming dataset. "
                        "Use mode='replace' to perform an explicit transactional refresh."
                    )
                if mode == "replace":
                    for _, model_cls in reversed(TABLE_IMPORT_ORDER):
                        session.execute(delete(model_cls))

            imported_counts: dict[str, int] = {}
            for table_name, model_cls in TABLE_IMPORT_ORDER:
                df = processed.tables[table_name]
                records = _dataframe_to_records(df, model_cls)
                if records:
                    session.execute(insert(model_cls), records)
                actual_count = int(
                    session.execute(
                        select(func.count()).select_from(model_cls)
                    ).scalar_one()
                )
                if actual_count != len(df):
                    raise DatasetImportError(
                        f"Imported row count mismatch for '{table_name}': "
                        f"expected {len(df)}, got {actual_count}."
                    )
                imported_counts[table_name] = actual_count

        return ImportResult(
            status="replaced" if (has_existing_data and mode == "replace") else "imported",
            mode=mode,
            table_row_counts=imported_counts,
            total_rows=sum(imported_counts.values()),
        )
    except (ImportConflictError, DatasetImportError):
        raise
    except SQLAlchemyError as exc:
        raise DatasetImportError(
            f"Database import failed and was rolled back: {exc}"
        ) from exc


def import_dataset_from_dir(
    dataset_dir: str | Path = DEFAULT_DATASET_DIR,
    *,
    database_url: str | None = None,
    engine: Engine | None = None,
    mode: ImportMode = "fail_if_exists",
) -> tuple[ProcessedDataset, ImportResult]:
    """Run Phase 2 preprocessing on ``dataset_dir`` and import into the database."""
    processed = preprocess_dataset(dataset_dir)
    result = import_processed_dataset(
        processed,
        database_url=database_url,
        engine=engine,
        mode=mode,
    )
    return processed, result
