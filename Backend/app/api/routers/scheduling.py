import json
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from app.api.dependencies.auth import public_endpoint
from app.api.dependencies.authz import (
    GLOBAL_SCOPE_ROLES,
    get_user_department_ids,
    require_permissions,
)
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.exceptions import AppError
from app.models.academic import Course, Semester
from app.models.auth import RoleName, User
from app.models.resource import ExamDay, ExamSlot, FacultyProfile, Room, TAProfile
from app.models.schedule import (
    ExamAssignment,
    FacultyAssignment,
    RoomAssignment,
    RunStatus,
    ScheduleDiff,
    ScheduleRun,
    ScheduleValidationAttempt,
    ScheduleVersion,
    TAAssignment,
    ValidationStatus,
    VersionStatus,
)
from app.schemas.common import PaginatedResponse
from app.services.schedule_service import (
    ScheduleDispatchError,
    consume_sse_ticket,
    create_schedule_run,
    create_sse_ticket,
    dispatch_schedule_run,
    record_validation_attempt,
    schedule_job_snapshot,
    serialize_schedule_version,
)
from app.validators.independent_validator import validate_schedule_version

router = APIRouter(tags=["Scheduling"])


def _assert_schedule_scope(db: Session, actor: User, semester_id: int) -> None:
    if actor.role.name in GLOBAL_SCOPE_ROLES:
        return
    if actor.role.name == RoleName.DEPT_COORDINATOR.value:
        allowed_department_ids = get_user_department_ids(actor)
        semester_department_ids = set(
            db.scalars(
                select(Course.department_id).where(Course.semester_id == semester_id).distinct()
            ).all()
        )
        if semester_department_ids.issubset(allowed_department_ids):
            return
    raise AppError(
        code="SCHEDULE_SCOPE_DENIED",
        message="You are not authorized to access this schedule's data.",
        status_code=status.HTTP_403_FORBIDDEN,
    )


class ScheduleRunCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    semester_id: int = Field(alias="semesterId", ge=1)
    random_seed: int = Field(default=42, alias="randomSeed", ge=0, le=2**31 - 1)


class ScheduleVersionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    semester_id: int
    run_id: int
    parent_version_id: int | None
    version_number: int
    run_mode: str
    status: str
    is_locked: bool
    validation_status: str
    validation_report_json: dict[str, Any]
    dataset_checksum: str
    published_at: datetime | None


class LockRequest(BaseModel):
    is_locked: bool


class ScenarioRunRequest(BaseModel):
    random_seed: int = Field(default=42, alias="randomSeed", ge=0, le=2**31 - 1)
    type: str = Field(
        pattern="^(faculty-unavailable|ta-unavailable|room-unavailable|room-capacity-change|session-unavailable)$"
    )
    target_id: int = Field(alias="targetId", ge=1)
    target_label: str | None = Field(default=None, alias="targetLabel", max_length=120)
    new_room_capacity: int | None = Field(default=None, alias="newRoomCapacity", ge=1, le=5000)
    min_prep_gap_slots: int | None = Field(default=None, alias="minPrepGapSlots", ge=0, le=20)


