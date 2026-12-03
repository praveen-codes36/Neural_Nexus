"""Solver-independent domain models and prepared optimization problem structures."""

from __future__ import annotations

from dataclasses import dataclass, field
import datetime as dt
from enum import Enum
from typing import Any

from engine.data.policy import PolicyConfig

SeatKey = tuple[str, str]  # (room_id, seat_id)


@dataclass(frozen=True)
class StudentSpec:
    student_id: str
    department: str
    semester: int
    requires_ground_floor: bool


@dataclass(frozen=True)
class SubjectSpec:
    exam_id: str
    department: str
    semester: int
    subject_name: str
    duration_minutes: int


@dataclass(frozen=True)
class SlotSpec:
    slot_id: str
    date: dt.date
    start_time: dt.time
    end_time: dt.time
    duration_minutes: int


@dataclass(frozen=True)
class SeatSpec:
    room_id: str
    seat_id: str
    row: int
    column: int

    @property
    def key(self) -> SeatKey:
        """Composite physical seat identity (room_id, seat_id)."""
        return (self.room_id, self.seat_id)


@dataclass(frozen=True)
class RoomSpec:
    room_id: str
    building: str
    floor: int
    exam_capacity: int
    rows: int
    columns: int
    accessible: bool
    room_type: str
    policy_required_tas: int
    recorded_required_tas: int


@dataclass(frozen=True)
class PersonnelSpec:
    person_id: str
    designation: str
    department: str
    requires_ground_floor: bool
    regular_quota: int | None
    reserve_quota: int
    is_teaching_assistant: bool


@dataclass(frozen=True)
class ConflictModel:
    """Symmetric loopless student-examination conflict representation."""

    student_to_exams: dict[str, set[str]]
    exam_to_students: dict[str, set[str]]
    exam_to_departments: dict[str, str]
    exam_conflicts: dict[str, set[str]]
    conflict_weights: dict[tuple[str, str], int]
    student_conflict_degree: dict[str, int]


@dataclass(frozen=True)
class SeatingModel:
    """Room layouts, composite seat adjacency, mixing metadata, and accessibility."""

    rooms_by_id: dict[str, RoomSpec]
    regular_room_ids: tuple[str, ...]
    sick_room_ids: tuple[str, ...]
    seats_by_key: dict[SeatKey, SeatSpec]
    room_seats: dict[str, tuple[SeatKey, ...]]
    horizontal_neighbors: dict[SeatKey, tuple[SeatKey, ...]]
    vertical_neighbors: dict[SeatKey, tuple[SeatKey, ...]]
    seat_adjacency: dict[SeatKey, tuple[SeatKey, ...]]
    room_to_available_slots: dict[str, tuple[str, ...]]
    slot_to_available_rooms: dict[str, tuple[str, ...]]
    room_required_tas: dict[str, int]
    accessible_room_ids: tuple[str, ...]
    accessible_student_ids: tuple[str, ...]
    student_eligible_rooms: dict[str, tuple[str, ...]]
    min_departments_per_regular_room: int
    adjacency_mode: str


@dataclass(frozen=True)
class StaffingModel:
    """Faculty and TA classifications, quotas, availability, reserve, and sick-room specs."""

    personnel_by_id: dict[str, PersonnelSpec]
    faculty_ids: tuple[str, ...]
    teaching_assistant_ids: tuple[str, ...]
    personnel_by_designation: dict[str, tuple[str, ...]]
    designation_quotas: dict[str, dict[str, Any]]
    regular_quotas: dict[str, int | None]
    reserve_quotas: dict[str, int]
    personnel_available_slots: dict[str, tuple[str, ...]]
    personnel_unavailable_slots: dict[str, tuple[str, ...]]
    slot_available_faculty: dict[str, tuple[str, ...]]
    slot_available_tas: dict[str, tuple[str, ...]]
    accessible_personnel_ids: tuple[str, ...]
    faculty_per_regular_room: int
    faculty_per_sick_room: int
    ta_per_sick_room: int
    sick_room_duty_counts_as_regular: bool
    reserve_base_room_id: str
    min_reserve_faculty_per_active_slot: int
    max_reserve_faculty_per_active_slot: int
    ta_max_workload_difference: int
    availability_consistency_passed: bool
    availability_consistency_mismatches: int


@dataclass(frozen=True)
class EligibilityModel:
    """Cross-domain slot and resource eligibility mappings."""

    exam_eligible_slots: dict[str, tuple[str, ...]]
    room_eligible_slots: dict[str, tuple[str, ...]]
    regular_room_eligible_slots: dict[str, tuple[str, ...]]
    sick_room_eligible_slots: dict[str, tuple[str, ...]]
    student_eligible_regular_rooms: dict[str, tuple[str, ...]]
    personnel_eligible_regular_slots: dict[str, tuple[str, ...]]
    personnel_eligible_reserve_slots: dict[str, tuple[str, ...]]
    personnel_eligible_sick_slots: dict[str, tuple[str, ...]]
    slot_available_regular_rooms: dict[str, tuple[str, ...]]
    slot_available_accessible_regular_rooms: dict[str, tuple[str, ...]]
    slot_available_sick_rooms: dict[str, tuple[str, ...]]


class ConstraintCategory(str, Enum):
    HARD = "hard"
    SOFT = "soft"


