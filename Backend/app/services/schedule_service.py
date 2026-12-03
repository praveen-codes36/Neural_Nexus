import json
import logging
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from typing import Any

from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.orm import Session, sessionmaker

from app.models.academic import Department, Student
from app.models.resource import Room
from app.models.schedule import (
    ExamAssignment,
    FacultyAssignment,
    RoomAssignment,
    RunStatus,
    ScheduleDiff,
    ScheduleRun,
    ScheduleValidationAttempt,
    ScheduleVersion,
    SeatAssignment,
    SSETicket,
    TAAssignment,
    ValidationStatus,
    VersionStatus,
)
from app.solvers.ingest import ingest_semester_dataset
from app.solvers.pipeline import run_solver_pipeline
from app.validators.independent_validator import ValidationReport, validate_schedule_version

logger = logging.getLogger(__name__)


class ScheduleRunCancelled(Exception):
    pass


class ScheduleDispatchError(Exception):
    pass


def create_schedule_run(
    db: Session,
    *,
    semester_id: int,
    actor_user_id: int,
    random_seed: int,
    parent_version_id: int | None = None,
    run_mode: str = "FULL",
    repair_config: dict[str, Any] | None = None,
) -> ScheduleRun:
    run = ScheduleRun(
        semester_id=semester_id,
        initiated_by_user_id=actor_user_id,
        random_seed=random_seed,
        parent_version_id=parent_version_id,
        repair_config_json=repair_config or {},
        run_mode=run_mode,
        status=RunStatus.QUEUED.value,
        current_stage="QUEUED",
    )
    db.add(run)
    db.commit()
    db.refresh(run)
    return run


def record_validation_attempt(
    db: Session,
    *,
    version_id: int,
    report: ValidationReport,
    validated_by_user_id: int | None,
) -> ScheduleValidationAttempt:
    attempt = ScheduleValidationAttempt(
        schedule_version_id=version_id,
        validated_by_user_id=validated_by_user_id,
        status=(
            ValidationStatus.VALID.value if report.is_valid else ValidationStatus.INVALID.value
        ),
        report_json=report.to_dict(),
    )
    db.add(attempt)
    return attempt


def dispatch_schedule_run(db: Session, run: ScheduleRun, *, test_mode: bool = False) -> None:
    if test_mode:
        execute_schedule_run(db.get_bind(), run.id)
        db.refresh(run)
        return

    run.dispatch_requested_at = datetime.now(UTC)
    db.commit()
    try:
        from app.tasks import execute_schedule_run_task

        execute_schedule_run_task.apply_async(args=[run.id], queue="schedule-runs")
    except Exception as exc:
        logger.exception("Failed to enqueue schedule run", extra={"run_id": run.id})
        db.refresh(run)
        if run.status == RunStatus.QUEUED.value:
            run.dispatch_requested_at = None
            db.commit()
        raise ScheduleDispatchError("Schedule run could not be queued.") from exc


def _update_run(db: Session, run_id: int, **changes: Any) -> ScheduleRun | None:
    run = db.get(ScheduleRun, run_id)
    if run is None:
        return None
    for key, value in changes.items():
        setattr(run, key, value)
    if changes.get("status") in {
        RunStatus.SUCCEEDED.value,
        RunStatus.INFEASIBLE.value,
        RunStatus.FAILED.value,
        RunStatus.CANCELLED.value,
    }:
        run.worker_lease_expires_at = None
        run.dispatch_requested_at = None
    db.commit()
    db.refresh(run)
    return run


