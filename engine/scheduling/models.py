"""Domain models, solver configuration, diagnostics, and timetable output structures."""

from __future__ import annotations

from dataclasses import dataclass, field
import datetime as dt
from enum import Enum
from typing import Any


class SolverStatus(str, Enum):
    """Explicit solver termination statuses without conflating FEASIBLE and OPTIMAL."""

    OPTIMAL = "OPTIMAL"
    FEASIBLE = "FEASIBLE"
    INFEASIBLE = "INFEASIBLE"
    UNKNOWN = "UNKNOWN"
    MODEL_INVALID = "MODEL_INVALID"


@dataclass(frozen=True)
class SolverConfig:
    """Configurable parameters for Phase 5 CP-SAT examination timetable generation."""

    max_time_seconds: float = 30.0
    num_search_workers: int = 1
    random_seed: int = 42
    optimize_gaps: bool = True
    min_preferred_gap_minutes: int | None = None
    fairness_weight: int = 100
    average_gap_weight: int = 1
    short_gap_penalty_weight: int = 200
    balance_slots_weight: int = 10
    respect_preliminary_feasibility: bool = True
    log_search_progress: bool = False


@dataclass(frozen=True)
class ScheduledExam:
    """Single scheduled examination record with preserved source metadata."""

    exam_id: str
    exam_code: str
    exam_name: str
    department: str
    semester: int
    duration_minutes: int
    date: dt.date
    slot_id: str
    start_time: dt.time
    end_time: dt.time
    enrolled_students: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "exam_id": self.exam_id,
            "exam_code": self.exam_code,
            "exam_name": self.exam_name,
            "department": self.department,
            "semester": self.semester,
            "duration_minutes": self.duration_minutes,
            "date": self.date.isoformat(),
            "slot_id": self.slot_id,
            "start_time": self.start_time.strftime("%H:%M"),
            "end_time": self.end_time.strftime("%H:%M"),
            "enrolled_students": self.enrolled_students,
        }


@dataclass(frozen=True)
class GapStatistics:
    """Measured chronological preparation-gap metrics across all students."""

    student_pair_gaps_evaluated: int
    min_gap_minutes: int | None
    mean_gap_minutes: float | None
    median_gap_minutes: float | None
    same_day_consecutive_pairs: int
    back_to_back_slot_pairs: int
    students_with_same_day_exams: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "student_pair_gaps_evaluated": self.student_pair_gaps_evaluated,
            "min_gap_minutes": self.min_gap_minutes,
            "mean_gap_minutes": self.mean_gap_minutes,
            "median_gap_minutes": self.median_gap_minutes,
            "same_day_consecutive_pairs": self.same_day_consecutive_pairs,
            "back_to_back_slot_pairs": self.back_to_back_slot_pairs,
            "students_with_same_day_exams": self.students_with_same_day_exams,
        }


@dataclass(frozen=True)
class TimetableValidationReport:
    """Independent validation result for a generated examination timetable."""

    is_valid: bool
    expected_exams: int
    scheduled_exams: int
    missing_exams: tuple[str, ...]
    duplicate_exams: tuple[str, ...]
    unexpected_exams: tuple[str, ...]
    invalid_slots: tuple[tuple[str, str], ...]
    ineligible_slots: tuple[tuple[str, str], ...]
    student_conflicts: list[dict[str, Any]]
    window_violations: list[dict[str, Any]]
    metadata_errors: list[str]
    errors: list[str]
    warnings: list[str]

    def to_dict(self) -> dict[str, Any]:
        return {
            "is_valid": self.is_valid,
            "expected_exams": self.expected_exams,
            "scheduled_exams": self.scheduled_exams,
            "missing_exams": list(self.missing_exams),
            "duplicate_exams": list(self.duplicate_exams),
            "unexpected_exams": list(self.unexpected_exams),
            "invalid_slots": [list(pair) for pair in self.invalid_slots],
            "ineligible_slots": [list(pair) for pair in self.ineligible_slots],
            "student_conflict_count": len(self.student_conflicts),
            "student_conflicts": self.student_conflicts,
            "window_violations": self.window_violations,
            "metadata_errors": self.metadata_errors,
            "errors": self.errors,
            "warnings": self.warnings,
        }


@dataclass(frozen=True)
class SolverDiagnostics:
    """Solver execution metrics and infeasibility explanations."""

    status: SolverStatus
    solve_time_seconds: float
    objective_value: float | None
    best_objective_bound: float | None
    num_exams_scheduled: int
    num_valid_slots_used: int
    num_conflict_pairs: int
    infeasibility_reasons: tuple[str, ...] = ()

    def to_dict(self) -> dict[str, Any]:
        return {
            "status": self.status.value,
            "solve_time_seconds": round(self.solve_time_seconds, 6),
            "objective_value": self.objective_value,
            "best_objective_bound": self.best_objective_bound,
            "num_exams_scheduled": self.num_exams_scheduled,
            "num_valid_slots_used": self.num_valid_slots_used,
            "num_conflict_pairs": self.num_conflict_pairs,
            "infeasibility_reasons": list(self.infeasibility_reasons),
        }


@dataclass(frozen=True)
class TimetableResult:
    """Complete structured output from Phase 5 examination timetable generation."""

    is_successful: bool
    status: SolverStatus
    exam_schedule: tuple[ScheduledExam, ...]
    exam_to_slot: dict[str, str]
    day_wise_timetable: dict[dt.date, dict[str, tuple[ScheduledExam, ...]]]
    session_wise_timetable: dict[str, tuple[ScheduledExam, ...]]
    summary_statistics: dict[str, Any]
    gap_statistics: GapStatistics
    diagnostics: SolverDiagnostics
    validation: TimetableValidationReport
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        """Serialize complete timetable result into JSON-safe dictionaries and lists."""
        return {
            "is_successful": self.is_successful,
            "status": self.status.value,
            "metadata": self.metadata,
            "summary_statistics": self.summary_statistics,
            "gap_statistics": self.gap_statistics.to_dict(),
            "diagnostics": self.diagnostics.to_dict(),
            "validation": self.validation.to_dict(),
            "exam_schedule": [item.to_dict() for item in self.exam_schedule],
            "day_wise_timetable": {
                day.isoformat(): {
                    slot_id: [item.to_dict() for item in exams]
                    for slot_id, exams in slot_map.items()
                }
                for day, slot_map in self.day_wise_timetable.items()
            },
            "session_wise_timetable": {
                slot_id: [item.to_dict() for item in exams]
                for slot_id, exams in self.session_wise_timetable.items()
            },
        }
