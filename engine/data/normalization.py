"""Schema-aware deterministic data type normalization for ExamSync tables."""

from __future__ import annotations

from collections.abc import Callable, Mapping
import datetime as dt
import re
from typing import Any

import pandas as pd

_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_TIME_RE = re.compile(r"^\d{2}:\d{2}(:\d{2})?$")
_INT_RE = re.compile(r"^[+-]?\d+$")

_TRUE_TOKENS = {"1", "true", "yes"}
_FALSE_TOKENS = {"0", "false", "no"}


class DataNormalizationError(ValueError):
    """Raised when a column value cannot be safely normalized to its target type."""


def normalize_identifier_series(
    series: pd.Series,
    column_name: str,
    *,
    allow_nulls: bool = False,
) -> pd.Series:
    """Normalize an identifier column as trimmed strings without numeric coercion."""
    return normalize_string_series(
        series,
        column_name,
        allow_empty=False,
        allow_nulls=allow_nulls,
    )


def normalize_string_series(
    series: pd.Series,
    column_name: str,
    *,
    allow_empty: bool = False,
    allow_nulls: bool = False,
) -> pd.Series:
    """Trim whitespace and validate non-empty strings while preserving case."""
    null_mask = series.isna()
    if null_mask.any() and not allow_nulls:
        bad_idx = series.index[null_mask][:5].tolist()
        raise DataNormalizationError(
            f"Column '{column_name}' contains null values at indices {bad_idx}."
        )

    values: list[Any] = []
    for idx, val in series.items():
        if pd.isna(val):
            values.append(pd.NA)
            continue
        if isinstance(val, bool) or (
            isinstance(val, float) and val.is_integer() and not isinstance(val, int)
        ):
            raise DataNormalizationError(
                f"Column '{column_name}' has unexpected non-string value {val!r} at index {idx}."
            )
        text = str(val).strip()
        if not text and not allow_empty:
            raise DataNormalizationError(
                f"Column '{column_name}' contains an empty/whitespace string at index {idx}."
            )
        values.append(text)

    return pd.Series(values, index=series.index, dtype="string")


def normalize_integer_series(
    series: pd.Series,
    column_name: str,
    *,
    nullable: bool = False,
) -> pd.Series:
    """Normalize an integer column safely without coercing fractional or invalid values."""
    null_mask = series.isna()
    if null_mask.any() and not nullable:
        bad_idx = series.index[null_mask][:5].tolist()
        raise DataNormalizationError(
            f"Non-nullable integer column '{column_name}' contains nulls at indices {bad_idx}."
        )

    parsed: list[Any] = []
    for idx, val in series.items():
        if pd.isna(val):
            parsed.append(pd.NA)
            continue
        if isinstance(val, bool):
            raise DataNormalizationError(
                f"Integer column '{column_name}' received boolean {val!r} at index {idx}."
            )
        if isinstance(val, int):
            parsed.append(int(val))
            continue
        if isinstance(val, float):
            if not val.is_integer():
                raise DataNormalizationError(
                    f"Integer column '{column_name}' received non-integral float {val!r} at index {idx}."
                )
            parsed.append(int(val))
            continue

        text = str(val).strip()
        if not text:
            if nullable:
                parsed.append(pd.NA)
                continue
            raise DataNormalizationError(
                f"Non-nullable integer column '{column_name}' has blank string at index {idx}."
            )
        if _INT_RE.match(text):
            parsed.append(int(text))
            continue
        # Handle float-formatted integer strings such as '1.0' from CSVs.
        try:
            num = float(text)
        except ValueError as exc:
            raise DataNormalizationError(
                f"Integer column '{column_name}' has invalid value {val!r} at index {idx}."
            ) from exc
        if not num.is_integer():
            raise DataNormalizationError(
                f"Integer column '{column_name}' has non-integral value {val!r} at index {idx}."
            )
        parsed.append(int(num))

    target_dtype = "Int64" if nullable else "int64"
    return pd.Series(parsed, index=series.index, dtype=target_dtype)