def _persist_pipeline_result(
    db: Session,
    *,
    run: ScheduleRun,
    dataset: Any,
    pipeline_result: Any,
) -> ScheduleVersion:
    if pipeline_result.status != "SUCCEEDED":
        raise ValueError("Only successful solver results can be persisted as a schedule version.")

    next_version = (
        db.scalar(
            select(func.max(ScheduleVersion.version_number)).where(
                ScheduleVersion.semester_id == run.semester_id
            )
        )
        or 0
    ) + 1
    room_layout_snapshot: dict[str, dict[str, Any]] = {}
    for room_id in {item.room_id for item in pipeline_result.room_assignments}:
        room = dataset.rooms[room_id]
        room_layout_snapshot[str(room_id)] = {
            "configured": room.usable_seat_coordinates is not None,
            "usable_seats": [list(coordinate) for coordinate in room.usable_seat_coordinates or ()],
            "accessible_seats": [
                list(coordinate) for coordinate in room.accessible_seat_coordinates or ()
            ],
        }
    version = ScheduleVersion(
        semester_id=run.semester_id,
        run_id=run.id,
        parent_version_id=run.parent_version_id,
        version_number=next_version,
        run_mode=run.run_mode,
        status=VersionStatus.DRAFT.value,
        validation_status=ValidationStatus.PENDING.value,
        policy_snapshot_json={
            **run.policy_snapshot_json,
            "scenario_constraints": run.repair_config_json or {},
        },
        room_layout_snapshot_json=room_layout_snapshot,
        dataset_checksum=dataset.dataset_checksum,
    )
    db.add(version)
    db.flush()

    db.add_all(
        ExamAssignment(version_id=version.id, course_id=course_id, exam_slot_id=slot_id)
        for course_id, slot_id in pipeline_result.exam_assignments.items()
    )
    db.add_all(
        RoomAssignment(
            version_id=version.id,
            course_id=item.course_id,
            exam_slot_id=item.exam_slot_id,
            room_id=item.room_id,
            allocated_count=item.allocated_count,
        )
        for item in pipeline_result.room_assignments
    )
    db.add_all(
        SeatAssignment(
            version_id=version.id,
            student_id=item.student_id,
            course_id=item.course_id,
            department_id=item.department_id,
            exam_slot_id=item.exam_slot_id,
            room_id=item.room_id,
            seat_row=item.seat_row,
            seat_col=item.seat_col,
            is_sick_room_seat=item.is_sick_room_seat,
        )
        for item in pipeline_result.seat_assignments
    )
    db.add_all(
        FacultyAssignment(
            version_id=version.id,
            faculty_id=item.faculty_id,
            exam_slot_id=item.exam_slot_id,
            room_id=item.room_id,
            is_reserve=item.is_reserve,
        )
        for item in pipeline_result.faculty_assignments
    )
    db.add_all(
        TAAssignment(
            version_id=version.id,
            ta_id=item.ta_id,
            exam_slot_id=item.exam_slot_id,
            room_id=item.room_id,
        )
        for item in pipeline_result.ta_assignments
    )
    db.flush()

    report = validate_schedule_version(db, version.id)
    record_validation_attempt(
        db,
        version_id=version.id,
        report=report,
        validated_by_user_id=run.initiated_by_user_id,
    )
    version.validation_report_json = report.to_dict()
    version.validation_status = (
        ValidationStatus.VALID.value if report.is_valid else ValidationStatus.INVALID.value
    )
    version.status = VersionStatus.VALIDATED.value if report.is_valid else VersionStatus.DRAFT.value
    db.flush()
    run.status = RunStatus.SUCCEEDED.value
    run.current_stage = "COMPLETED"
    run.completed_at = datetime.now(UTC)
    run.worker_lease_expires_at = None
    run.dispatch_requested_at = None
    run.stage_timings_json = pipeline_result.stage_timings
    run.dataset_checksum = dataset.dataset_checksum
    if version.parent_version_id is not None:
        parent = db.get(ScheduleVersion, version.parent_version_id)
        if parent is None or parent.semester_id != version.semester_id:
            raise ValueError("Repair parent version is missing or belongs to another semester.")

        def assignments(
            model: Any, version_id: int, fields: tuple[str, ...]
        ) -> set[tuple[Any, ...]]:
            rows = db.scalars(select(model).where(model.version_id == version_id)).all()
            return {tuple(getattr(row, field) for field in fields) for row in rows}

        def render_rows(
            rows: set[tuple[Any, ...]], fields: tuple[str, ...]
        ) -> list[dict[str, Any]]:
            return [dict(zip(fields, row, strict=True)) for row in sorted(rows, key=repr)]

        def assignment_diff(
            model: Any,
            fields: tuple[str, ...],
        ) -> dict[str, list[dict[str, Any]]]:
            before = assignments(model, parent.id, fields)
            after = assignments(model, version.id, fields)
            return {
                "added": render_rows(after - before, fields),
                "removed": render_rows(before - after, fields),
            }

        previous_assignments = {
            item.course_id: item.exam_slot_id
            for item in db.scalars(
                select(ExamAssignment).where(ExamAssignment.version_id == parent.id)
            ).all()
        }
        current_assignments = {
            item.course_id: item.exam_slot_id
            for item in db.scalars(
                select(ExamAssignment).where(ExamAssignment.version_id == version.id)
            ).all()
        }
        diff = {
            "course_assignments": {
                "added": render_rows(
                    {
                        (course_id, current_assignments[course_id])
                        for course_id in current_assignments.keys() - previous_assignments.keys()
                    },
                    ("course_id", "slot_id"),
                ),
                "removed": render_rows(
                    {
                        (course_id, previous_assignments[course_id])
                        for course_id in previous_assignments.keys() - current_assignments.keys()
                    },
                    ("course_id", "slot_id"),
                ),
                "reassigned": [
                    {
                        "course_id": course_id,
                        "before_slot_id": previous_assignments[course_id],
                        "after_slot_id": current_assignments[course_id],
                    }
                    for course_id in sorted(
                        previous_assignments.keys() & current_assignments.keys()
                    )
                    if previous_assignments[course_id] != current_assignments[course_id]
                ],
            },
            "room_assignments": assignment_diff(
                RoomAssignment,
                ("course_id", "exam_slot_id", "room_id", "allocated_count"),
            ),
            "seat_assignments": assignment_diff(
                SeatAssignment,
                ("student_id", "course_id", "exam_slot_id", "room_id", "seat_row", "seat_col"),
            ),
            "faculty_assignments": assignment_diff(
                FacultyAssignment,
                ("faculty_id", "exam_slot_id", "room_id", "is_reserve"),
            ),
            "ta_assignments": assignment_diff(
                TAAssignment,
                ("ta_id", "exam_slot_id", "room_id"),
            ),
        }
        db.add(
            ScheduleDiff(
                base_version_id=parent.id,
                target_version_id=version.id,
                diff_json=diff,
            )
        )
    db.commit()
    db.refresh(version)
    return version


