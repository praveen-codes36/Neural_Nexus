from dataclasses import dataclass, field
from datetime import date, time
from typing import Any


@dataclass(frozen=True)
class PolicySnapshot:
    max_exams_per_student_per_day: int
    min_prep_gap_slots: int
    enforce_prep_gap_hard: bool
    min_departments_per_room: int
    faculty_min_duties: int
    faculty_max_duties: int
    forbid_own_course_invigilation: bool
    reserve_faculty_per_slot: int
    ta_students_per_ta: int
    ta_min_per_room: int
    ta_max_duties: int
    ta_workload_balance_tolerance: int
    sick_room_faculty_required: int
    sick_room_ta_required: int
    pwd_require_ground_floor: bool
    solver_time_limit_seconds: float

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "PolicySnapshot":
        return cls(
            max_exams_per_student_per_day=int(data["max_exams_per_student_per_day"]),
            min_prep_gap_slots=int(data["min_prep_gap_slots"]),
            enforce_prep_gap_hard=bool(data["enforce_prep_gap_hard"]),
            min_departments_per_room=int(data["min_departments_per_room"]),
            faculty_min_duties=int(data["faculty_min_duties"]),
            faculty_max_duties=int(data["faculty_max_duties"]),
            forbid_own_course_invigilation=bool(data["forbid_own_course_invigilation"]),
            reserve_faculty_per_slot=int(data["reserve_faculty_per_slot"]),
            ta_students_per_ta=int(data["ta_students_per_ta"]),
            ta_min_per_room=int(data["ta_min_per_room"]),
            ta_max_duties=int(data["ta_max_duties"]),
            ta_workload_balance_tolerance=int(data["ta_workload_balance_tolerance"]),
            sick_room_faculty_required=int(data["sick_room_faculty_required"]),
            sick_room_ta_required=int(data["sick_room_ta_required"]),
            pwd_require_ground_floor=bool(data["pwd_require_ground_floor"]),
            solver_time_limit_seconds=float(data["solver_time_limit_seconds"]),
        )


@dataclass(frozen=True)
class CourseInput:
    id: int
    code: str
    department_id: int
    exam_duration_minutes: int


@dataclass(frozen=True)
class StudentInput:
    id: int
    roll_number: str
    department_id: int
    is_pwd: bool
    requires_ground_floor: bool
    requires_sick_room: bool


@dataclass(frozen=True)
class RoomInput:
    id: int
    code: str
    building: str
    floor: int
    rows: int
    cols: int
    regular_capacity: int
    is_ground_floor: bool
    is_accessible: bool
    is_sick_room: bool
    usable_seat_coordinates: tuple[tuple[int, int], ...] | None = None
    accessible_seat_coordinates: tuple[tuple[int, int], ...] | None = None


@dataclass(frozen=True)
class SlotInput:
    id: int
    exam_day_id: int
    exam_date: date
    day_index: int
    slot_code: str
    start_time: time
    end_time: time
    slot_order: int
    global_order: int


@dataclass(frozen=True)
class FacultyInput:
    id: int
    user_id: int
    employee_code: str
    department_id: int
    max_duties_override: int | None
    unavailable_slot_ids: frozenset[int] = field(default_factory=frozenset)


@dataclass(frozen=True)
class TAInput:
    id: int
    user_id: int
    ta_code: str
    department_id: int
    student_id: int | None
    max_duties_override: int | None
    unavailable_slot_ids: frozenset[int] = field(default_factory=frozenset)


@dataclass(frozen=True)
class SolverDataset:
    semester_id: int
    dataset_checksum: str
    policy: PolicySnapshot
    courses: dict[int, CourseInput]
    students: dict[int, StudentInput]
    registrations: dict[int, frozenset[int]]  # course_id -> set[student_id]
    rooms: dict[int, RoomInput]
    slots: dict[int, SlotInput]
    faculty: dict[int, FacultyInput]
    tas: dict[int, TAInput]
    # Optional pinned assignments for repair / what-if
    pinned_course_slots: dict[int, int] = field(default_factory=dict)
    faculty_course_conflicts: dict[int, frozenset[int]] = field(default_factory=dict)


@dataclass(frozen=True)
class InfeasibilityFinding:
    stage: str
    code: str
    message: str
    details: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class SeatPlacement:
    student_id: int
    course_id: int
    department_id: int
    exam_slot_id: int
    room_id: int
    seat_row: int
    seat_col: int
    is_sick_room_seat: bool


@dataclass(frozen=True)
class RoomAllocation:
    course_id: int
    exam_slot_id: int
    room_id: int
    allocated_count: int


@dataclass(frozen=True)
class FacultyDuty:
    faculty_id: int
    exam_slot_id: int
    room_id: int | None
    is_reserve: bool


@dataclass(frozen=True)
class TADuty:
    ta_id: int
    exam_slot_id: int
    room_id: int


@dataclass
class PipelineResult:
    status: str  # SUCCEEDED, INFEASIBLE, FAILED
    seed: int
    dataset_checksum: str
    stage_timings: dict[str, float] = field(default_factory=dict)
    solver_statuses: dict[str, str] = field(default_factory=dict)
    findings: list[InfeasibilityFinding] = field(default_factory=list)
    exam_assignments: dict[int, int] = field(default_factory=dict)  # course_id -> slot_id
    room_assignments: list[RoomAllocation] = field(default_factory=list)
    seat_assignments: list[SeatPlacement] = field(default_factory=list)
    faculty_assignments: list[FacultyDuty] = field(default_factory=list)
    ta_assignments: list[TADuty] = field(default_factory=list)
