import hmac
import re
from datetime import UTC, date, datetime
from typing import Any

from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.dependencies.auth import public_endpoint
from app.audit.logger import record_audit_event
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.exceptions import AppError
from app.core.rate_limit import limiter
from app.core.security import hash_token
from app.models.academic import Course, Department, Semester, Student
from app.models.policy import PolicyConfig
from app.models.resource import ExamDay, ExamSlot, Room
from app.models.schedule import ScheduleVersion, SeatAssignment, VersionStatus

router = APIRouter(prefix="/public", tags=["Student Portal"])
_ROLL_NUMBER_PATTERN = re.compile(r"^[A-Z0-9-]{4,20}$")


class PublicSeatLookupRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    roll_number: str = Field(alias="rollNumber", min_length=4, max_length=20)
    institution_code: str | None = Field(default=None, alias="institutionCode", max_length=40)
    date_of_birth: date | None = Field(default=None, alias="dateOfBirth")
    verification_code: str | None = Field(
        default=None, alias="verificationCode", min_length=4, max_length=64
    )


def _not_found() -> AppError:
    return AppError(
        code="STUDENT_LOOKUP_NOT_FOUND",
        message="The candidate details could not be verified.",
        status_code=status.HTTP_404_NOT_FOUND,
    )


@router.post(
    "/seat-lookup",
    dependencies=[Depends(public_endpoint)],
)
@limiter.limit(lambda: get_settings().RATE_LIMIT_PUBLIC_LOOKUP)
def lookup_published_seat(
    request: Request,
    payload: PublicSeatLookupRequest,
    db: Session = Depends(get_db),
    _settings: Settings = Depends(get_settings),
) -> dict[str, Any]:
    normalized_roll = payload.roll_number.strip().upper()
    if not _ROLL_NUMBER_PATTERN.fullmatch(normalized_roll):
        raise AppError(
            code="INVALID_ROLL_NUMBER",
            message="Roll number format is invalid.",
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        )

    student = db.scalars(
        select(Student).where(Student.roll_number == normalized_roll, Student.is_active.is_(True))
    ).first()
    if student is None:
        raise _not_found()

    semester = db.get(Semester, student.semester_id)
    if semester is None:
        raise _not_found()
    policy = db.scalars(select(PolicyConfig).where(PolicyConfig.semester_id == semester.id)).first()
    if policy is None or not policy.public_lookup_enabled:
        raise _not_found()

    configured_institution_code = str(policy.extra_policies.get("institution_code", "")).upper()
    if (
        payload.institution_code
        and configured_institution_code
        and (payload.institution_code.strip().upper() != configured_institution_code)
    ):
        raise _not_found()

    if policy.student_verification_mode == "ROLL_AND_DOB":
        verified = (
            payload.date_of_birth is not None
            and student.date_of_birth is not None
            and hmac.compare_digest(
                payload.date_of_birth.isoformat(), student.date_of_birth.isoformat()
            )
        )
    elif policy.student_verification_mode == "ROLL_AND_CODE":
        verified = (
            payload.verification_code is not None
            and student.verification_code_hash is not None
            and hmac.compare_digest(
                hash_token(payload.verification_code.strip()), student.verification_code_hash
            )
        )
    else:
        raise AppError(
            code="INVALID_STUDENT_VERIFICATION_POLICY",
            message="The configured student verification mode is unsupported.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    if not verified:
        raise _not_found()

    version = db.scalars(
        select(ScheduleVersion)
        .where(
            ScheduleVersion.semester_id == semester.id,
            ScheduleVersion.status == VersionStatus.PUBLISHED.value,
        )
        .order_by(ScheduleVersion.published_at.desc(), ScheduleVersion.id.desc())
    ).first()
    if version is None:
        raise AppError(
            code="SCHEDULE_NOT_PUBLISHED",
            message="Examination seating allocations have not been published.",
            status_code=status.HTTP_409_CONFLICT,
        )

    allocations = db.scalars(
        select(SeatAssignment).where(
            SeatAssignment.version_id == version.id,
            SeatAssignment.student_id == student.id,
        )
    ).all()
    department = db.get(Department, student.department_id)
    institution_name = str(policy.extra_policies.get("institution_name", "ExamSync Institution"))
    effective_institution_code = (
        configured_institution_code or payload.institution_code or "EXAMSYNC"
    )
    accommodation = (
        "Accessibility accommodation"
        if student.is_pwd or student.requires_ground_floor or student.requires_sick_room
        else "Standard Hall Seating"
    )
    exams: list[dict[str, Any]] = []
    matched_rooms: dict[int, dict[str, Any]] = {}
    for allocation in allocations:
        course = db.get(Course, allocation.course_id)
        slot = db.get(ExamSlot, allocation.exam_slot_id)
        room = db.get(Room, allocation.room_id)
        if course is None or slot is None or room is None:
            continue
        day = db.get(ExamDay, slot.exam_day_id)
        if day is None:
            continue
        room_payload = {
            "id": str(room.id),
            "code": room.code,
            "name": room.code,
            "building": room.building,
            "floor": room.floor,
            "wing": "Center",
            "rows": room.rows,
            "columns": room.cols,
            "capacity": room.regular_capacity,
            "accessible": room.is_accessible,
            "isSickRoom": room.is_sick_room,
            "available": room.is_active,
            "hasPowerBackup": False,
            "hasCctv": False,
        }
        matched_rooms[room.id] = room_payload
        exams.append(
            {
                "allocationId": str(allocation.id),
                "courseCode": course.code,
                "courseTitle": course.title,
                "durationMinutes": course.exam_duration_minutes,
                "date": day.exam_date.isoformat(),
                "session": "FN" if slot.slot_order == 0 else "AN",
                "startTime": slot.start_time.isoformat(timespec="minutes"),
                "endTime": slot.end_time.isoformat(timespec="minutes"),
                "slotLabel": slot.slot_code,
                "roomId": str(room.id),
                "roomCode": room.code,
                "roomName": room.code,
                "building": room.building,
                "floor": room.floor,
                "wing": "Center",
                "accessibleRoom": room.is_accessible,
                "isSickRoom": room.is_sick_room,
                "seatLabel": f"{allocation.seat_row + 1}-{allocation.seat_col + 1}",
                "row": allocation.seat_row,
                "column": allocation.seat_col,
            }
        )
    exams.sort(key=lambda exam: (exam["date"], exam["startTime"]))
    if not exams:
        raise AppError(
            code="NO_EXAM_SEAT_ASSIGNED",
            message="No published examination seat assignment was found for this candidate.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    record_audit_event(
        db,
        actor_user_id=None,
        actor_role="PUBLIC",
        action="PUBLIC_SEAT_LOOKUP",
        resource_type="student_seat",
        resource_id=hash_token(normalized_roll)[:16],
        details={"schedule_version_id": version.id, "exam_count": len(exams)},
        commit=True,
    )

    return {
        "status": "FOUND",
        "message": f"{len(exams)} published examination seat assignment(s) found.",
        "institutionName": institution_name,
        "institutionCode": effective_institution_code,
        "academicSession": str(policy.extra_policies.get("academic_session", semester.name)),
        "examinationName": semester.name,
        "publicationStatus": "published",
        "cardTitle": "Provisional Examination Seating Reference",
        "isOfficialAdmitCard": False,
        "verificationReference": f"REF-{effective_institution_code}-{student.id}-{version.id}",
        "lookedUpAt": datetime.now(UTC).isoformat(),
        "student": {
            "rollNumber": student.roll_number,
            "fullName": student.full_name,
            "departmentName": department.name if department else "",
            "departmentCode": department.code if department else "",
            "semesterName": semester.name,
            "accommodationSummary": accommodation,
        },
        "exams": exams,
        "matchedRooms": list(matched_rooms.values()),
    }