def _apply_repair_configuration(dataset: Any, config: dict[str, Any]) -> Any:
    excluded_slots = {int(value) for value in config.get("excluded_slot_ids", [])}
    excluded_rooms = {int(value) for value in config.get("excluded_room_ids", [])}
    excluded_faculty = {int(value) for value in config.get("excluded_faculty_ids", [])}
    excluded_tas = {int(value) for value in config.get("excluded_ta_ids", [])}
    capacity_overrides = {
        int(room_id): int(capacity)
        for room_id, capacity in config.get("room_capacity_overrides", {}).items()
    }
    rooms = {
        room_id: replace(
            room,
            regular_capacity=capacity_overrides.get(room_id, room.regular_capacity),
        )
        for room_id, room in dataset.rooms.items()
        if room_id not in excluded_rooms
    }
    slots = {
        slot_id: slot for slot_id, slot in dataset.slots.items() if slot_id not in excluded_slots
    }
    faculty = {
        faculty_id: profile
        for faculty_id, profile in dataset.faculty.items()
        if faculty_id not in excluded_faculty
    }
    tas = {ta_id: profile for ta_id, profile in dataset.tas.items() if ta_id not in excluded_tas}
    pinned_slots = {
        int(course_id): int(slot_id)
        for course_id, slot_id in config.get("pinned_course_slots", {}).items()
    }
    min_prep_gap_slots = config.get("min_prep_gap_slots_override")
    policy = (
        replace(dataset.policy, min_prep_gap_slots=int(min_prep_gap_slots))
        if min_prep_gap_slots is not None
        else dataset.policy
    )
    checksum_data = {
        "base": dataset.dataset_checksum,
        "excluded_slots": sorted(excluded_slots),
        "excluded_rooms": sorted(excluded_rooms),
        "excluded_faculty": sorted(excluded_faculty),
        "excluded_tas": sorted(excluded_tas),
        "capacity_overrides": capacity_overrides,
        "pinned_course_slots": pinned_slots,
    }
    return replace(
        dataset,
        dataset_checksum=sha256(json.dumps(checksum_data, sort_keys=True).encode()).hexdigest(),
        rooms=rooms,
        slots=slots,
        faculty=faculty,
        tas=tas,
        policy=policy,
        pinned_course_slots=pinned_slots,
    )


