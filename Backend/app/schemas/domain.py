from datetime import date, datetime, time
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, model_validator


class DepartmentCreate(BaseModel):
    code: str = Field(min_length=2, max_length=20)
    name: str = Field(min_length=2, max_length=150)


class DepartmentUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=150)
    is_active: bool | None = None
    version: int = Field(ge=1)


class DepartmentResponse(BaseModel):
    id: int
    code: str
    name: str
    is_active: bool
    version: int


class SemesterCreate(BaseModel):
    code: str = Field(min_length=2, max_length=32)
    name: str = Field(min_length=2, max_length=120)
    start_date: date
    end_date: date

    @model_validator(mode="after")
    def validate_dates(self) -> "SemesterCreate":
        if self.end_date < self.start_date:
            raise ValueError("end_date must be on or after start_date.")
        return self


class SemesterUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    start_date: date | None = None
    end_date: date | None = None
    is_active: bool | None = None
    version: int = Field(ge=1)


class SemesterResponse(BaseModel):
    id: int
    code: str
    name: str
    start_date: date
    end_date: date
    is_active: bool
    version: int


class CourseCreate(BaseModel):
    code: str = Field(min_length=2, max_length=32)
    title: str = Field(min_length=2, max_length=200)
    department_id: int = Field(ge=1)
    semester_id: int = Field(ge=1)
    exam_duration_minutes: int = Field(default=180, ge=30, le=360)
    is_exam_required: bool = True


class CourseUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=2, max_length=200)
    exam_duration_minutes: int | None = Field(default=None, ge=30, le=360)
    is_exam_required: bool | None = None
    is_active: bool | None = None
    version: int = Field(ge=1)


class CourseResponse(BaseModel):
    id: int
    code: str
    title: str
    department_id: int
    semester_id: int
    exam_duration_minutes: int
    is_exam_required: bool
    is_active: bool
    version: int


class StudentCreate(BaseModel):
    roll_number: str = Field(min_length=2, max_length=40)
    full_name: str = Field(min_length=2, max_length=150)
    department_id: int = Field(ge=1)
    semester_id: int = Field(ge=1)
    user_id: int | None = Field(default=None, ge=1)
    date_of_birth: date | None = None
    verification_code: str | None = Field(default=None, min_length=4, max_length=64)
    is_pwd: bool = False
    requires_ground_floor: bool = False
    requires_sick_room: bool = False
    accessibility_notes: str | None = Field(default=None, max_length=1000)


class StudentUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    date_of_birth: date | None = None
    is_pwd: bool | None = None
    requires_ground_floor: bool | None = None
    requires_sick_room: bool | None = None
    accessibility_notes: str | None = Field(default=None, max_length=1000)
    is_active: bool | None = None
    version: int = Field(ge=1)


class StudentResponse(BaseModel):
    id: int
    roll_number: str
    full_name: str
    department_id: int
    semester_id: int
    user_id: int | None = None
    is_active: bool
    version: int
    # Privacy-sensitive fields omitted/masked unless caller has accessibility:read
    is_pwd: bool | None = None
    requires_ground_floor: bool | None = None
    requires_sick_room: bool | None = None
    accessibility_notes: str | None = None


class RegistrationCreate(BaseModel):
    student_id: int = Field(ge=1)
    course_id: int = Field(ge=1)
    semester_id: int = Field(ge=1)
    is_eligible: bool = True


class RegistrationResponse(BaseModel):
    id: int
    student_id: int
    course_id: int
    semester_id: int
    is_eligible: bool


class RoomCreate(BaseModel):
    code: str = Field(min_length=1, max_length=40)
    building: str = Field(min_length=1, max_length=100)
    floor: int = Field(default=0, ge=0, le=50)
    rows: int = Field(ge=1, le=100)
    cols: int = Field(ge=1, le=100)
    regular_capacity: int = Field(ge=1, le=5000)
    is_ground_floor: bool = True
    is_accessible: bool = False
    is_sick_room: bool = False

    @model_validator(mode="after")
    def validate_grid_capacity(self) -> "RoomCreate":
        if self.rows * self.cols < self.regular_capacity:
            raise ValueError("rows * cols must be >= regular_capacity.")
        return self