def _get_run_or_404(db: Session, run_id: int) -> ScheduleRun:
    run = db.get(ScheduleRun, run_id)
    if run is None:
        raise AppError(
            code="SCHEDULE_RUN_NOT_FOUND",
            message="Schedule run not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return run


def _get_version_or_404(db: Session, version_id: int) -> ScheduleVersion:
    version = db.get(ScheduleVersion, version_id)
    if version is None:
        raise AppError(
            code="SCHEDULE_VERSION_NOT_FOUND",
            message="Schedule version not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return version


@router.post("/scheduling/jobs", status_code=status.HTTP_202_ACCEPTED)
def start_schedule_generation(
    payload: ScheduleRunCreate,
    actor: User = Depends(require_permissions("schedules:run")),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    if db.get(Semester, payload.semester_id) is None:
        raise AppError(
            code="SEMESTER_NOT_FOUND",
            message="Semester not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    run = create_schedule_run(
        db,
        semester_id=payload.semester_id,
        actor_user_id=actor.id,
        random_seed=payload.random_seed,
    )
    snapshot = schedule_job_snapshot(run)
    try:
        dispatch_schedule_run(db, run, test_mode=settings.APP_ENV == "test")
    except ScheduleDispatchError as exc:
        raise AppError(
            code="SCHEDULE_DISPATCH_FAILED",
            message=(
                "The schedule run was saved but could not be queued. "
                "It will be retried automatically."
            ),
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        ) from exc
    return {"jobId": str(run.id), "initialStatus": snapshot}


@router.get("/scheduling/jobs/{job_id}")
def get_schedule_generation_status(
    job_id: int,
    actor: User = Depends(require_permissions("schedules:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    run = _get_run_or_404(db, job_id)
    _assert_schedule_scope(db, actor, run.semester_id)
    return schedule_job_snapshot(run)


@router.get("/scheduling/jobs/{job_id}/result")
def get_schedule_generation_result(
    job_id: int,
    actor: User = Depends(require_permissions("schedules:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    run = _get_run_or_404(db, job_id)
    _assert_schedule_scope(db, actor, run.semester_id)
    if run.status != RunStatus.SUCCEEDED.value:
        raise AppError(
            code="SCHEDULE_RESULT_NOT_READY",
            message="A completed successful schedule result is not available.",
            status_code=status.HTTP_409_CONFLICT,
        )
    version = db.scalars(select(ScheduleVersion).where(ScheduleVersion.run_id == run.id)).first()
    if version is None:
        raise AppError(
            code="SCHEDULE_RESULT_MISSING",
            message="The schedule run completed without a persisted schedule version.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    return serialize_schedule_version(db, version)


@router.post("/scheduling/jobs/{job_id}/cancel")
def cancel_schedule_generation(
    job_id: int,
    actor: User = Depends(require_permissions("schedules:run")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    run = _get_run_or_404(db, job_id)
    _assert_schedule_scope(db, actor, run.semester_id)
    if run.status == RunStatus.QUEUED.value:
        run.status = RunStatus.CANCELLED.value
        run.current_stage = "CANCELLED"
        run.completed_at = datetime.now(UTC)
    elif run.status == RunStatus.RUNNING.value:
        run.current_stage = "CANCEL_REQUESTED"
    else:
        raise AppError(
            code="SCHEDULE_RUN_NOT_CANCELLABLE",
            message="Only queued or running schedule jobs can be cancelled.",
            status_code=status.HTTP_409_CONFLICT,
        )
    db.commit()
    db.refresh(run)
    return schedule_job_snapshot(run)


def _start_scenario_run(
    *,
    version_id: int,
    payload: ScenarioRunRequest,
    run_mode: str,
    actor: User,
    db: Session,
    settings: Settings,
) -> dict[str, Any]:
    parent = _get_version_or_404(db, version_id)
    _assert_schedule_scope(db, actor, parent.semester_id)
    if parent.status not in {VersionStatus.VALIDATED.value, VersionStatus.PUBLISHED.value}:
        raise AppError(
            code="SCHEDULE_BASELINE_NOT_VALID",
            message="Repair and what-if runs require a validated baseline schedule.",
            status_code=status.HTTP_409_CONFLICT,
        )

    impacted_courses: set[int] = set()
    repair_config: dict[str, Any] = {
        "scenario_type": payload.type,
        "target_id": payload.target_id,
        "target_label": payload.target_label,
        "pinned_course_slots": {},
        "excluded_slot_ids": [],
        "excluded_room_ids": [],
        "excluded_faculty_ids": [],
        "excluded_ta_ids": [],
        "room_capacity_overrides": {},
    }
    if payload.type == "session-unavailable":
        slot = db.get(ExamSlot, payload.target_id)
        day = db.get(ExamDay, slot.exam_day_id) if slot else None
        if slot is None or day is None or day.semester_id != parent.semester_id:
            raise AppError(
                code="EXAM_SLOT_NOT_FOUND",
                message="The scenario exam slot does not exist.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        repair_config["excluded_slot_ids"] = [slot.id]
        impacted_courses.update(
            db.scalars(
                select(ExamAssignment.course_id).where(
                    ExamAssignment.version_id == parent.id,
                    ExamAssignment.exam_slot_id == slot.id,
                )
            ).all()
        )
    elif payload.type in {"room-unavailable", "room-capacity-change"}:
        room = db.get(Room, payload.target_id)
        if room is None:
            raise AppError(
                code="ROOM_NOT_FOUND",
                message="The scenario room does not exist.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        if payload.type == "room-unavailable":
            repair_config["excluded_room_ids"] = [room.id]
        else:
            if (
                payload.new_room_capacity is None
                or payload.new_room_capacity > room.rows * room.cols
            ):
                raise AppError(
                    code="INVALID_ROOM_CAPACITY",
                    message="A capacity change must fit within the room's physical seat grid.",
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                )
            repair_config["room_capacity_overrides"] = {str(room.id): payload.new_room_capacity}
        impacted_courses.update(
            db.scalars(
                select(RoomAssignment.course_id).where(
                    RoomAssignment.version_id == parent.id,
                    RoomAssignment.room_id == room.id,
                    (
                        RoomAssignment.allocated_count > payload.new_room_capacity
                        if payload.type == "room-capacity-change"
                        else True
                    ),
                )
            ).all()
        )
    elif payload.type == "faculty-unavailable":
        if db.get(FacultyProfile, payload.target_id) is None:
            raise AppError(
                code="FACULTY_NOT_FOUND",
                message="The scenario faculty profile does not exist.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        repair_config["excluded_faculty_ids"] = [payload.target_id]
        affected = db.scalars(
            select(FacultyAssignment).where(
                FacultyAssignment.version_id == parent.id,
                FacultyAssignment.faculty_id == payload.target_id,
                FacultyAssignment.room_id.is_not(None),
            )
        ).all()
        for assignment in affected:
            impacted_courses.update(
                db.scalars(
                    select(RoomAssignment.course_id).where(
                        RoomAssignment.version_id == parent.id,
                        RoomAssignment.exam_slot_id == assignment.exam_slot_id,
                        RoomAssignment.room_id == assignment.room_id,
                    )
                ).all()
            )
    else:
        if db.get(TAProfile, payload.target_id) is None:
            raise AppError(
                code="TA_NOT_FOUND",
                message="The scenario teaching assistant profile does not exist.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        repair_config["excluded_ta_ids"] = [payload.target_id]
        affected_tas = db.scalars(
            select(TAAssignment).where(
                TAAssignment.version_id == parent.id,
                TAAssignment.ta_id == payload.target_id,
            )
        ).all()
        for assignment in affected_tas:
            impacted_courses.update(
                db.scalars(
                    select(RoomAssignment.course_id).where(
                        RoomAssignment.version_id == parent.id,
                        RoomAssignment.exam_slot_id == assignment.exam_slot_id,
                        RoomAssignment.room_id == assignment.room_id,
                    )
                ).all()
            )
    if payload.min_prep_gap_slots is not None:
        repair_config["min_prep_gap_slots_override"] = payload.min_prep_gap_slots
    assignments = db.scalars(
        select(ExamAssignment).where(ExamAssignment.version_id == parent.id)
    ).all()
    repair_config["pinned_course_slots"] = {
        str(item.course_id): item.exam_slot_id
        for item in assignments
        if item.course_id not in impacted_courses
        and item.exam_slot_id not in repair_config["excluded_slot_ids"]
    }
    run = create_schedule_run(
        db,
        semester_id=parent.semester_id,
        actor_user_id=actor.id,
        random_seed=payload.random_seed,
        parent_version_id=parent.id,
        run_mode=run_mode,
        repair_config=repair_config,
    )
    snapshot = schedule_job_snapshot(run)
    try:
        dispatch_schedule_run(db, run, test_mode=settings.APP_ENV == "test")
    except ScheduleDispatchError as exc:
        raise AppError(
            code="SCHEDULE_DISPATCH_FAILED",
            message=(
                "The schedule run was saved but could not be queued. "
                "It will be retried automatically."
            ),
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        ) from exc
    return {"jobId": str(run.id), "initialStatus": snapshot}


@router.post("/schedule-versions/{version_id}/repair", status_code=status.HTTP_202_ACCEPTED)
def repair_schedule(
    version_id: int,
    payload: ScenarioRunRequest,
    actor: User = Depends(require_permissions("schedules:run")),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    return _start_scenario_run(
        version_id=version_id,
        payload=payload,
        run_mode="REPAIR",
        actor=actor,
        db=db,
        settings=settings,
    )


@router.post("/schedule-versions/{version_id}/what-if", status_code=status.HTTP_202_ACCEPTED)
def run_what_if_scenario(
    version_id: int,
    payload: ScenarioRunRequest,
    actor: User = Depends(require_permissions("schedules:run")),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    return _start_scenario_run(
        version_id=version_id,
        payload=payload,
        run_mode="WHAT_IF",
        actor=actor,
        db=db,
        settings=settings,
    )


@router.post("/scheduling/jobs/{job_id}/events-ticket")
def issue_schedule_events_ticket(
    job_id: int,
    actor: User = Depends(require_permissions("schedules:read")),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> dict[str, str]:
    run = _get_run_or_404(db, job_id)
    _assert_schedule_scope(db, actor, run.semester_id)
    ticket = create_sse_ticket(
        db,
        run_id=job_id,
        user_id=actor.id,
        expires_at=datetime.now(UTC) + timedelta(seconds=settings.SSE_TICKET_EXPIRE_SECONDS),
    )
    return {"ticket": ticket}


@router.get(
    "/scheduling/jobs/{job_id}/events",
    dependencies=[Depends(public_endpoint)],
)
def stream_schedule_events(
    job_id: int,
    ticket: str = Query(min_length=20, max_length=128),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    ticket_row = consume_sse_ticket(db, ticket)
    if ticket_row is None or ticket_row.run_id != job_id:
        raise AppError(
            code="INVALID_SSE_TICKET",
            message="The schedule event ticket is invalid, expired, or already used.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    bind = db.get_bind()

    def event_stream():
        factory = sessionmaker(bind=bind, autoflush=False, expire_on_commit=False)
        previous: tuple[str, str] | None = None
        while True:
            with factory() as stream_db:
                run = stream_db.get(ScheduleRun, job_id)
                if run is None:
                    break
                current = (run.status, run.current_stage)
                snapshot = schedule_job_snapshot(run)
            if current != previous:
                yield f"data: {json.dumps(snapshot, separators=(',', ':'))}\n\n"
                previous = current
            if snapshot["state"] in {"COMPLETED", "INFEASIBLE", "FAILED", "CANCELLED"}:
                break
            from time import sleep

            sleep(1)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/schedule-versions", response_model=PaginatedResponse[ScheduleVersionResponse])
def list_schedule_versions(
    semester_id: int = Query(ge=1),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    actor: User = Depends(require_permissions("schedules:read")),
    db: Session = Depends(get_db),
) -> PaginatedResponse[ScheduleVersionResponse]:
    _assert_schedule_scope(db, actor, semester_id)
    stmt = select(ScheduleVersion).where(ScheduleVersion.semester_id == semester_id)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    items = db.scalars(
        stmt.order_by(ScheduleVersion.version_number.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return PaginatedResponse(items=items, total=total, page=page, page_size=page_size)


@router.get("/schedule-versions/{version_id}")
def get_schedule_version(
    version_id: int,
    actor: User = Depends(require_permissions("schedules:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    version = _get_version_or_404(db, version_id)
    _assert_schedule_scope(db, actor, version.semester_id)
    return {
        "version": ScheduleVersionResponse.model_validate(version).model_dump(mode="json"),
        "schedule": serialize_schedule_version(db, version),
    }


@router.post("/schedule-versions/{version_id}/validate")
def validate_schedule(
    version_id: int,
    actor: User = Depends(require_permissions("schedules:validate")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    version = _get_version_or_404(db, version_id)
    _assert_schedule_scope(db, actor, version.semester_id)
    if version.status == VersionStatus.PUBLISHED.value:
        raise AppError(
            code="PUBLISHED_SCHEDULE_IMMUTABLE",
            message="Published schedules cannot be revalidated in place.",
            status_code=status.HTTP_409_CONFLICT,
        )
    report = validate_schedule_version(db, version.id)
    record_validation_attempt(
        db,
        version_id=version.id,
        report=report,
        validated_by_user_id=actor.id,
    )
    version.validation_report_json = report.to_dict()
    version.validation_status = (
        ValidationStatus.VALID.value if report.is_valid else ValidationStatus.INVALID.value
    )
    version.status = VersionStatus.VALIDATED.value if report.is_valid else VersionStatus.DRAFT.value
    db.commit()
    return report.to_dict()


@router.get("/schedule-versions/{version_id}/validation")
def get_schedule_validation(
    version_id: int,
    actor: User = Depends(require_permissions("schedules:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    version = _get_version_or_404(db, version_id)
    _assert_schedule_scope(db, actor, version.semester_id)
    latest_attempt = db.scalars(
        select(ScheduleValidationAttempt)
        .where(ScheduleValidationAttempt.schedule_version_id == version.id)
        .order_by(
            ScheduleValidationAttempt.created_at.desc(),
            ScheduleValidationAttempt.id.desc(),
        )
        .limit(1)
    ).first()
    if latest_attempt is not None:
        return latest_attempt.report_json
    return version.validation_report_json


@router.get("/schedule-versions/{version_id}/validations")
def get_schedule_validation_history(
    version_id: int,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=100),
    actor: User = Depends(require_permissions("schedules:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    version = _get_version_or_404(db, version_id)
    _assert_schedule_scope(db, actor, version.semester_id)
    query = select(ScheduleValidationAttempt).where(
        ScheduleValidationAttempt.schedule_version_id == version.id
    )
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    attempts = db.scalars(
        query.order_by(
            ScheduleValidationAttempt.created_at.desc(),
            ScheduleValidationAttempt.id.desc(),
        )
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return {
        "items": [
            {
                "id": attempt.id,
                "schedule_version_id": attempt.schedule_version_id,
                "validated_by_user_id": attempt.validated_by_user_id,
                "status": attempt.status,
                "report": attempt.report_json,
                "created_at": attempt.created_at.isoformat(),
            }
            for attempt in attempts
        ],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.post("/schedule-versions/{version_id}/publish")
def publish_schedule(
    version_id: int,
    actor: User = Depends(require_permissions("schedules:publish")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    version = _get_version_or_404(db, version_id)
    _assert_schedule_scope(db, actor, version.semester_id)
    if version.is_locked:
        raise AppError(
            code="SCHEDULE_VERSION_LOCKED",
            message="A locked schedule version cannot be published.",
            status_code=status.HTTP_409_CONFLICT,
        )
    report = validate_schedule_version(db, version.id)
    attempt = record_validation_attempt(
        db,
        version_id=version.id,
        report=report,
        validated_by_user_id=actor.id,
    )
    db.flush()
    version.validation_report_json = report.to_dict()
    version.validation_status = (
        ValidationStatus.VALID.value if report.is_valid else ValidationStatus.INVALID.value
    )
    if attempt.status != ValidationStatus.VALID.value:
        version.status = VersionStatus.DRAFT.value
        db.commit()
        raise AppError(
            code="SCHEDULE_VALIDATION_FAILED",
            message="The schedule failed independent validation and cannot be published.",
            status_code=status.HTTP_409_CONFLICT,
            details=report.to_dict(),
        )
    published = db.scalars(
        select(ScheduleVersion).where(
            ScheduleVersion.semester_id == version.semester_id,
            ScheduleVersion.status == VersionStatus.PUBLISHED.value,
            ScheduleVersion.id != version.id,
        )
    ).all()
    for previous in published:
        previous.status = VersionStatus.ARCHIVED.value
    version.status = VersionStatus.PUBLISHED.value
    version.is_locked = True
    version.published_at = datetime.now(UTC)
    version.published_by_user_id = actor.id
    db.commit()
    db.refresh(version)
    return ScheduleVersionResponse.model_validate(version).model_dump(mode="json")


@router.patch("/schedule-versions/{version_id}/lock")
def set_schedule_lock(
    version_id: int,
    payload: LockRequest,
    actor: User = Depends(require_permissions("schedules:lock")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    version = _get_version_or_404(db, version_id)
    _assert_schedule_scope(db, actor, version.semester_id)
    if version.status == VersionStatus.PUBLISHED.value and not payload.is_locked:
        raise AppError(
            code="PUBLISHED_SCHEDULE_LOCK_REQUIRED",
            message="Published schedules remain locked.",
            status_code=status.HTTP_409_CONFLICT,
        )
    version.is_locked = payload.is_locked
    db.commit()
    db.refresh(version)
    return {"versionId": version.id, "isLocked": version.is_locked}


@router.get("/schedule-diffs/{diff_id}")
def get_schedule_diff(
    diff_id: int,
    actor: User = Depends(require_permissions("schedules:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    diff = db.get(ScheduleDiff, diff_id)
    if diff is None:
        raise AppError(
            code="SCHEDULE_DIFF_NOT_FOUND",
            message="Schedule diff not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    base = _get_version_or_404(db, diff.base_version_id)
    target = _get_version_or_404(db, diff.target_version_id)
    _assert_schedule_scope(db, actor, base.semester_id)
    _assert_schedule_scope(db, actor, target.semester_id)
    return {
        "id": diff.id,
        "baseVersionId": diff.base_version_id,
        "targetVersionId": diff.target_version_id,
        "diff": diff.diff_json,
    }


@router.get("/schedule-versions/{version_id}/diff")
def get_version_diff(
    version_id: int,
    actor: User = Depends(require_permissions("schedules:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    version = _get_version_or_404(db, version_id)
    _assert_schedule_scope(db, actor, version.semester_id)
    diff = db.scalars(
        select(ScheduleDiff)
        .where(ScheduleDiff.target_version_id == version_id)
        .order_by(ScheduleDiff.id.desc())
    ).first()
    if diff is None:
        raise AppError(
            code="SCHEDULE_DIFF_NOT_FOUND",
            message="No repair or what-if diff exists for this schedule version.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return {
        "id": diff.id,
        "baseVersionId": diff.base_version_id,
        "targetVersionId": diff.target_version_id,
        "diff": diff.diff_json,
    }
