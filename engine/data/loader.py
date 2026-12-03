"""Dataset discovery and CSV loading utilities for ExamSync."""

from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path
from typing import Any

import pandas as pd

DEFAULT_DATASET_DIR = Path(__file__).resolve().parent / "raw" / "v4"


class DatasetFileNotFoundError(FileNotFoundError):
    """Raised when a dataset directory or expected dataset file is missing."""


class MalformedCSVError(ValueError):
    """Raised when a CSV file is empty, unreadable, or structurally invalid."""


def discover_dataset_files(
    dataset_dir: str | Path = DEFAULT_DATASET_DIR,
    *,
    extensions: tuple[str, ...] = (".csv", ".txt"),
    expected_files: Sequence[str] | None = None,
) -> dict[str, Path]:
    """Discover dataset files inside ``dataset_dir``.

    Args:
        dataset_dir: Path to the directory containing raw dataset files.
        extensions: Case-insensitive file suffixes to include in discovery.
        expected_files: Optional collection of required filenames (e.g.
            ``["students.csv", "README.txt"]``). When provided, all listed
            files must exist in ``dataset_dir``.

    Returns:
        Mapping of filename (including extension) to resolved ``Path`` sorted
        alphabetically by filename.

    Raises:
        DatasetFileNotFoundError: If ``dataset_dir`` does not exist, is not a
            directory, contains no matching files, or is missing any entry in
            ``expected_files``.
    """
    base_path = Path(dataset_dir)
    if not base_path.exists():
        raise DatasetFileNotFoundError(
            f"Dataset directory does not exist: {base_path}"
        )
    if not base_path.is_dir():
        raise DatasetFileNotFoundError(
            f"Dataset path is not a directory: {base_path}"
        )

    normalized_exts = {ext.lower() for ext in extensions}
    discovered: dict[str, Path] = {}
    for entry in sorted(base_path.iterdir(), key=lambda p: p.name.lower()):
        if entry.is_file() and entry.suffix.lower() in normalized_exts:
            discovered[entry.name] = entry.resolve()

    if expected_files is not None:
        missing = [name for name in expected_files if name not in discovered]
        if missing:
            raise DatasetFileNotFoundError(
                f"Missing expected dataset file(s) in {base_path}: "
                + ", ".join(sorted(missing))
            )

    if not discovered:
        raise DatasetFileNotFoundError(
            f"No dataset files matching {sorted(normalized_exts)} found in {base_path}"
        )

    return discovered


def load_csv(file_path: str | Path, **read_csv_kwargs: Any) -> pd.DataFrame:
    """Load a single CSV file into a pandas DataFrame without modifying it.

    Args:
        file_path: Path to the CSV file.
        **read_csv_kwargs: Optional keyword arguments forwarded to
            ``pandas.read_csv``. Defaults ``on_bad_lines='error'`` unless
            explicitly overridden.

    Returns:
        Loaded ``pandas.DataFrame``.

    Raises:
        DatasetFileNotFoundError: If ``file_path`` does not exist or is not a file.
        MalformedCSVError: If the CSV file is empty, contains malformed lines,
            cannot be decoded, or has no header columns.
    """
    path = Path(file_path)
    if not path.exists():
        raise DatasetFileNotFoundError(f"CSV file not found: {path}")
    if not path.is_file():
        raise DatasetFileNotFoundError(f"CSV path is not a regular file: {path}")

    kwargs: dict[str, Any] = {"on_bad_lines": "error"}
    kwargs.update(read_csv_kwargs)

    try:
        df = pd.read_csv(path, **kwargs)
    except (
        pd.errors.EmptyDataError,
        pd.errors.ParserError,
        UnicodeDecodeError,
        ValueError,
    ) as exc:
        raise MalformedCSVError(
            f"Failed to parse CSV file '{path}': {exc}"
        ) from exc

    if len(df.columns) == 0:
        raise MalformedCSVError(f"CSV file has no columns: {path}")

    return df


def load_all_csvs(
    dataset_dir: str | Path = DEFAULT_DATASET_DIR,
    *,
    expected_files: Sequence[str] | None = None,
) -> dict[str, pd.DataFrame]:
    """Discover and load all CSV files in ``dataset_dir``.

    Args:
        dataset_dir: Path to the directory containing CSV files.
        expected_files: Optional required CSV filenames.

    Returns:
        Mapping of table name (CSV file stem) to ``pandas.DataFrame``.

    Raises:
        DatasetFileNotFoundError: If ``dataset_dir`` is missing, no CSV files
            are found, or any expected file is absent.
        MalformedCSVError: If any discovered CSV file cannot be parsed.
    """
    discovered = discover_dataset_files(
        dataset_dir,
        extensions=(".csv",),
        expected_files=expected_files,
    )
    tables: dict[str, pd.DataFrame] = {}
    for filename, path in discovered.items():
        table_name = Path(filename).stem
        tables[table_name] = load_csv(path)
    return tables
