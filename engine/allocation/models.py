"""Domain models, configuration, shortage findings, and result containers for Phase 6."""

from __future__ import annotations

from dataclasses import dataclass, field
import datetime as dt
from enum import Enum
from typing import Any


class AllocationStatus(str, Enum):
    """Explicit solver termination statuses for Phase 6 resource allocation."""

    OPTIMAL = "OPTIMAL"
    FEASIBLE = "FEASIBLE"
    INFEASIBLE = "INFEASIBLE"
    UNKNOWN = "UNKNOWN"
    MODEL_INVALID = "MODEL_INVALID"


class ShortageSeverity(str, Enum):
    """Severity classification for resource shortage and infeasibility findings."""

    DEFINITE_INFEASIBILITY = "DEFINITE_INFEASIBILITY"
    POTENTIAL_INFEASIBILITY = "POTENTIAL_INFEASIBILITY"
    WARNING = "WARNING"
    FEASIBILITY_NOT_PROVEN = "FEASIBILITY_NOT_PROVEN"


@dataclass(frozen=True)
class AllocationConfig:
    """Configurable solver and policy semantics for Phase 6 resource allocation."""

    max_time_seconds: float = 30.0
    num_search_workers: int = 4
    random_seed: int = 42
    allow_multi_exam_per_room: bool = True
    exact_faculty_quotas: bool = True
    room_activation_weight: int = 100
    fragmentation_weight: int = 10
    staff_fairness_weight: int = 50
    max_backtrack_attempts: int = 5


@dataclass(frozen=True)
class ResourceShortageFinding:
    """Structured explanation of a shortage, conflict, or feasibility warning."""

    issue_id: str
    category: str
    severity: ShortageSeverity
    affected_exam: str | None = None
    affected_slot: str | None = None
    affected_resource: str | None = None
    constraint_involved: str = ""
    required_count: int | None = None
    available_count: int | None = None
    explanation: str = ""
    suggested_investigation: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "issue_id": self.issue_id,
            "category": self.category,
            "severity": self.severity.value,
            "affected_exam": self.affected_exam,
            "affected_slot": self.affected_slot,
            "affected_resource": self.affected_resource,
            "constraint_involved": self.constraint_involved,
            "required_count": self.required_count,
            "available_count": self.available_count,
            "explanation": self.explanation,
            "suggested_investigation": self.suggested_investigation,
        }


@dataclass(frozen=True)
class ExamRoomAllocation:
    """Examination-to-room assignment summary for one (exam_id, room_id, slot_id)."""

    exam_id: str
    room_id: str
    date: dt.date
    slot_id: str
    student_count: int
    room_capacity: int
    occupied_seat_count: int
    department_count: int
    utilization_ratio: float

    def to_dict(self) -> dict[str, Any]:
        return {
            "exam_id": self.exam_id,
            "room_id": self.room_id,
            "date": self.date.isoformat(),
            "slot_id": self.slot_id,
            "student_count": self.student_count,
            "room_capacity": self.room_capacity,
            "occupied_seat_count": self.occupied_seat_count,
            "department_count": self.department_count,
            "utilization_ratio": self.utilization_ratio,
        }


@dataclass(frozen=True)
class StudentSeatAssignment:
    """Individual student physical seat assignment preserving composite seat identity."""

    student_id: str
    exam_id: str
    room_id: str
    seat_id: str
    row: int
    column: int
    department: str
    semester: int
    date: dt.date
    slot_id: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "student_id": self.student_id,
            "exam_id": self.exam_id,
            "room_id": self.room_id,
            "seat_id": self.seat_id,
            "row": self.row,
            "column": self.column,
            "department": self.department,
            "semester": self.semester,
            "date": self.date.isoformat(),
            "slot_id": self.slot_id,
        }


