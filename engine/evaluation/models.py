"""Domain models and consolidated reports for Phase 7 final validation & evaluation."""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from typing import Any

from engine.allocation.models import (
    AllocationResult,
    AllocationValidationReport,
    ResourceShortageFinding,
    ResourceUtilizationStats,
    WorkloadFairnessStats,
)
from engine.scheduling.models import TimetableResult, TimetableValidationReport


class OverallSolutionStatus(str, Enum):
    """Conservative end-to-end classification of the complete ExamSync solution."""

    OPTIMAL = "OPTIMAL"
    FEASIBLE_OPTIMIZED = "FEASIBLE_OPTIMIZED"
    FEASIBLE = "FEASIBLE"
    PROVEN_INFEASIBLE = "PROVEN_INFEASIBLE"
    UNKNOWN_TIMEOUT = "UNKNOWN_TIMEOUT"
    INVALID = "INVALID"


@dataclass(frozen=True)
class ConstraintCheckRecord:
    """Audit result for one institutional constraint check mapped to Phase 4 registry IDs."""

    check_id: str
    name: str
    category: str
    severity: str
    passed: bool
    violation_count: int
    affected_exams: tuple[str, ...] = ()
    affected_slots: tuple[str, ...] = ()
    affected_rooms: tuple[str, ...] = ()
    affected_personnel: tuple[str, ...] = ()
    explanation: str = ""
    suggested_correction: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "check_id": self.check_id,
            "name": self.name,
            "category": self.category,
            "severity": self.severity,
            "passed": self.passed,
            "violation_count": self.violation_count,
            "affected_exams": list(self.affected_exams),
            "affected_slots": list(self.affected_slots),
            "affected_rooms": list(self.affected_rooms),
            "affected_personnel": list(self.affected_personnel),
            "explanation": self.explanation,
            "suggested_correction": self.suggested_correction,
        }


@dataclass(frozen=True)
class EndToEndValidationReport:
    """Consolidated Phase 5 + Phase 6 hard-constraint audit mapped to HC_01..HC_19."""

    is_valid: bool
    total_checks_performed: int
    passed_checks: int
    failed_checks: int
    checks: tuple[ConstraintCheckRecord, ...]
    violations_by_category: dict[str, list[str]]
    timetable_validation: TimetableValidationReport
    allocation_validation: AllocationValidationReport

    def to_dict(self) -> dict[str, Any]:
        return {
            "is_valid": self.is_valid,
            "total_checks_performed": self.total_checks_performed,
            "passed_checks": self.passed_checks,
            "failed_checks": self.failed_checks,
            "checks": [c.to_dict() for c in self.checks],
            "violations_by_category": self.violations_by_category,
            "timetable_validation": self.timetable_validation.to_dict(),
            "allocation_validation": self.allocation_validation.to_dict(),
        }


@dataclass(frozen=True)
class OptimizationQualityReport:
    """Quantitative quality assessment across student gaps, utilization, fairness, and slack."""

    min_student_gap_minutes: int | None
    mean_student_gap_minutes: float | None
    median_student_gap_minutes: float | None
    same_day_consecutive_exam_pairs: int
    back_to_back_slot_pairs: int
    overall_classroom_utilization: float
    active_regular_room_slots: int
    available_regular_room_slots: int
    unnecessary_room_activations: int
    faculty_same_day_multi_duty_count: int
    faculty_consecutive_slot_duty_count: int
    faculty_duty_stddev: float
    ta_min_workload: int
    ta_max_workload: int
    ta_workload_difference: int
    ta_workload_stddev: float
    average_slot_room_slack: float
    average_slot_faculty_slack: float
    overall_efficiency_score: float
    score_breakdown: dict[str, float] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "min_student_gap_minutes": self.min_student_gap_minutes,
            "mean_student_gap_minutes": (
                round(self.mean_student_gap_minutes, 3)
                if self.mean_student_gap_minutes is not None
                else None
            ),
            "median_student_gap_minutes": (
                round(self.median_student_gap_minutes, 3)
                if self.median_student_gap_minutes is not None
                else None
            ),
            "same_day_consecutive_exam_pairs": self.same_day_consecutive_exam_pairs,
            "back_to_back_slot_pairs": self.back_to_back_slot_pairs,
            "overall_classroom_utilization": round(self.overall_classroom_utilization, 4),
            "active_regular_room_slots": self.active_regular_room_slots,
            "available_regular_room_slots": self.available_regular_room_slots,
            "unnecessary_room_activations": self.unnecessary_room_activations,
            "faculty_same_day_multi_duty_count": self.faculty_same_day_multi_duty_count,
            "faculty_consecutive_slot_duty_count": self.faculty_consecutive_slot_duty_count,
            "faculty_duty_stddev": round(self.faculty_duty_stddev, 4),
            "ta_min_workload": self.ta_min_workload,
            "ta_max_workload": self.ta_max_workload,
            "ta_workload_difference": self.ta_workload_difference,
            "ta_workload_stddev": round(self.ta_workload_stddev, 4),
            "average_slot_room_slack": round(self.average_slot_room_slack, 3),
            "average_slot_faculty_slack": round(self.average_slot_faculty_slack, 3),
            "overall_efficiency_score": round(self.overall_efficiency_score, 3),
            "score_breakdown": {
                k: round(v, 3) for k, v in self.score_breakdown.items()
            },
        }


@dataclass(frozen=True)
class FinalSystemResult:
    """Consolidated end-to-end ExamSync Phase 7 output for API and export consumption."""

    is_successful: bool
    overall_status: OverallSolutionStatus
    timetable_status: str
    allocation_status: str
    timetable_result: TimetableResult
    allocation_result: AllocationResult
    validation: EndToEndValidationReport
    optimization_metrics: OptimizationQualityReport
    utilization_stats: ResourceUtilizationStats
    workload_stats: WorkloadFairnessStats
    shortage_and_infeasibility_findings: tuple[ResourceShortageFinding, ...]
    solver_timings: dict[str, float]
    baseline_comparison: dict[str, Any] | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "is_successful": self.is_successful,
            "overall_status": self.overall_status.value,
            "timetable_status": self.timetable_status,
            "allocation_status": self.allocation_status,
            "solver_timings": {
                k: round(v, 6) for k, v in self.solver_timings.items()
            },
            "validation": self.validation.to_dict(),
            "optimization_metrics": self.optimization_metrics.to_dict(),
            "utilization_stats": self.utilization_stats.to_dict(),
            "workload_stats": self.workload_stats.to_dict(),
            "shortage_and_infeasibility_findings": [
                f.to_dict() for f in self.shortage_and_infeasibility_findings
            ],
            "baseline_comparison": self.baseline_comparison,
            "metadata": self.metadata,
        }
