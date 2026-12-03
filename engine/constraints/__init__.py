"""Phase 4 constraint preparation, modeling, and preliminary feasibility analysis."""

from engine.constraints.builder import (
    build_eligibility_model,
    build_optimization_problem,
    prepare_constraints,
)
from engine.constraints.conflicts import build_conflict_model
from engine.constraints.domain import (
    ConflictModel,
    ConstraintCategory,
    ConstraintDefinition,
    ConstraintRegistry,
    EligibilityModel,
    FeasibilityFinding,
    FeasibilityReport,
    FeasibilityStatus,
    OptimizationProblem,
    PersonnelSpec,
    RoomSpec,
    SeatKey,
    SeatSpec,
    SeatingModel,
    SlotSpec,
    StaffingModel,
    StudentSpec,
    SubjectSpec,
)
from engine.constraints.feasibility import run_feasibility_analysis
from engine.constraints.registry import build_constraint_registry
from engine.constraints.seating import (
    build_seating_model,
    compute_room_required_tas,
    is_room_ground_floor_accessible,
)
from engine.constraints.staffing import build_staffing_model

__all__ = [
    "ConflictModel",
    "ConstraintCategory",
    "ConstraintDefinition",
    "ConstraintRegistry",
    "EligibilityModel",
    "FeasibilityFinding",
    "FeasibilityReport",
    "FeasibilityStatus",
    "OptimizationProblem",
    "PersonnelSpec",
    "RoomSpec",
    "SeatKey",
    "SeatSpec",
    "SeatingModel",
    "SlotSpec",
    "StaffingModel",
    "StudentSpec",
    "SubjectSpec",
    "build_conflict_model",
    "build_constraint_registry",
    "build_eligibility_model",
    "build_optimization_problem",
    "build_seating_model",
    "build_staffing_model",
    "compute_room_required_tas",
    "is_room_ground_floor_accessible",
    "prepare_constraints",
    "run_feasibility_analysis",
]