@dataclass(frozen=True)
class FacultyDutyAssignment:
    """Regular classroom faculty invigilator assignment."""

    person_id: str
    designation: str
    exam_id: str
    exam_ids: tuple[str, ...]
    room_id: str
    date: dt.date
    slot_id: str
    duty_type: str = "regular_invigilator"

    def to_dict(self) -> dict[str, Any]:
        return {
            "person_id": self.person_id,
            "designation": self.designation,
            "exam_id": self.exam_id,
            "exam_ids": list(self.exam_ids),
            "room_id": self.room_id,
            "date": self.date.isoformat(),
            "slot_id": self.slot_id,
            "duty_type": self.duty_type,
        }


@dataclass(frozen=True)
class ReserveDutyAssignment:
    """Active-slot reserve faculty assignment stationed at reserve_base."""

    person_id: str
    designation: str
    date: dt.date
    slot_id: str
    duty_type: str = "reserve"
    reserve_base_room_id: str = "SICK"
    reserve_category: str = "general_reserve"

    def to_dict(self) -> dict[str, Any]:
        return {
            "person_id": self.person_id,
            "designation": self.designation,
            "date": self.date.isoformat(),
            "slot_id": self.slot_id,
            "duty_type": self.duty_type,
            "reserve_base_room_id": self.reserve_base_room_id,
            "reserve_category": self.reserve_category,
        }


@dataclass(frozen=True)
class SickRoomAssignment:
    """Dedicated sick-room faculty staffing assignment for an active slot."""

    person_id: str
    designation: str
    duty_type: str
    sick_room_id: str
    date: dt.date
    slot_id: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "person_id": self.person_id,
            "designation": self.designation,
            "duty_type": self.duty_type,
            "sick_room_id": self.sick_room_id,
            "date": self.date.isoformat(),
            "slot_id": self.slot_id,
        }


@dataclass(frozen=True)
class TADutyAssignment:
    """Teaching assistant classroom assignment with total workload tracking."""

    person_id: str
    room_id: str
    exam_id: str
    exam_ids: tuple[str, ...]
    date: dt.date
    slot_id: str
    workload_total: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "person_id": self.person_id,
            "room_id": self.room_id,
            "exam_id": self.exam_id,
            "exam_ids": list(self.exam_ids),
            "date": self.date.isoformat(),
            "slot_id": self.slot_id,
            "workload_total": self.workload_total,
        }


@dataclass(frozen=True)
class ResourceUtilizationStats:
    """Summary of room activations, seat usage, and accessibility coverage."""

    active_regular_room_slots: int
    available_regular_room_slots: int
    total_seats_occupied: int
    total_active_room_capacity: int
    overall_seat_utilization: float
    active_rooms_per_slot: dict[str, int]
    accessible_students_seated: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "active_regular_room_slots": self.active_regular_room_slots,
            "available_regular_room_slots": self.available_regular_room_slots,
            "total_seats_occupied": self.total_seats_occupied,
            "total_active_room_capacity": self.total_active_room_capacity,
            "overall_seat_utilization": round(self.overall_seat_utilization, 4),
            "active_rooms_per_slot": self.active_rooms_per_slot,
            "accessible_students_seated": self.accessible_students_seated,
        }


@dataclass(frozen=True)
class WorkloadFairnessStats:
    """Workload distributions and fairness metrics across faculty and TAs."""

    faculty_regular_duties_by_person: dict[str, int]
    faculty_sick_duties_by_person: dict[str, int]
    faculty_reserve_duties_by_person: dict[str, int]
    ta_duties_by_person: dict[str, int]
    ta_min_workload: int
    ta_max_workload: int
    ta_workload_difference: int
    faculty_same_day_multi_duty_count: int

    def to_dict(self) -> dict[str, Any]:
        return {
            "faculty_regular_duties_by_person": self.faculty_regular_duties_by_person,
            "faculty_sick_duties_by_person": self.faculty_sick_duties_by_person,
            "faculty_reserve_duties_by_person": self.faculty_reserve_duties_by_person,
            "ta_duties_by_person": self.ta_duties_by_person,
            "ta_min_workload": self.ta_min_workload,
            "ta_max_workload": self.ta_max_workload,
            "ta_workload_difference": self.ta_workload_difference,
            "faculty_same_day_multi_duty_count": self.faculty_same_day_multi_duty_count,
        }


