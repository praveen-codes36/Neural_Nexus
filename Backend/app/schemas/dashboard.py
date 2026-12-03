from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class DashboardCounts(BaseModel):
    departments: int
    students: int
    courses: int
    registrations: int
    faculty: int
    teaching_assistants: int
    rooms: int
    examination_sessions: int
    schedule_versions: int


class DashboardScheduleState(BaseModel):
    version_id: int | None
    version_number: int | None
    status: str | None
    validation_status: str | None
    latest_run_id: int | None
    latest_run_status: str | None


class DashboardValidationSummary(BaseModel):
    status: Literal["VALID", "INVALID", "PENDING", "NOT_RUN"]
    checks_run: int
    violation_count: int


class DashboardResourceUtilization(BaseModel):
    assigned_seats: int
    assigned_capacity: int
    utilization_percent: float | None


class DashboardStatsResponse(BaseModel):
    generated_at: datetime
    semester_id: int | None
    department_scope: list[int] | None
    counts: DashboardCounts
    schedule: DashboardScheduleState
    validation: DashboardValidationSummary
    resource_utilization: DashboardResourceUtilization