def normalize_boolean_series(
    series: pd.Series,
    column_name: str,
) -> pd.Series:
    """Validate and convert binary/boolean representations to strict Python bool."""
    parsed: list[bool] = []
    for idx, val in series.items():
        if pd.isna(val):
            raise DataNormalizationError(
                f"Boolean column '{column_name}' contains null at index {idx}."
            )
        if isinstance(val, bool):
            parsed.append(val)
            continue
        if isinstance(val, (int, float)) and not isinstance(val, bool):
            if val == 1:
                parsed.append(True)
                continue
            if val == 0:
                parsed.append(False)
                continue
            raise DataNormalizationError(
                f"Boolean column '{column_name}' has invalid numeric value {val!r} at index {idx}."
            )

        token = str(val).strip().lower()
        if token in _TRUE_TOKENS:
            parsed.append(True)
        elif token in _FALSE_TOKENS:
            parsed.append(False)
        else:
            raise DataNormalizationError(
                f"Boolean column '{column_name}' has invalid value {val!r} at index {idx}."
            )

    return pd.Series(parsed, index=series.index, dtype="bool")


def normalize_date_series(
    series: pd.Series,
    column_name: str,
) -> pd.Series:
    """Parse ISO YYYY-MM-DD strings or date objects into ``datetime.date`` values."""
    parsed: list[dt.date] = []
    for idx, val in series.items():
        if pd.isna(val):
            raise DataNormalizationError(
                f"Date column '{column_name}' contains null at index {idx}."
            )
        if isinstance(val, dt.datetime):
            parsed.append(val.date())
            continue
        if isinstance(val, dt.date):
            parsed.append(val)
            continue
        text = str(val).strip()
        if not _DATE_RE.match(text):
            raise DataNormalizationError(
                f"Date column '{column_name}' expected YYYY-MM-DD, got {val!r} at index {idx}."
            )
        try:
            parsed.append(dt.date.fromisoformat(text))
        except ValueError as exc:
            raise DataNormalizationError(
                f"Date column '{column_name}' has invalid calendar date {val!r} at index {idx}."
            ) from exc

    return pd.Series(parsed, index=series.index, dtype="object")


def normalize_time_series(
    series: pd.Series,
    column_name: str,
) -> pd.Series:
    """Parse HH:MM or HH:MM:SS strings or time objects into ``datetime.time`` values."""
    parsed: list[dt.time] = []
    for idx, val in series.items():
        if pd.isna(val):
            raise DataNormalizationError(
                f"Time column '{column_name}' contains null at index {idx}."
            )
        if isinstance(val, dt.time):
            parsed.append(val)
            continue
        text = str(val).strip()
        if not _TIME_RE.match(text):
            raise DataNormalizationError(
                f"Time column '{column_name}' expected HH:MM[:SS], got {val!r} at index {idx}."
            )
        try:
            parsed.append(dt.time.fromisoformat(text))
        except ValueError as exc:
            raise DataNormalizationError(
                f"Time column '{column_name}' has invalid time {val!r} at index {idx}."
            ) from exc

    return pd.Series(parsed, index=series.index, dtype="object")


TABLE_IDENTIFIER_COLUMNS: dict[str, tuple[str, ...]] = {
    "departments": ("department",),
    "cohorts": ("department",),
    "students": ("student_id", "department"),
    "subjects": ("exam_id", "department"),
    "registrations": ("student_id", "exam_id"),
    "personnel": ("person_id", "department"),
    "personnel_availability": ("person_id", "slot_id"),
    "personnel_unavailability": ("person_id",),
    "rooms": ("room_id",),
    "seats": ("room_id", "seat_id"),
    "room_availability": ("room_id", "slot_id"),
    "exam_days": (),
    "slots": ("slot_id",),
    "policy": ("parameter", "value"),
}


def get_table_read_dtypes(table_name: str) -> dict[str, str]:
    """Return pandas read_csv dtype overrides to preserve string identifiers."""
    id_cols = TABLE_IDENTIFIER_COLUMNS.get(table_name, ())
    return {col: "string" for col in id_cols}


_ColumnNormalizer = Callable[[pd.Series, str], pd.Series]