@dataclass(frozen=True)
class ConstraintDefinition:
    """Structured metadata and configurable specification for a single constraint."""

    constraint_id: str
    name: str
    category: ConstraintCategory
    description: str
    entities: tuple[str, ...]
    required_inputs: tuple[str, ...]
    evaluation_logic: str
    policy_dependencies: tuple[str, ...] = ()
    severity: str = "mandatory"
    configurable: bool = True

    def to_dict(self) -> dict[str, Any]:
        return {
            "constraint_id": self.constraint_id,
            "name": self.name,
            "category": self.category.value,
            "description": self.description,
            "entities": list(self.entities),
            "required_inputs": list(self.required_inputs),
            "evaluation_logic": self.evaluation_logic,
            "policy_dependencies": list(self.policy_dependencies),
            "severity": self.severity,
            "configurable": self.configurable,
        }


@dataclass(frozen=True)
class ConstraintRegistry:
    """Registry separating mandatory hard constraints from soft optimization objectives."""

    hard_constraints: tuple[ConstraintDefinition, ...]
    soft_objectives: tuple[ConstraintDefinition, ...]

    @property
    def all_constraints(self) -> tuple[ConstraintDefinition, ...]:
        return self.hard_constraints + self.soft_objectives

    def get(self, constraint_id: str) -> ConstraintDefinition | None:
        for item in self.all_constraints:
            if item.constraint_id == constraint_id:
                return item
        return None

    def to_dict(self) -> dict[str, Any]:
        return {
            "hard_count": len(self.hard_constraints),
            "soft_count": len(self.soft_objectives),
            "hard_constraints": [c.to_dict() for c in self.hard_constraints],
            "soft_objectives": [c.to_dict() for c in self.soft_objectives],
        }


class FeasibilityStatus(str, Enum):
    DEFINITE_INFEASIBILITY = "DEFINITE_INFEASIBILITY"
    POTENTIAL_INFEASIBILITY = "POTENTIAL_INFEASIBILITY"
    WARNING = "WARNING"
    FEASIBILITY_NOT_PROVEN = "FEASIBILITY_NOT_PROVEN"


@dataclass(frozen=True)
class FeasibilityFinding:
    """Individual resource or constraint interaction finding from preliminary checks."""

    finding_id: str
    domain: str
    status: FeasibilityStatus
    summary: str
    details: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "finding_id": self.finding_id,
            "domain": self.domain,
            "status": self.status.value,
            "summary": self.summary,
            "details": self.details,
        }


@dataclass(frozen=True)
class FeasibilityReport:
    """Preliminary feasibility analysis summary across all scheduling domains."""

    overall_status: FeasibilityStatus
    findings: tuple[FeasibilityFinding, ...]
    metrics: dict[str, Any]

    @property
    def has_definite_infeasibility(self) -> bool:
        return any(
            f.status == FeasibilityStatus.DEFINITE_INFEASIBILITY for f in self.findings
        )

    @property
    def has_potential_infeasibility(self) -> bool:
        return any(
            f.status == FeasibilityStatus.POTENTIAL_INFEASIBILITY for f in self.findings
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "overall_status": self.overall_status.value,
            "finding_count": len(self.findings),
            "counts_by_status": {
                status.value: sum(1 for f in self.findings if f.status == status)
                for status in FeasibilityStatus
            },
            "metrics": self.metrics,
            "findings": [f.to_dict() for f in self.findings],
        }


@dataclass(frozen=True)
class OptimizationProblem:
    """Solver-independent Phase 4 prepared optimization model for Phase 5."""

    # 1. Entity sets
    students: dict[str, StudentSpec]
    departments: tuple[str, ...]
    cohorts: tuple[tuple[str, int], ...]
    subjects: dict[str, SubjectSpec]
    registrations: tuple[tuple[str, str], ...]
    calendar_days: dict[dt.date, bool]
    exam_days: tuple[dt.date, ...]
    slots: dict[str, SlotSpec]
    policy: PolicyConfig

    # 2. Prepared sub-models & eligibility
    conflicts: ConflictModel
    seating: SeatingModel
    staffing: StaffingModel
    eligibility: EligibilityModel

    # 3. Constraint registry & preliminary feasibility
    constraints: ConstraintRegistry
    feasibility: FeasibilityReport

    # 4. Provenance metadata
    metadata: dict[str, Any] = field(default_factory=dict)

    def summary(self) -> dict[str, Any]:
        """Return a concise JSON-friendly summary of the prepared problem."""
        return {
            "entity_counts": {
                "students": len(self.students),
                "departments": len(self.departments),
                "cohorts": len(self.cohorts),
                "exams": len(self.subjects),
                "registrations": len(self.registrations),
                "exam_days_active": len(self.exam_days),
                "calendar_days_total": len(self.calendar_days),
                "slots": len(self.slots),
                "regular_rooms": len(self.seating.regular_room_ids),
                "sick_rooms": len(self.seating.sick_room_ids),
                "seats": len(self.seating.seats_by_key),
                "faculty": len(self.staffing.faculty_ids),
                "teaching_assistants": len(self.staffing.teaching_assistant_ids),
            },
            "conflict_edges": len(self.conflicts.conflict_weights),
            "adjacency_edges": sum(
                len(nbrs) for nbrs in self.seating.seat_adjacency.values()
            )
            // 2,
            "hard_constraints": len(self.constraints.hard_constraints),
            "soft_objectives": len(self.constraints.soft_objectives),
            "feasibility_status": self.feasibility.overall_status.value,
            "metadata": self.metadata,
        }
