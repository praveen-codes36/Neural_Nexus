"""Phase 6 complete examination resource allocation package."""

from engine.allocation.allocator import allocate_resources
from engine.allocation.demand import (
    AllocationDemandReport,
    SlotDemandSummary,
    analyze_allocation_demand,
    usable_room_capacity,
)
from engine.allocation.exporter import DEFAULT_OUTPUT_DIR, export_allocation_artifacts
from engine.allocation.models import (
    AllocationConfig,
    AllocationDiagnostics,
    AllocationResult,
    AllocationStatus,
    AllocationValidationReport,
    ExamRoomAllocation,
    FacultyDutyAssignment,
    ReserveDutyAssignment,
    ResourceShortageFinding,
    ResourceUtilizationStats,
    ShortageSeverity,
    SickRoomAssignment,
    StudentSeatAssignment,
    TADutyAssignment,
    WorkloadFairnessStats,
)
from engine.allocation.validator import validate_allocation

__all__ = [
    "AllocationConfig",
    "AllocationDemandReport",
    "AllocationDiagnostics",
    "AllocationResult",
    "AllocationStatus",
    "AllocationValidationReport",
    "DEFAULT_OUTPUT_DIR",
    "ExamRoomAllocation",
    "FacultyDutyAssignment",
    "ReserveDutyAssignment",
    "ResourceShortageFinding",
    "ResourceUtilizationStats",
    "ShortageSeverity",
    "SickRoomAssignment",
    "SlotDemandSummary",
    "StudentSeatAssignment",
    "TADutyAssignment",
    "WorkloadFairnessStats",
    "allocate_resources",
    "analyze_allocation_demand",
    "export_allocation_artifacts",
    "usable_room_capacity",
    "validate_allocation",
]