def execute_schedule_run(bind: Any, run_id: int) -> None:
    session_factory: sessionmaker[Session] = sessionmaker(
        bind=bind, autoflush=False, autocommit=False, expire_on_commit=False
    )
    try:
        with session_factory() as db:
            now = datetime.now(UTC)
            claim = db.execute(
                update(ScheduleRun)
                .where(
                    ScheduleRun.id == run_id,
                    or_(
                        ScheduleRun.status == RunStatus.QUEUED.value,
                        and_(
                            ScheduleRun.status == RunStatus.RUNNING.value,
                            ScheduleRun.current_stage != "CANCEL_REQUESTED",
                            or_(
                                ScheduleRun.worker_lease_expires_at.is_(None),
                                ScheduleRun.worker_lease_expires_at <= now,
                            ),
                        ),
                    ),
                )
                .values(
                    status=RunStatus.RUNNING.value,
                    current_stage="INGEST",
                    started_at=func.coalesce(ScheduleRun.started_at, now),
                    worker_lease_expires_at=now + timedelta(minutes=15),
                    worker_attempts=ScheduleRun.worker_attempts + 1,
                    dispatch_requested_at=None,
                )
            )
            db.commit()
            if claim.rowcount != 1:
                return
            run = db.get(ScheduleRun, run_id)
            if run is None:
                raise RuntimeError(f"Schedule run {run_id} disappeared after claim.")

            repair_config = run.repair_config_json or {}
            dataset, ingest_findings = ingest_semester_dataset(
                db,
                semester_id=run.semester_id,
                pinned_course_slots={
                    int(course_id): int(slot_id)
                    for course_id, slot_id in repair_config.get("pinned_course_slots", {}).items()
                },
            )
            if dataset is None:
                run.status = RunStatus.INFEASIBLE.value
                run.current_stage = "INGEST"
                run.infeasibility_findings_json = [
                    {
                        "stage": finding.stage,
                        "code": finding.code,
                        "message": finding.message,
                        "details": finding.details,
                    }
                    for finding in ingest_findings
                ]
                run.completed_at = datetime.now(UTC)
                run.worker_lease_expires_at = None
                run.dispatch_requested_at = None
                db.commit()
                return
            dataset = _apply_repair_configuration(dataset, repair_config)
            if not dataset.slots:
                run.status = RunStatus.INFEASIBLE.value
                run.current_stage = "INGEST"
                run.infeasibility_findings_json = [
                    {
                        "stage": "INGEST",
                        "code": "NO_SLOTS_AFTER_DISRUPTION",
                        "message": (
                            "No active exam slots remain after applying the requested scenario."
                        ),
                        "details": {},
                    }
                ]
                run.completed_at = datetime.now(UTC)
                run.worker_lease_expires_at = None
                run.dispatch_requested_at = None
                db.commit()
                return

            from dataclasses import asdict

            run.dataset_checksum = dataset.dataset_checksum
            run.policy_snapshot_json = asdict(dataset.policy)
            db.commit()

            def on_stage(stage: str, _message: str) -> None:
                with session_factory() as stage_db:
                    current = stage_db.get(ScheduleRun, run_id)
                    if current is None or current.current_stage == "CANCEL_REQUESTED":
                        raise ScheduleRunCancelled
                    current.current_stage = stage
                    current.worker_lease_expires_at = datetime.now(UTC) + timedelta(minutes=15)
                    stage_db.commit()

            try:
                result = run_solver_pipeline(dataset, seed=run.random_seed, on_stage=on_stage)
            except ScheduleRunCancelled:
                _update_run(
                    db,
                    run_id,
                    status="CANCELLED",
                    current_stage="CANCELLED",
                    completed_at=datetime.now(UTC),
                )
                return

            run = db.get(ScheduleRun, run_id)
            if run is None:
                raise RuntimeError(f"Schedule run {run_id} disappeared during execution.")
            if run.current_stage == "CANCEL_REQUESTED":
                run.status = "CANCELLED"
                run.current_stage = "CANCELLED"
                run.completed_at = datetime.now(UTC)
                run.worker_lease_expires_at = None
                run.dispatch_requested_at = None
                db.commit()
                return
            run.stage_timings_json = result.stage_timings
            run.infeasibility_findings_json = [
                {
                    "stage": finding.stage,
                    "code": finding.code,
                    "message": finding.message,
                    "details": finding.details,
                }
                for finding in result.findings
            ]
            if result.status != "SUCCEEDED":
                run.status = RunStatus.INFEASIBLE.value
                run.current_stage = result.findings[-1].stage if result.findings else "SOLVER"
                run.completed_at = datetime.now(UTC)
                run.worker_lease_expires_at = None
                run.dispatch_requested_at = None
                db.commit()
                return
            run.current_stage = "VALIDATING_RESULT"
            db.commit()
            _persist_pipeline_result(db, run=run, dataset=dataset, pipeline_result=result)
    except Exception:
        logger.exception("Schedule run execution failed", extra={"run_id": run_id})
        with session_factory() as db:
            run = db.get(ScheduleRun, run_id)
            if run is not None and run.status in {
                RunStatus.QUEUED.value,
                RunStatus.RUNNING.value,
            }:
                run.status = RunStatus.FAILED.value
                run.current_stage = "FAILED"
                run.completed_at = datetime.now(UTC)
                run.worker_lease_expires_at = None
                run.dispatch_requested_at = None
                db.commit()