class RoomUpdate(BaseModel):
    building: str | None = Field(default=None, min_length=1, max_length=100)
    floor: int | None = Field(default=None, ge=0, le=50)
    rows: int | None = Field(default=None, ge=1, le=100)
    cols: int | None = Field(default=None, ge=1, le=100)
    regular_capacity: int | None = Field(default=None, ge=1, le=5000)
    is_ground_floor: bool | None = None
    is_accessible: bool | None = None
    is_sick_room: bool | None = None
    is_active: bool | None = None
    version: int = Field(ge=1)


class RoomResponse(BaseModel):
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
    is_active: bool
    version: int


class RoomLayoutSeat(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    id: str = Field(min_length=1, max_length=100)
    room_id: str = Field(alias="roomId", min_length=1, max_length=100)
    row: int = Field(ge=1, le=100)
    column: int = Field(ge=1, le=100)
    label: str = Field(min_length=1, max_length=10)
    accessible: bool
    usable: bool


class RoomLayoutUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rows: int = Field(ge=1, le=100)
    columns: int = Field(ge=1, le=100)
    seats: list[RoomLayoutSeat] = Field(min_length=1, max_length=10000)

    @model_validator(mode="after")
    def validate_layout(self) -> "RoomLayoutUpdate":
        if len(self.seats) != self.rows * self.columns:
            raise ValueError("seats must contain exactly one entry for every grid coordinate.")
        if len({seat.id for seat in self.seats}) != len(self.seats):
            raise ValueError("seat ids must be unique.")
        if len({seat.label.strip().casefold() for seat in self.seats}) != len(self.seats):
            raise ValueError("seat labels must be unique.")
        coordinates = {(seat.row, seat.column) for seat in self.seats}
        expected = {
            (row, column)
            for row in range(1, self.rows + 1)
            for column in range(1, self.columns + 1)
        }
        if coordinates != expected:
            raise ValueError("seats must cover the layout grid without duplicate coordinates.")
        if not any(seat.usable for seat in self.seats):
            raise ValueError("a room layout must contain at least one usable seat.")
        return self


class ExamDayCreate(BaseModel):
    semester_id: int = Field(ge=1)
    exam_date: date
    day_index: int = Field(ge=0)


class ExamDayUpdate(BaseModel):
    exam_date: date | None = None
    day_index: int | None = Field(default=None, ge=0)
    is_active: bool | None = None
    version: int = Field(ge=1)


class ExamDayResponse(BaseModel):
    id: int
    semester_id: int
    exam_date: date
    day_index: int
    is_active: bool
    version: int


class ExamSlotCreate(BaseModel):
    exam_day_id: int = Field(ge=1)
    slot_code: str = Field(min_length=1, max_length=32)
    start_time: time
    end_time: time
    slot_order: int = Field(ge=0)

    @model_validator(mode="after")
    def validate_times(self) -> "ExamSlotCreate":
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time.")
        return self


class ExamSlotUpdate(BaseModel):
    start_time: time | None = None
    end_time: time | None = None
    slot_order: int | None = Field(default=None, ge=0)
    is_active: bool | None = None
    version: int = Field(ge=1)


class ExamSlotResponse(BaseModel):
    id: int
    exam_day_id: int
    slot_code: str
    start_time: time
    end_time: time
    slot_order: int
    is_active: bool
    version: int


class FacultyCreate(BaseModel):
    user_id: int = Field(ge=1)
    employee_code: str = Field(min_length=2, max_length=40)
    department_id: int = Field(ge=1)
    designation: str = Field(default="Faculty", min_length=2, max_length=80)
    max_duties_override: int | None = Field(default=None, ge=0, le=100)


class FacultyUpdate(BaseModel):
    designation: str | None = Field(default=None, min_length=2, max_length=80)
    max_duties_override: int | None = Field(default=None, ge=0, le=100)
    is_active: bool | None = None
    version: int = Field(ge=1)


class FacultyResponse(BaseModel):
    id: int
    user_id: int
    employee_code: str
    department_id: int
    designation: str
    max_duties_override: int | None = None
    is_active: bool
    version: int


class TACreate(BaseModel):
    user_id: int = Field(ge=1)
    ta_code: str = Field(min_length=2, max_length=40)
    department_id: int = Field(ge=1)
    student_id: int | None = Field(default=None, ge=1)
    max_duties_override: int | None = Field(default=None, ge=0, le=100)


class TAUpdate(BaseModel):
    student_id: int | None = Field(default=None, ge=1)
    max_duties_override: int | None = Field(default=None, ge=0, le=100)
    is_active: bool | None = None
    version: int = Field(ge=1)


class TAResponse(BaseModel):
    id: int
    user_id: int
    ta_code: str
    department_id: int
    student_id: int | None = None
    max_duties_override: int | None = None
    is_active: bool
    version: int


class AvailabilityCreate(BaseModel):
    exam_slot_id: int = Field(ge=1)
    department_id: int = Field(ge=1)
    is_available: bool = False
    reason: str = Field(default="", max_length=1000)


class AvailabilityReviewRequest(BaseModel):
    status: str = Field(pattern="^(APPROVED|REJECTED)$")
    review_note: str | None = Field(default=None, max_length=1000)
    version: int = Field(ge=1)


class AvailabilityResponse(BaseModel):
    id: int
    user_id: int
    department_id: int
    exam_slot_id: int
    is_available: bool
    reason: str
    status: str
    reviewed_by_user_id: int | None = None
    review_note: str | None = None
    version: int


class PolicyConfigUpsert(BaseModel):
    model_config = ConfigDict(extra="forbid")

    max_exams_per_student_per_day: int = Field(default=1, ge=1, le=5)
    min_prep_gap_slots: int = Field(default=1, ge=0, le=20)
    enforce_prep_gap_hard: bool = False
    min_departments_per_room: int = Field(default=2, ge=1, le=10)
    faculty_min_duties: int = Field(default=0, ge=0, le=50)
    faculty_max_duties: int = Field(default=6, ge=1, le=50)
    forbid_own_course_invigilation: bool = True
    reserve_faculty_per_slot: int = Field(default=2, ge=0, le=50)
    ta_students_per_ta: int = Field(default=30, ge=1, le=200)
    ta_min_per_room: int = Field(default=1, ge=0, le=10)
    ta_max_duties: int = Field(default=6, ge=1, le=50)
    ta_workload_balance_tolerance: int = Field(default=2, ge=0, le=20)
    sick_room_faculty_required: int = Field(default=1, ge=0, le=10)
    sick_room_ta_required: int = Field(default=1, ge=0, le=10)
    pwd_require_ground_floor: bool = True
    seating_window_start: datetime | None = None
    seating_window_end: datetime | None = None
    lock_window_start: datetime | None = None
    public_lookup_enabled: bool = True
    student_verification_mode: str = Field(
        default="ROLL_AND_DOB", pattern="^(ROLL_AND_DOB|ROLL_AND_CODE)$"
    )
    solver_time_limit_seconds: float = Field(default=30.0, gt=0.5, le=600.0)
    extra_policies: dict[str, Any] = Field(default_factory=dict)
    version: int | None = Field(default=None, ge=1)

    @model_validator(mode="after")
    def validate_faculty_quotas(self) -> "PolicyConfigUpsert":
        if self.faculty_min_duties > self.faculty_max_duties:
            raise ValueError("faculty_min_duties cannot exceed faculty_max_duties.")
        if (self.seating_window_start is None) != (self.seating_window_end is None):
            raise ValueError("seating_window_start and seating_window_end must be set together.")
        if (
            self.seating_window_start is not None
            and self.seating_window_end is not None
            and self.seating_window_end <= self.seating_window_start
        ):
            raise ValueError("seating_window_end must be after seating_window_start.")
        return self


class PolicyConfigResponse(BaseModel):
    id: int
    semester_id: int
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
    seating_window_start: datetime | None = None
    seating_window_end: datetime | None = None
    lock_window_start: datetime | None = None
    public_lookup_enabled: bool
    student_verification_mode: str
    solver_time_limit_seconds: float
    extra_policies: dict[str, Any]
    version: int


class PolicyRevisionResponse(BaseModel):
    id: int
    policy_config_id: int
    changed_by_user_id: int | None = None
    snapshot_json: dict[str, Any]
    created_at: datetime