TABLE_COLUMN_NORMALIZERS: dict[str, dict[str, _ColumnNormalizer]] = {
    "departments": {
        "department": normalize_identifier_series,
        "student_count": lambda s, c: normalize_integer_series(s, c, nullable=False),
    },
    "cohorts": {
        "department": normalize_identifier_series,
        "semester": lambda s, c: normalize_integer_series(s, c, nullable=False),
        "student_count": lambda s, c: normalize_integer_series(s, c, nullable=False),
    },
    "students": {
        "student_id": normalize_identifier_series,
        "department": normalize_identifier_series,
        "semester": lambda s, c: normalize_integer_series(s, c, nullable=False),
        "requires_ground_floor": normalize_boolean_series,
    },
    "subjects": {
        "exam_id": normalize_identifier_series,
        "department": normalize_identifier_series,
        "semester": lambda s, c: normalize_integer_series(s, c, nullable=False),
        "subject_name": normalize_string_series,
        "duration_minutes": lambda s, c: normalize_integer_series(s, c, nullable=False),
    },
    "registrations": {
        "student_id": normalize_identifier_series,
        "exam_id": normalize_identifier_series,
    },
    "personnel": {
        "person_id": normalize_identifier_series,
        "designation": normalize_string_series,
        "department": normalize_identifier_series,
        "requires_ground_floor": normalize_boolean_series,
        "regular_quota": lambda s, c: normalize_integer_series(s, c, nullable=True),
        "reserve_quota": lambda s, c: normalize_integer_series(s, c, nullable=False),
    },
    "personnel_availability": {
        "person_id": normalize_identifier_series,
        "slot_id": normalize_identifier_series,
        "available": normalize_boolean_series,
    },
    "personnel_unavailability": {
        "person_id": normalize_identifier_series,
        "start_date": normalize_date_series,
        "end_date": normalize_date_series,
        "scope": normalize_string_series,
    },
    "rooms": {
        "room_id": normalize_identifier_series,
        "building": normalize_string_series,
        "floor": lambda s, c: normalize_integer_series(s, c, nullable=False),
        "exam_capacity": lambda s, c: normalize_integer_series(s, c, nullable=False),
        "rows": lambda s, c: normalize_integer_series(s, c, nullable=False),
        "columns": lambda s, c: normalize_integer_series(s, c, nullable=False),
        "accessible": normalize_boolean_series,
        "room_type": normalize_string_series,
        "required_tas": lambda s, c: normalize_integer_series(s, c, nullable=False),
    },
    "seats": {
        "room_id": normalize_identifier_series,
        "seat_id": normalize_identifier_series,
        "row": lambda s, c: normalize_integer_series(s, c, nullable=False),
        "column": lambda s, c: normalize_integer_series(s, c, nullable=False),
    },
    "room_availability": {
        "room_id": normalize_identifier_series,
        "slot_id": normalize_identifier_series,
        "available": normalize_boolean_series,
    },
    "exam_days": {
        "date": normalize_date_series,
        "is_exam_day": normalize_boolean_series,
    },
    "slots": {
        "slot_id": normalize_identifier_series,
        "date": normalize_date_series,
        "start_time": normalize_time_series,
        "end_time": normalize_time_series,
    },
    "policy": {
        "parameter": normalize_string_series,
        "value": normalize_string_series,
    },
}


def normalize_table(df: pd.DataFrame, table_name: str) -> pd.DataFrame:
    """Return a normalized copy of ``df`` according to ``table_name`` schema rules.

    Preserves row count and any extra institutional columns while normalizing
    declared columns deterministically.
    """
    normalizers = TABLE_COLUMN_NORMALIZERS.get(table_name)
    if normalizers is None:
        raise KeyError(f"Unknown table name for normalization: {table_name}")

    result = df.copy()
    result.columns = [str(col).strip() for col in result.columns]

    for col in result.columns:
        if col in normalizers:
            result[col] = normalizers[col](result[col], col)
        elif pd.api.types.is_object_dtype(result[col]) or pd.api.types.is_string_dtype(
            result[col]
        ):
            result[col] = normalize_string_series(
                result[col],
                col,
                allow_empty=True,
                allow_nulls=True,
            )

    if len(result) != len(df):
        raise DataNormalizationError(
            f"Row count changed unexpectedly while normalizing '{table_name}'."
        )
    return result


def normalize_all_tables(tables: Mapping[str, pd.DataFrame]) -> dict[str, pd.DataFrame]:
    """Normalize all loaded dataset tables without mutating the input DataFrames."""
    return {
        table_name: normalize_table(df, table_name)
        for table_name, df in tables.items()
    }