def create_sse_ticket(db: Session, *, run_id: int, user_id: int, expires_at: datetime) -> str:
    import secrets

    raw_ticket = secrets.token_urlsafe(32)
    db.add(
        SSETicket(
            run_id=run_id,
            user_id=user_id,
            ticket_hash=sha256(raw_ticket.encode()).hexdigest(),
            expires_at=expires_at,
        )
    )
    db.commit()
    return raw_ticket


def consume_sse_ticket(
    db: Session, raw_ticket: str, *, now: datetime | None = None
) -> SSETicket | None:
    ticket_hash = sha256(raw_ticket.encode()).hexdigest()
    ticket = db.scalars(select(SSETicket).where(SSETicket.ticket_hash == ticket_hash)).first()
    current_time = now or datetime.now(UTC)
    if ticket is None or ticket.consumed_at is not None:
        return None
    expiry = ticket.expires_at
    if expiry.tzinfo is None:
        expiry = expiry.replace(tzinfo=UTC)
    if expiry <= current_time:
        return None
    ticket.consumed_at = current_time
    db.commit()
    return ticket


def schedule_job_snapshot(run: ScheduleRun) -> dict[str, Any]:
    states = {
        RunStatus.QUEUED.value: "QUEUED",
        RunStatus.RUNNING.value: "RUNNING",
        RunStatus.SUCCEEDED.value: "COMPLETED",
        RunStatus.INFEASIBLE.value: "INFEASIBLE",
        RunStatus.FAILED.value: "FAILED",
        "CANCELLED": "CANCELLED",
    }
    state = states.get(run.status, "FAILED")
    stage_labels = {
        "QUEUED": "Queued for schedule generation",
        "INGEST": "Validating semester data and loading solver inputs",
        "PRECHECK": "Checking schedule feasibility",
        "TIMETABLE": "Generating exam timetable",
        "ROOM_ALLOCATION": "Allocating examination rooms",
        "SEATING": "Allocating student seats",
        "FACULTY_ALLOCATION": "Assigning faculty duties",
        "TA_ALLOCATION": "Assigning teaching assistant duties",
        "VALIDATING_RESULT": "Independently validating generated schedule",
        "COMPLETED": "Schedule generation completed",
        "INFEASIBLE": "Schedule constraints are infeasible",
        "CANCEL_REQUESTED": "Schedule cancellation requested",
        "CANCELLED": "Schedule generation cancelled",
        "FAILED": "Schedule generation failed",
    }
    finding = (run.infeasibility_findings_json or [{}])[0]
    domain_stages = {
        "timetable": ("INGEST", "PRECHECK", "TIMETABLE"),
        "classrooms": ("ROOM_ALLOCATION", "SEATING"),
        "faculty": ("FACULTY_ALLOCATION",),
        "teachingAssistants": ("TA_ALLOCATION",),
    }
    stage_index = {
        stage: index for index, stages in enumerate(domain_stages.values()) for stage in stages
    }
    current_index = stage_index.get(run.current_stage, len(domain_stages))
    domains: dict[str, dict[str, str]] = {}
    for index, (domain, stages) in enumerate(domain_stages.items()):
        if state == "COMPLETED" or (
            state == "RUNNING" and run.current_stage == "VALIDATING_RESULT"
        ):
            domain_status = "passed"
        elif state in {"FAILED", "INFEASIBLE"}:
            domain_status = (
                "blocked"
                if run.current_stage in stages
                else "passed"
                if index < current_index
                else "idle"
            )
        elif state == "RUNNING":
            domain_status = (
                "active"
                if run.current_stage in stages
                else "passed"
                if index < current_index
                else "idle"
            )
        else:
            domain_status = "idle"
        domains[domain] = {
            "status": domain_status,
            "detail": finding.get("message", "") if domain_status == "blocked" else "",
        }
    return {
        "jobId": str(run.id),
        "state": state,
        "stageLabel": stage_labels.get(run.current_stage, run.current_stage),
        "progressPercent": None,
        "supportsProgressPercent": False,
        "supportsCancellation": state in {"QUEUED", "RUNNING"},
        "startedAt": (run.started_at or run.created_at).isoformat(),
        "updatedAt": (run.completed_at or run.updated_at).isoformat(),
        "domains": domains,
        "infeasibility": (
            {
                "affectedConstraint": finding.get("code", "Schedule feasibility"),
                "relevantResources": [],
                "availableCapacity": "See run findings",
                "requiredCapacity": "",
                "explanation": finding.get("message", "The schedule is infeasible."),
                "suggestedActions": [],
            }
            if state == "INFEASIBLE"
            else None
        ),
        "errorMessage": "Schedule generation failed." if state == "FAILED" else None,
    }


