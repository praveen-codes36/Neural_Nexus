"""Reusable schema, key, integrity, and profile inspection utilities."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from itertools import combinations
import json
from pathlib import Path
import re
from typing import Any

import pandas as pd

from engine.data.loader import (
    DEFAULT_DATASET_DIR,
    discover_dataset_files,
    load_all_csvs,
)

_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_TIME_RE = re.compile(r"^\d{2}:\d{2}(:\d{2})?$")


def _to_json_scalar(value: Any) -> Any:
    """Convert numpy/pandas scalars to native JSON-serializable Python values."""
    if pd.isna(value):
        return None
    if hasattr(value, "item"):
        return value.item()
    return value


def _infer_column_kind(series: pd.Series) -> tuple[str, bool]:
    """Infer semantic data kind and binary-flag indicator from non-null values."""
    non_null = series.dropna()
    if non_null.empty:
        return "empty", False

    if pd.api.types.is_bool_dtype(series):
        return "boolean", True

    if pd.api.types.is_integer_dtype(series):
        unique_vals = set(int(v) for v in non_null.unique())
        is_binary = unique_vals.issubset({0, 1})
        return ("boolean_flag" if is_binary else "integer"), is_binary

    if pd.api.types.is_float_dtype(series):
        # Check if floats are actually whole numbers (e.g., nullable integer column).
        is_whole = bool((non_null % 1 == 0).all())
        if is_whole:
            unique_vals = set(int(v) for v in non_null.unique())
            is_binary = unique_vals.issubset({0, 1})
            return ("integer_with_nulls", is_binary)
        return "float", False

    as_str = non_null.astype(str).str.strip()
    if as_str.str.match(_DATE_RE).all():
        return "date", False
    if as_str.str.match(_TIME_RE).all():
        return "time", False
    return "string", False


def inspect_csv_schema(
    df: pd.DataFrame,
    table_name: str | None = None,
) -> dict[str, Any]:
    """Extract column-level schema, types, cardinality, and samples for a table.

    Args:
        df: Input DataFrame to inspect.
        table_name: Optional table identifier for reporting.

    Returns:
        Structured dictionary containing row/column counts and per-column
        metadata including pandas dtype, inferred semantic kind, null stats,
        uniqueness, representative values, and numeric bounds when applicable.
    """
    row_count = int(len(df))
    columns_info: list[dict[str, Any]] = []

    for col in df.columns:
        series = df[col]
        null_count = int(series.isna().sum())
        non_null_count = row_count - null_count
        unique_count = int(series.nunique(dropna=True))
        inferred_kind, is_binary_flag = _infer_column_kind(series)
        sample_values = [
            _to_json_scalar(val) for val in series.dropna().unique()[:5]
        ]

        col_entry: dict[str, Any] = {
            "name": str(col),
            "pandas_dtype": str(series.dtype),
            "inferred_kind": inferred_kind,
            "is_binary_flag": is_binary_flag,
            "non_null_count": non_null_count,
            "null_count": null_count,
            "null_percentage": round((null_count / row_count) * 100, 4)
            if row_count > 0
            else 0.0,
            "unique_count": unique_count,
            "is_unique_non_null": (
                row_count > 0 and null_count == 0 and unique_count == row_count
            ),
            "representative_values": sample_values,
        }

        if pd.api.types.is_numeric_dtype(series) and non_null_count > 0:
            col_entry["min"] = _to_json_scalar(series.min())
            col_entry["max"] = _to_json_scalar(series.max())

        columns_info.append(col_entry)

    return {
        "table_name": table_name,
        "row_count": row_count,
        "column_count": int(len(df.columns)),
        "column_names": [str(col) for col in df.columns],
        "columns": columns_info,
    }


def inspect_missing_values(
    df: pd.DataFrame,
    table_name: str | None = None,
) -> dict[str, Any]:
    """Compute missing-value statistics across all columns in ``df``.

    Args:
        df: Input DataFrame.
        table_name: Optional table identifier.

    Returns:
        Dictionary summarizing total missing cells and per-column missing
        counts and percentages.
    """
    row_count = int(len(df))
    col_count = int(len(df.columns))
    total_cells = row_count * col_count
    per_column: dict[str, dict[str, Any]] = {}
    columns_with_missing: dict[str, dict[str, Any]] = {}
    total_missing = 0

    for col in df.columns:
        null_count = int(df[col].isna().sum())
        pct = round((null_count / row_count) * 100, 4) if row_count > 0 else 0.0
        entry = {"null_count": null_count, "null_percentage": pct}
        per_column[str(col)] = entry
        if null_count > 0:
            columns_with_missing[str(col)] = entry
        total_missing += null_count

    return {
        "table_name": table_name,
        "row_count": row_count,
        "total_cells": total_cells,
        "total_missing_cells": total_missing,
        "has_missing_values": total_missing > 0,
        "columns_with_missing": columns_with_missing,
        "per_column": per_column,
    }


def inspect_duplicates(
    df: pd.DataFrame,
    subset: Sequence[str] | None = None,
    table_name: str | None = None,
) -> dict[str, Any]:
    """Detect exact duplicate rows or duplicate values on a column subset.

    Args:
        df: Input DataFrame.
        subset: Optional sequence of column names to check for duplicates. If
            ``None``, full rows are compared.
        table_name: Optional table identifier.

    Returns:
        Dictionary with duplicate row count, duplicated group count, and flag.
    """
    subset_list = list(subset) if subset is not None else None
    dup_mask = df.duplicated(subset=subset_list, keep="first")
    dup_all_mask = df.duplicated(subset=subset_list, keep=False)
    duplicate_row_count = int(dup_mask.sum())

    if duplicate_row_count > 0:
        dup_subset_df = df.loc[dup_all_mask, subset_list] if subset_list else df.loc[dup_all_mask]
        duplicate_group_count = int(len(dup_subset_df.drop_duplicates()))
    else:
        duplicate_group_count = 0

    return {
        "table_name": table_name,
        "subset": subset_list,
        "row_count": int(len(df)),
        "duplicate_row_count": duplicate_row_count,
        "duplicate_group_count": duplicate_group_count,
        "has_duplicates": duplicate_row_count > 0,
    }


_NON_KEY_MEASURE_NAMES = {
    "student_count",
    "exam_capacity",
    "rows",
    "columns",
    "value",
    "subject_name",
    "required_tas",
    "duration_minutes",
}


def _is_non_key_attribute(col_name: str) -> bool:
    """Return True for numeric measures or descriptive labels unsuitable as PKs."""
    return col_name in _NON_KEY_MEASURE_NAMES or col_name.endswith("_count")


def identify_candidate_primary_keys(
    df: pd.DataFrame,
    max_key_size: int = 3,
    table_name: str | None = None,
) -> dict[str, Any]:
    """Identify minimal non-null unique column combinations in ``df``.

    Measures and descriptive label columns (such as ``student_count`` or
    ``subject_name``) are tracked separately under
    ``accidental_unique_combinations`` rather than promoted as primary keys.

    Args:
        df: Input DataFrame.
        max_key_size: Maximum number of columns to combine when searching for
            composite candidate keys.
        table_name: Optional table identifier.

    Returns:
        Dictionary listing minimal single-column keys, minimal composite keys,
        all minimal candidate keys, and any ``*_id`` columns that are not
        globally unique within the table.
        all minimal candidate keys, accidentally unique measure/label
        combinations, and any ``*_id`` columns that are not globally unique
        within the table.
    """
    row_count = int(len(df))
    cols = [str(c) for c in df.columns]
    non_null_cols = [c for c in cols if not df[c].isna().any()]
    eligible_key_cols = [c for c in non_null_cols if not _is_non_key_attribute(c)]

    minimal_keys: list[tuple[str, ...]] = []
    accidental_unique: list[tuple[str, ...]] = []
    if row_count > 0:
        upper_k = min(max_key_size, len(non_null_cols))
        upper_k = min(max_key_size, len(eligible_key_cols))
        for k in range(1, upper_k + 1):
            for combo in combinations(non_null_cols, k):
            for combo in combinations(eligible_key_cols, k):
                combo_set = set(combo)
                if any(set(existing).issubset(combo_set) for existing in minimal_keys):
                    continue
                if not df.duplicated(subset=list(combo)).any():
                    minimal_keys.append(combo)

        upper_all_k = min(max_key_size, len(non_null_cols))
        for k in range(1, upper_all_k + 1):
            for combo in combinations(non_null_cols, k):
                if not any(_is_non_key_attribute(c) for c in combo):
                    continue
                combo_set = set(combo)
                if any(
                    set(existing).issubset(combo_set)
                    for existing in minimal_keys + accidental_unique
                ):
                    continue
                if not df.duplicated(subset=list(combo)).any():
                    accidental_unique.append(combo)

    single_column_keys = [k[0] for k in minimal_keys if len(k) == 1]
    composite_keys = [list(k) for k in minimal_keys if len(k) > 1]

    id_like_cols = [c for c in cols if c == "id" or c.endswith("_id")]
    non_unique_id_columns = [
        c for c in id_like_cols if c not in single_column_keys
    ]

    return {
        "table_name": table_name,
        "row_count": row_count,
        "single_column_keys": single_column_keys,
        "composite_keys": composite_keys,
        "candidate_keys": [list(k) for k in minimal_keys],
        "accidental_unique_combinations": [list(k) for k in accidental_unique],
        "non_unique_id_columns": non_unique_id_columns,
    }


_NON_KEY_MEASURE_NAMES = {
    "student_count",
    "exam_capacity",
    "rows",
    "columns",
    "value",
    "subject_name",
    "required_tas",
    "duration_minutes",
}


def _discover_candidate_relationships(
    tables: Mapping[str, pd.DataFrame],
    key_info: Mapping[str, dict[str, Any]],
) -> list[tuple[str, list[str], str, list[str]]]:
    """Discover candidate foreign-key links by matching parent candidate keys."""
    relationships: list[tuple[str, list[str], str, list[str]]] = []
    seen: set[tuple[str, tuple[str, ...], str, tuple[str, ...]]] = set()

    for parent_name, p_keys in key_info.items():
        parent_cols = set(tables[parent_name].columns)
        for key_cols in p_keys["candidate_keys"]:
            if any(
                col in _NON_KEY_MEASURE_NAMES or col.endswith("_count")
                for col in key_cols
            ):
            if any(_is_non_key_attribute(col) for col in key_cols):
                continue
            key_tuple = tuple(key_cols)
            for child_name, child_df in tables.items():
                if child_name == parent_name:
                    continue
                if not set(key_cols).issubset(child_df.columns):
                    continue
                rel_id = (child_name, key_tuple, parent_name, key_tuple)
                if rel_id not in seen and set(key_cols).issubset(parent_cols):
                    seen.add(rel_id)
                    relationships.append(
                        (child_name, list(key_cols), parent_name, list(key_cols))
                    )

    return sorted(
        relationships,
        key=lambda r: (r[0], tuple(r[1]), r[2], tuple(r[3])),
    )


def inspect_foreign_keys(
    tables: Mapping[str, pd.DataFrame],
    relationships: Sequence[
        tuple[str, Sequence[str], str, Sequence[str]]
    ] | None = None,
) -> list[dict[str, Any]]:
    """Validate referential integrity and cardinality for table relationships.

    Args:
        tables: Mapping of table name to DataFrame.
        relationships: Optional explicit sequence of
            ``(referencing_table, referencing_cols, referenced_table, referenced_cols)``.
            When omitted, candidate relationships are inferred from matching
            column names against discovered parent candidate primary keys and
            then verified against actual values.

    Returns:
        List of structured relationship inspection records including invalid
        reference counts, sample invalid keys, parent coverage, and empirical
        cardinality.

    Raises:
        KeyError: If an explicitly specified table or column does not exist.
    """
    key_info = {
        name: identify_candidate_primary_keys(df, table_name=name)
        for name, df in tables.items()
    }

    rel_list = (
        [
            (r_tbl, list(r_cols), p_tbl, list(p_cols))
            for r_tbl, r_cols, p_tbl, p_cols in relationships
        ]
        if relationships is not None
        else _discover_candidate_relationships(tables, key_info)
    )

    results: list[dict[str, Any]] = []
    for child_tbl, child_cols, parent_tbl, parent_cols in rel_list:
        if child_tbl not in tables:
            raise KeyError(f"Referencing table not found: {child_tbl}")
        if parent_tbl not in tables:
            raise KeyError(f"Referenced table not found: {parent_tbl}")

        child_df = tables[child_tbl]
        parent_df = tables[parent_tbl]
        for col in child_cols:
            if col not in child_df.columns:
                raise KeyError(
                    f"Referencing column '{col}' not found in '{child_tbl}'"
                )
        for col in parent_cols:
            if col not in parent_df.columns:
                raise KeyError(
                    f"Referenced column '{col}' not found in '{parent_tbl}'"
                )

        total_child_rows = int(len(child_df))
        child_non_null = child_df[child_cols].dropna()
        non_null_count = int(len(child_non_null))

        parent_keys = set(
            tuple(row) for row in parent_df[parent_cols].dropna().itertuples(index=False, name=None)
        )
        child_tuples = [
            tuple(row) for row in child_non_null.itertuples(index=False, name=None)
        ]

        invalid_tuples = [t for t in child_tuples if t not in parent_keys]
        unique_invalid = sorted(set(invalid_tuples))
        matched_parent_keys = set(t for t in child_tuples if t in parent_keys)

        child_key_unique = not child_non_null.duplicated().any()
        parent_key_unique = not parent_df[parent_cols].dropna().duplicated().any()
        if parent_key_unique and child_key_unique:
            cardinality = "one-to-one"
        elif parent_key_unique and not child_key_unique:
            cardinality = "many-to-one"
        elif not parent_key_unique and child_key_unique:
            cardinality = "one-to-many"
        else:
            cardinality = "many-to-many"

        coverage_ratio = (
            round(len(matched_parent_keys) / len(parent_keys), 4)
            if parent_keys
            else 0.0
        )

        formatted_invalid = [
            _to_json_scalar(t[0]) if len(t) == 1 else [_to_json_scalar(x) for x in t]
            for t in unique_invalid[:10]
        ]

        results.append(
            {
                "referencing_table": child_tbl,
                "referencing_columns": list(child_cols),
                "referenced_table": parent_tbl,
                "referenced_columns": list(parent_cols),
                "total_referencing_rows": total_child_rows,
                "non_null_referencing_rows": non_null_count,
                "distinct_referencing_keys": len(set(child_tuples)),
                "total_referenced_keys": len(parent_keys),
                "matched_referenced_keys": len(matched_parent_keys),
                "parent_coverage_ratio": coverage_ratio,
                "invalid_reference_count": len(invalid_tuples),
                "invalid_distinct_count": len(unique_invalid),
                "invalid_sample_values": formatted_invalid,
                "is_valid": len(invalid_tuples) == 0,
                "parent_key_unique": bool(parent_key_unique),
                "cardinality": cardinality,
            }
        )

    return results


def generate_dataset_profile(
    dataset_dir: str | Path = DEFAULT_DATASET_DIR,
    *,
    dataset_version: str = "v4",
    expected_files: Sequence[str] | None = None,
    relationships: Sequence[
        tuple[str, Sequence[str], str, Sequence[str]]
    ] | None = None,
) -> dict[str, Any]:
    """Generate a complete JSON-serializable inspection profile for a dataset.

    Args:
        dataset_dir: Path to the directory containing dataset files.
        dataset_version: Version label recorded in the profile metadata.
        expected_files: Optional expected filenames (including non-CSV files
            such as ``README.txt``) to validate during discovery.
        relationships: Optional explicit foreign-key relationships to check.

    Returns:
        Dictionary containing file inventory, row counts, schemas, missing
        values, duplicate counts, candidate keys, foreign-key integrity
        results, and aggregate statistics.
    """
    all_files = discover_dataset_files(
        dataset_dir,
        extensions=(".csv", ".txt"),
        expected_files=expected_files,
    )
    csv_expected = (
        [name for name in expected_files if name.lower().endswith(".csv")]
        if expected_files is not None
        else None
    )
    tables = load_all_csvs(dataset_dir, expected_files=csv_expected)

    file_inventory = [
        {
            "filename": filename,
            "file_type": path.suffix.lower().lstrip("."),
            "size_bytes": int(path.stat().st_size),
        }
        for filename, path in all_files.items()
    ]

    row_counts: dict[str, int] = {}
    schemas: dict[str, dict[str, Any]] = {}
    missing_values: dict[str, dict[str, Any]] = {}
    duplicates: dict[str, dict[str, Any]] = {}
    candidate_keys: dict[str, dict[str, Any]] = {}

    for table_name, df in tables.items():
        row_counts[table_name] = int(len(df))
        schemas[table_name] = inspect_csv_schema(df, table_name=table_name)
        missing_values[table_name] = inspect_missing_values(df, table_name=table_name)
        duplicates[table_name] = inspect_duplicates(df, table_name=table_name)
        candidate_keys[table_name] = identify_candidate_primary_keys(
            df, table_name=table_name
        )

    foreign_keys = inspect_foreign_keys(tables, relationships=relationships)

    overall_statistics = {
        "total_files": len(file_inventory),
        "total_csv_tables": len(tables),
        "total_rows": sum(row_counts.values()),
        "total_columns": sum(s["column_count"] for s in schemas.values()),
        "tables_with_duplicates": [
            name for name, d in duplicates.items() if d["has_duplicates"]
        ],
        "tables_with_missing_values": [
            name for name, m in missing_values.items() if m["has_missing_values"]
        ],
        "total_missing_cells": sum(
            m["total_missing_cells"] for m in missing_values.values()
        ),
        "total_foreign_key_checks": len(foreign_keys),
        "invalid_foreign_key_checks": sum(
            1 for fk in foreign_keys if not fk["is_valid"]
        ),
    }

    return {
        "dataset_version": dataset_version,
        "dataset_dir": str(Path(dataset_dir)),
        "file_inventory": file_inventory,
        "row_counts": row_counts,
        "schemas": schemas,
        "missing_values": missing_values,
        "duplicates": duplicates,
        "candidate_keys": candidate_keys,
        "foreign_keys": foreign_keys,
        "overall_statistics": overall_statistics,
    }


def write_dataset_profile(
    profile: Mapping[str, Any],
    output_path: str | Path,
) -> Path:
    """Serialize a dataset profile dictionary to formatted JSON."""
    target = Path(output_path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(profile, indent=2) + "\n", encoding="utf-8")
    return target
