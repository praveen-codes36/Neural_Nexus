from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.dependencies.authz import (
    GLOBAL_SCOPE_ROLES,
    get_user_department_ids,
    require_permissions,
)
from app.core.database import get_db
from app.core.exceptions import AppError
from app.models.academic import Course, Department, Registration, Semester, Student
from app.models.auth import RoleName, User
from app.models.resource import ExamDay, ExamSlot, FacultyProfile, Room, TAProfile
from app.models.schedule import (
    RoomAssignment,
    ScheduleRun,
    ScheduleVersion,
    SeatAssignment,
)
from app.schemas.dashboard import (
    DashboardCounts,
    DashboardResourceUtilization,
    DashboardScheduleState,
    DashboardStatsResponse,
    DashboardValidationSummary,
)

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])


def _count(db: Session, model: Any, *conditions: Any) -> int:
    return int(db.scalar(select(func.count()).select_from(model).where(*conditions)) or 0)


@router.get("/stats", response_model=DashboardStatsResponse)
def get_dashboard_stats(
    semester_id: int | None = Query(default=None, ge=1),
    actor: User = Depends(require_permissions("stats:read")),
    db: Session = Depends(get_db),
) -> DashboardStatsResponse:
    department_scope: list[int] | None = None
    if actor.role.name in GLOBAL_SCOPE_ROLES:
        department_condition = None
    elif actor.role.name == RoleName.DEPT_COORDINATOR.value:
        department_scope = sorted(get_user_department_ids(actor))
        department_condition = (
            Course.department_id.in_(department_scope)
            if department_scope
            else Course.department_id == -1
        )
    else:
        raise AppError(
            code="DASHBOARD_SCOPE_DENIED",
            message="Dashboard statistics are not available for this role.",
            status_code=403,
        )

    if semester_id is None:
        semester_stmt = (
            select(Semester)
            .where(Semester.is_active.is_(True))
            .order_by(Semester.start_date.desc(), Semester.id.desc())
        )
        semester = db.scalars(semester_stmt).first()
        semester_id = semester.id if semester else None
    elif db.get(Semester, semester_id) is None:
        raise AppError(
            code="SEMESTER_NOT_FOUND",
            message="Semester not found.",
            status_code=404,
        )

    course_conditions = [Course.is_active.is_(True)]
    student_conditions = [Student.is_active.is_(True)]
    registration_conditions = [Registration.is_eligible.is_(True)]
    if semester_id is not None:
        course_conditions.append(Course.semester_id == semester_id)
        student_conditions.append(Student.semester_id == semester_id)
        registration_conditions.append(Registration.semester_id == semester_id)
    if department_condition is not None:
        course_conditions.append(department_condition)
        student_conditions.append(
            Student.department_id.in_(department_scope)
            if department_scope
            else Student.department_id == -1
        )
        registration_conditions.append(
            Registration.course_id.in_(select(Course.id).where(department_condition))
        )

    if department_scope is None:
        department_count = _count(db, Department, Department.is_active.is_(True))
        faculty_conditions = [FacultyProfile.is_active.is_(True)]
        ta_conditions = [TAProfile.is_active.is_(True)]
    else:
        department_count = len(department_scope)
        faculty_conditions = [
            FacultyProfile.is_active.is_(True),
            FacultyProfile.department_id.in_(department_scope)
            if department_scope
            else FacultyProfile.department_id == -1,
        ]
        ta_conditions = [
            TAProfile.is_active.is_(True),
            TAProfile.department_id.in_(department_scope)
            if department_scope
            else TAProfile.department_id == -1,
        ]

    counts = DashboardCounts(
        departments=department_count,
        students=_count(db, Student, *student_conditions),
        courses=_count(db, Course, *course_conditions),
        registrations=_count(db, Registration, *registration_conditions),
        faculty=_count(db, FacultyProfile, *faculty_conditions),
        teaching_assistants=_count(db, TAProfile, *ta_conditions),
        rooms=_count(db, Room, Room.is_active.is_(True)),
        examination_sessions=(
            int(
                db.scalar(
                    select(func.count(ExamSlot.id))
                    .join(ExamDay, ExamDay.id == ExamSlot.exam_day_id)
                    .where(
                        ExamDay.is_active.is_(True),
                        ExamSlot.is_active.is_(True),
                        ExamDay.semester_id == semester_id,
                    )
                )
                or 0
            )
            if semester_id is not None
            else 0
        ),
        schedule_versions=(
            _count(db, ScheduleVersion, ScheduleVersion.semester_id == semester_id)
            if semester_id is not None
            else 0
        ),
    )

    latest_version = (
        db.scalars(
            select(ScheduleVersion)
            .where(ScheduleVersion.semester_id == semester_id)
            .order_by(ScheduleVersion.version_number.desc())
        ).first()
        if semester_id is not None
        else None
    )
    latest_run = (
        db.scalars(
            select(ScheduleRun)
            .where(ScheduleRun.semester_id == semester_id)
            .order_by(ScheduleRun.created_at.desc(), ScheduleRun.id.desc())
        ).first()
        if semester_id is not None
        else None
    )
    report = latest_version.validation_report_json if latest_version else {}
    validation = DashboardValidationSummary(
        status=(latest_version.validation_status if latest_version else "NOT_RUN"),
        checks_run=len(report.get("checks_run", [])),
        violation_count=int(report.get("violation_count", 0)),
    )

    assigned_seats = 0
    assigned_capacity = 0
    if latest_version is not None:
        seat_stmt = select(func.count(SeatAssignment.id)).where(
            SeatAssignment.version_id == latest_version.id
        )
        capacity_stmt = (
            select(func.coalesce(func.sum(Room.regular_capacity), 0))
            .select_from(RoomAssignment)
            .join(Room, Room.id == RoomAssignment.room_id)
            .where(RoomAssignment.version_id == latest_version.id)
        )
        if department_condition is not None:
            scoped_course_ids = select(Course.id).where(department_condition)
            seat_stmt = seat_stmt.where(SeatAssignment.course_id.in_(scoped_course_ids))
            capacity_stmt = capacity_stmt.where(RoomAssignment.course_id.in_(scoped_course_ids))
        assigned_seats = int(db.scalar(seat_stmt) or 0)
        assigned_capacity = int(db.scalar(capacity_stmt) or 0)

    utilization = DashboardResourceUtilization(
        assigned_seats=assigned_seats,
        assigned_capacity=assigned_capacity,
        utilization_percent=(
            round(assigned_seats / assigned_capacity * 100, 2) if assigned_capacity else None
        ),
    )
    schedule = DashboardScheduleState(
        version_id=latest_version.id if latest_version else None,
        version_number=latest_version.version_number if latest_version else None,
        status=latest_version.status if latest_version else None,
        validation_status=latest_version.validation_status if latest_version else None,
        latest_run_id=latest_run.id if latest_run else None,
        latest_run_status=latest_run.status if latest_run else None,
    )
    return DashboardStatsResponse(
        generated_at=datetime.now(UTC),
        semester_id=semester_id,
        department_scope=department_scope,
        counts=counts,
        schedule=schedule,
        validation=validation,
        resource_utilization=utilization,
    )