def serialize_schedule_version(db: Session, version: ScheduleVersion) -> dict[str, Any]:
    departments = {item.id: item.code for item in db.scalars(select(Department)).all()}
    students = {
        student.id: student
        for student in db.scalars(
            select(Student).where(Student.semester_id == version.semester_id)
        ).all()
    }
    rooms = {
        room.id: room for room in db.scalars(select(Room).where(Room.is_active.is_(True))).all()
    }
    exam_assignments = list(
        db.scalars(select(ExamAssignment).where(ExamAssignment.version_id == version.id)).all()
    )
    room_assignments = list(
        db.scalars(select(RoomAssignment).where(RoomAssignment.version_id == version.id)).all()
    )
    seat_assignments = list(
        db.scalars(select(SeatAssignment).where(SeatAssignment.version_id == version.id)).all()
    )
    faculty_assignments = list(
        db.scalars(
            select(FacultyAssignment).where(FacultyAssignment.version_id == version.id)
        ).all()
    )
    ta_assignments = list(
        db.scalars(select(TAAssignment).where(TAAssignment.version_id == version.id)).all()
    )
    room_allocations = [
        {
            "id": str(item.id),
            "slotId": str(item.exam_slot_id),
            "roomId": str(item.room_id),
            "courseIds": [str(item.course_id)],
            "assignedStudentCount": item.allocated_count,
            "roomCapacity": rooms[item.room_id].regular_capacity if item.room_id in rooms else 0,
            "utilizationPercent": round(
                100 * item.allocated_count / rooms[item.room_id].regular_capacity
            )
            if item.room_id in rooms and rooms[item.room_id].regular_capacity
            else 0,
        }
        for item in room_assignments
    ]
    rooms_by_course: dict[int, list[dict[str, Any]]] = {}
    for allocation in room_allocations:
        course_id = int(allocation["courseIds"][0])
        rooms_by_course.setdefault(course_id, []).append(allocation)
    violation_records = version.validation_report_json.get("violations", [])
    issue_categories = {
        "STUDENT": "student-clash",
        "GAP": "preparation-gap",
        "CAPACITY": "room-capacity",
        "SEAT": "seating-adjacency",
        "ACCESS": "accessibility",
        "FACULTY": "invigilation",
        "TA": "invigilation",
        "COURSE": "unscheduled-course",
    }
    issues = [
        {
            "id": f"validation-{index}",
            "severity": "error",
            "category": next(
                (
                    category
                    for prefix, category in issue_categories.items()
                    if record["rule"].startswith(prefix)
                ),
                "room-capacity",
            ),
            "title": record["rule"],
            "description": record["message"],
            "affectedEntityIds": [
                str(value)
                for value in record.get("details", {}).values()
                if isinstance(value, int | str)
            ],
        }
        for index, record in enumerate(violation_records)
    ]
    report = version.validation_report_json
    generated_at = (version.updated_at or version.created_at).isoformat()
    output = {
        "scheduleVersionId": version.id,
        "scheduleVersionStatus": version.status,
        "timetable": {
            "id": f"tt-{version.id}",
            "examinationId": str(version.semester_id),
            "generatedAt": generated_at,
            "mode": "live-api",
            "policyVersion": str(version.version_number),
            "entries": [
                {
                    "id": f"entry-{assignment.id}",
                    "courseId": str(assignment.course_id),
                    "slotId": str(assignment.exam_slot_id),
                    "roomAllocations": rooms_by_course.get(assignment.course_id, []),
                    "enrolledCount": sum(
                        1 for seat in seat_assignments if seat.course_id == assignment.course_id
                    ),
                }
                for assignment in exam_assignments
            ],
            "unscheduledCourseIds": [],
        },
        "roomAllocations": room_allocations,
        "seatAllocations": [
            {
                "id": str(item.id),
                "slotId": str(item.exam_slot_id),
                "roomId": str(item.room_id),
                "seatId": f"{item.room_id}-{item.seat_row}-{item.seat_col}",
                "seatLabel": f"{item.seat_row + 1}-{item.seat_col + 1}",
                "row": item.seat_row,
                "column": item.seat_col,
                "studentId": str(item.student_id),
                "courseId": str(item.course_id),
                "departmentId": departments.get(item.department_id, str(item.department_id)),
                "isAccessibleSeat": item.is_sick_room_seat
                or bool(
                    students.get(item.student_id)
                    and students[item.student_id].requires_ground_floor
                ),
            }
            for item in seat_assignments
        ],
        "facultyAssignments": [
            {
                "id": str(item.id),
                "slotId": str(item.exam_slot_id),
                "roomId": str(item.room_id or ""),
                "facultyId": str(item.faculty_id),
                "role": "Relief Squad" if item.is_reserve else "Invigilator",
            }
            for item in faculty_assignments
        ],
        "taAssignments": [
            {
                "id": str(item.id),
                "slotId": str(item.exam_slot_id),
                "roomId": str(item.room_id),
                "taId": str(item.ta_id),
                "role": "Hall Assistant",
            }
            for item in ta_assignments
        ],
        "validationReport": {
            "id": f"validation-{version.id}",
            "generatedAt": generated_at,
            "status": "passed" if report.get("is_valid") else "failed",
            "totalChecksRun": len(report.get("checks_run", [])),
            "hardViolationsCount": len(violation_records),
            "softWarningsCount": 0,
            "studentClashesCount": sum(issue["category"] == "student-clash" for issue in issues),
            "gapViolationsCount": sum(issue["category"] == "preparation-gap" for issue in issues),
            "capacityOverflowCount": sum(issue["category"] == "room-capacity" for issue in issues),
            "adjacencyConflictsCount": sum(
                issue["category"] == "seating-adjacency" for issue in issues
            ),
            "accessibilityUnmetCount": sum(
                issue["category"] == "accessibility" for issue in issues
            ),
            "averageRoomUtilization": round(
                sum(item["utilizationPercent"] for item in room_allocations) / len(room_allocations)
            )
            if room_allocations
            else 0,
            "issues": issues,
        },
    }
    return output