@dataclass(frozen=True)
class AllocationValidationReport:
    """Independent validation summary covering rooms, seating, faculty, reserve, sick, TAs."""

    is_valid: bool
    total_scheduled_exams: int
    total_registrations_seated: int
    total_active_regular_rooms: int
    total_seat_assignments: int
    total_regular_faculty_assignments: int
    total_reserve_assignments: int
    total_sick_room_assignments: int
    total_ta_assignments: int
    violations_by_category: dict[str, list[str]]
    warnings: list[str]

    @property
    def total_violations(self) -> int:
        return sum(len(v) for v in self.violations_by_category.values())

    def to_dict(self) -> dict[str, Any]:
        return {
            "is_valid": self.is_valid,
            "total_violations": self.total_violations,
            "total_scheduled_exams": self.total_scheduled_exams,
            "total_registrations_seated": self.total_registrations_seated,
            "total_active_regular_rooms": self.total_active_regular_rooms,
            "total_seat_assignments": self.total_seat_assignments,
            "total_regular_faculty_assignments": self.total_regular_faculty_assignments,
            "total_reserve_assignments": self.total_reserve_assignments,
            "total_sick_room_assignments": self.total_sick_room_assignments,
            "total_ta_assignments": self.total_ta_assignments,
            "violations_by_category": self.violations_by_category,
            "warnings": self.warnings,
        }


@dataclass(frozen=True)
class AllocationDiagnostics:
    """Execution timing and coordination diagnostics for Phase 6 allocation."""

    status: AllocationStatus
    solve_time_seconds: float
    backtrack_attempts: int
    model_stats: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "status": self.status.value,
            "solve_time_seconds": round(self.solve_time_seconds, 6),
            "backtrack_attempts": self.backtrack_attempts,
            "model_stats": self.model_stats,
        }


@dataclass(frozen=True)
class AllocationResult:
    """Complete structured output from Phase 6 resource allocation."""

    is_successful: bool
    is_partial: bool
    status: AllocationStatus
    timetable_status: str
    exam_room_allocations: tuple[ExamRoomAllocation, ...]
    student_seat_assignments: tuple[StudentSeatAssignment, ...]
    regular_faculty_roster: tuple[FacultyDutyAssignment, ...]
    reserve_faculty_roster: tuple[ReserveDutyAssignment, ...]
    sick_room_roster: tuple[SickRoomAssignment, ...]
    ta_roster: tuple[TADutyAssignment, ...]
    shortage_findings: tuple[ResourceShortageFinding, ...]
    validation: AllocationValidationReport
    utilization_stats: ResourceUtilizationStats
    workload_stats: WorkloadFairnessStats
    diagnostics: AllocationDiagnostics
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "is_successful": self.is_successful,
            "is_partial": self.is_partial,
            "status": self.status.value,
            "timetable_status": self.timetable_status,
            "metadata": self.metadata,
            "diagnostics": self.diagnostics.to_dict(),
            "utilization_stats": self.utilization_stats.to_dict(),
            "workload_stats": self.workload_stats.to_dict(),
            "validation": self.validation.to_dict(),
            "shortage_findings": [f.to_dict() for f in self.shortage_findings],
            "exam_room_allocations": [r.to_dict() for r in self.exam_room_allocations],
            "student_seat_assignments": [s.to_dict() for s in self.student_seat_assignments],
            "regular_faculty_roster": [f.to_dict() for f in self.regular_faculty_roster],
            "reserve_faculty_roster": [r.to_dict() for r in self.reserve_faculty_roster],
            "sick_room_roster": [s.to_dict() for s in self.sick_room_roster],
            "ta_roster": [t.to_dict() for t in self.ta_roster],
        }
