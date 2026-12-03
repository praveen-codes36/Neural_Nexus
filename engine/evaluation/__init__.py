"""Phase 7 final validation, optimization evaluation, robustness, and reporting."""

from engine.evaluation.exporter import DEFAULT_PHASE7_OUTPUT_DIR, export_final_reports
from engine.evaluation.metrics import (
    compare_optimization_reports,
    evaluate_optimization_quality,
)
from engine.evaluation.models import (
    ConstraintCheckRecord,
    EndToEndValidationReport,
    FinalSystemResult,
    OptimizationQualityReport,
    OverallSolutionStatus,
)
from engine.evaluation.robustness import perturb_problem
from engine.evaluation.service import (
    finalize_and_validate_solution,
    run_complete_system,
)
from engine.evaluation.validator import validate_end_to_end

__all__ = [
    "ConstraintCheckRecord",
    "DEFAULT_PHASE7_OUTPUT_DIR",
    "EndToEndValidationReport",
    "FinalSystemResult",
    "OptimizationQualityReport",
    "OverallSolutionStatus",
    "compare_optimization_reports",
    "evaluate_optimization_quality",
    "export_final_reports",
    "finalize_and_validate_solution",
    "perturb_problem",
    "run_complete_system",
    "validate_end_to_end",
]
