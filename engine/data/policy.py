"""Reusable policy configuration parser and typed representation."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
import datetime as dt
import re
from typing import Any

import pandas as pd

_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_TIME_RE = re.compile(r"^\d{2}:\d{2}(:\d{2})?$")
_INT_RE = re.compile(r"^[+-]?\d+$")
_FLOAT_RE = re.compile(r"^[+-]?(?:\d+\.\d+|\d+\.|\.\d+)$")

_TRUE_TOKENS = {"1", "true", "yes"}
_FALSE_TOKENS = {"0", "false", "no"}

SUPPORTED_POLICY_TYPES = frozenset(
    {"int", "float", "bool", "date", "time", "list", "str"}
)

DEFAULT_REQUIRED_POLICY_PARAMETERS: tuple[str, ...] = (
    "exam_start_date",
    "exam_calendar_days",
    "allowed_weekdays",
    "slots_per_day",
    "faculty_per_regular_room",
    "ta_students_per_assistant",
    "min_departments_per_regular_room",
    "adjacency",
    "ta_max_workload_difference",
    "min_reserve_faculty_per_active_slot",
    "max_reserve_faculty_per_active_slot",
    "faculty_per_sick_room",
    "ta_per_sick_room",
    "sick_room_duty_counts_as_regular",
    "reserve_base",
    "ground_floor_number",
)

KNOWN_POLICY_TYPES: dict[str, str] = {
    "exam_start_date": "date",
    "exam_calendar_days": "int",
    "allowed_weekdays": "list_or_str",
    "slots_per_day": "int",
    "faculty_per_regular_room": "int",
    "ta_students_per_assistant": "int",
    "min_departments_per_regular_room": "int",
    "adjacency": "str",
    "ta_max_workload_difference": "int",
    "min_reserve_faculty_per_active_slot": "int",
    "max_reserve_faculty_per_active_slot": "int",
    "faculty_per_sick_room": "int",
    "ta_per_sick_room": "int",
    "sick_room_duty_counts_as_regular": "bool",
    "reserve_base": "str",
    "ground_floor_number": "int",
}


class PolicyParseError(ValueError):
    """Raised when policy.csv is missing parameters, duplicated, or invalid."""


@dataclass(frozen=True)
class PolicyParameter:
    """Single parsed institutional policy parameter with provenance."""

    name: str
    raw_value: str
    value: Any
    value_type: str

    def to_dict(self) -> dict[str, Any]:
        """Serialize parameter into a JSON-safe dictionary."""
        return {
            "parameter": self.name,
            "raw_value": self.raw_value,
            "parsed_value": _serialize_policy_value(self.value),
            "parsed_type": self.value_type,
        }


@dataclass(frozen=True)
class PolicyConfig:
    """Structured container of parsed institutional policy parameters."""

    parameters: dict[str, PolicyParameter]

    def get(self, name: str, default: Any = None) -> Any:
        """Return the parsed value for ``name``, or ``default`` if absent."""
        param = self.parameters.get(name)
        return param.value if param is not None else default

    def value(self, name: str) -> Any:
        """Return the parsed value for ``name`` or raise KeyError if missing."""
        if name not in self.parameters:
            raise KeyError(f"Policy parameter not found: {name}")
        return self.parameters[name].value

    def __getitem__(self, name: str) -> Any:
        return self.value(name)

    def __contains__(self, name: object) -> bool:
        return name in self.parameters

    def to_dict(self) -> dict[str, Any]:
        """Return a JSON-serializable representation preserving raw and typed fields."""
        return {
            "parameter_count": len(self.parameters),
            "parameters": {
                name: param.to_dict() for name, param in self.parameters.items()
            },
        }


def _serialize_policy_value(value: Any) -> Any:
    if isinstance(value, (dt.date, dt.time)):
        return value.isoformat()
    if isinstance(value, list):
        return [_serialize_policy_value(item) for item in value]
    return value


def _parse_typed_value(
    name: str,
    raw_text: str,
    target_type: str,
) -> tuple[Any, str]:
    """Parse ``raw_text`` according to an explicit or inferred policy type."""
    if target_type == "list_or_str":
        target_type = "list" if "," in raw_text else "str"

    if target_type not in SUPPORTED_POLICY_TYPES:
        raise PolicyParseError(
            f"Unsupported policy type '{target_type}' for parameter '{name}'."
        )

    if target_type == "int":
        if not _INT_RE.match(raw_text):
            raise PolicyParseError(
                f"Policy parameter '{name}' expected integer, got {raw_text!r}."
            )
        return int(raw_text), "int"

    if target_type == "float":
        if not (_INT_RE.match(raw_text) or _FLOAT_RE.match(raw_text)):
            raise PolicyParseError(
                f"Policy parameter '{name}' expected float, got {raw_text!r}."
            )
        return float(raw_text), "float"

    if target_type == "bool":
        token = raw_text.lower()
        if token in _TRUE_TOKENS:
            return True, "bool"
        if token in _FALSE_TOKENS:
            return False, "bool"
        raise PolicyParseError(
            f"Policy parameter '{name}' expected boolean, got {raw_text!r}."
        )

    if target_type == "date":
        if not _DATE_RE.match(raw_text):
            raise PolicyParseError(
                f"Policy parameter '{name}' expected YYYY-MM-DD date, got {raw_text!r}."
            )
        try:
            return dt.date.fromisoformat(raw_text), "date"
        except ValueError as exc:
            raise PolicyParseError(
                f"Policy parameter '{name}' has invalid date {raw_text!r}."
            ) from exc

    if target_type == "time":
        if not _TIME_RE.match(raw_text):
            raise PolicyParseError(
                f"Policy parameter '{name}' expected HH:MM[:SS] time, got {raw_text!r}."
            )
        try:
            return dt.time.fromisoformat(raw_text), "time"
        except ValueError as exc:
            raise PolicyParseError(
                f"Policy parameter '{name}' has invalid time {raw_text!r}."
            ) from exc

    if target_type == "list":
        parts = [part.strip() for part in raw_text.split(",")]
        if not parts or any(not part for part in parts):
            raise PolicyParseError(
                f"Policy parameter '{name}' has empty list item in {raw_text!r}."
            )
        return parts, "list"

    return raw_text, "str"


def _infer_generic_policy_type(raw_text: str) -> str:
    """Infer a safe type for custom institutional policy parameters."""
    if _DATE_RE.match(raw_text):
        return "date"
    if _TIME_RE.match(raw_text):
        return "time"
    if raw_text.lower() in {"true", "false", "yes", "no"}:
        return "bool"
    if _INT_RE.match(raw_text):
        return "int"
    if _FLOAT_RE.match(raw_text):
        return "float"
    if "," in raw_text:
        return "list"
    return "str"


def load_policy(
    policy_df: pd.DataFrame,
    *,
    required_parameters: Sequence[str] | None = DEFAULT_REQUIRED_POLICY_PARAMETERS,
    type_overrides: Mapping[str, str] | None = None,
) -> PolicyConfig:
    """Parse ``policy.csv`` DataFrame into a typed ``PolicyConfig``.

    Args:
        policy_df: DataFrame containing ``parameter`` and ``value`` columns.
        required_parameters: Parameter names that must be present.
        type_overrides: Optional mapping of parameter name to target type
            (``int``, ``float``, ``bool``, ``date``, ``time``, ``list``, ``str``).

    Returns:
        ``PolicyConfig`` preserving original and typed parameter representations.

    Raises:
        PolicyParseError: On missing columns, duplicates, missing required
            parameters, unsupported types, or invalid parameter values.
    """
    required_cols = {"parameter", "value"}
    missing_cols = required_cols - set(policy_df.columns)
    if missing_cols:
        raise PolicyParseError(
            "Policy table is missing required column(s): "
            + ", ".join(sorted(missing_cols))
        )

    parsed_params: dict[str, PolicyParameter] = {}
    duplicates: list[str] = []

    for idx, row in policy_df.iterrows():
        raw_name = row["parameter"]
        raw_val = row["value"]

        if pd.isna(raw_name) or not str(raw_name).strip():
            raise PolicyParseError(
                f"Policy table has empty/null parameter name at index {idx}."
            )
        if pd.isna(raw_val) or not str(raw_val).strip():
            raise PolicyParseError(
                f"Policy parameter '{str(raw_name).strip()}' has empty/null value."
            )

        name = str(raw_name).strip()
        raw_text = str(raw_val).strip()

        if name in parsed_params:
            duplicates.append(name)
            continue

        if type_overrides and name in type_overrides:
            target_type = type_overrides[name]
        elif name in KNOWN_POLICY_TYPES:
            target_type = KNOWN_POLICY_TYPES[name]
        else:
            target_type = _infer_generic_policy_type(raw_text)

        parsed_value, actual_type = _parse_typed_value(name, raw_text, target_type)
        parsed_params[name] = PolicyParameter(
            name=name,
            raw_value=raw_text,
            value=parsed_value,
            value_type=actual_type,
        )

    if duplicates:
        raise PolicyParseError(
            "Duplicate policy parameter(s) found: "
            + ", ".join(sorted(set(duplicates)))
        )

    if required_parameters is not None:
        missing_params = [p for p in required_parameters if p not in parsed_params]
        if missing_params:
            raise PolicyParseError(
                "Missing required policy parameter(s): "
                + ", ".join(sorted(missing_params))
            )

    return PolicyConfig(parameters=parsed_params)
