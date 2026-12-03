"""Phase 5 conflict-free examination timetable generation package."""

from engine.scheduling.cpsat_solver import generate_exam_timetable
from engine.scheduling.exporter import (
    DEFAULT_OUTPUT_DIR,
    export_timetable_artifacts,
    export_timetable_csv,
    export_timetable_json,
)
from engine.scheduling.models import (
    GapStatistics,
    ScheduledExam,
    SolverConfig,
    SolverDiagnostics,
    SolverStatus,
    TimetableResult,
    TimetableValidationReport,
)
from engine.scheduling.validation import (
    compute_gap_statistics,
    slots_overlap_in_time,
    validate_timetable,
)

__all__ = [
    "DEFAULT_OUTPUT_DIR",
    "GapStatistics",
    "ScheduledExam",
    "SolverConfig",
    "SolverDiagnostics",
    "SolverStatus",
    "TimetableResult",
    "TimetableValidationReport",
    "compute_gap_statistics",
    "export_timetable_artifacts",
    "export_timetable_csv",
    "export_timetable_json",
    "generate_exam_timetable",
    "slots_overlap_in_time",
    "validate_timetable",
]
