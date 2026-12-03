import hmac
import re
from datetime import UTC, date, datetime
from typing import Any

from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.dependencies.auth import public_endpoint
from app.api.dependencies.authz import assert_within_time_window, require_permissions
from app.audit.logger import record_audit_event
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.exceptions import AppError
from app.core.rate_limit import limiter
from app.core.security import hash_token
from app.models.academic import Course, Department, Semester, Student
from app.models.auth import User
from app.models.policy import PolicyConfig
from app.models.resource import (
    ExamDay,
    ExamSlot,
    FacultyProfile,
    Room,
    TAProfile,
)
from app.models.schedule import (
    FacultyAssignment,
    ScheduleVersion,
    SeatAssignment,
    TAAssignment,
    VersionStatus,
)
from app.schemas.portal import (
    PortalDutyEntry,
    PortalDutyRoster,
    PortalExamEntry,
    PortalOccupiedSeat,
    PortalResourceProfile,
    PortalRoomSeating,
    PortalStudentProfile,
    PortalStudentTimetable,
)

router = APIRouter(prefix="/public", tags=["Student Portal"])
authenticated_router = APIRouter(prefix="/portal", tags=["Authenticated Portals"])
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


def _student_for_user(db: Session, user_id: int) -> Student:
    student = db.scalars(
        select(Student).where(Student.user_id == user_id, Student.is_active.is_(True))
    ).first()
    if student is None:
        raise AppError(
            code="STUDENT_PROFILE_NOT_FOUND",
            message="No active student profile is linked to this account.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return student


def _faculty_for_user(db: Session, user_id: int) -> FacultyProfile:
    profile = db.scalars(
        select(FacultyProfile).where(
            FacultyProfile.user_id == user_id,
            FacultyProfile.is_active.is_(True),
        )
    ).first()
    if profile is None:
        raise AppError(
            code="FACULTY_PROFILE_NOT_FOUND",
            message="No active faculty profile is linked to this account.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return profile


def _ta_for_user(db: Session, user_id: int) -> TAProfile:
    profile = db.scalars(
        select(TAProfile).where(TAProfile.user_id == user_id, TAProfile.is_active.is_(True))
    ).first()
    if profile is None:
        raise AppError(
            code="TA_PROFILE_NOT_FOUND",
            message="No active teaching assistant profile is linked to this account.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return profile


@authenticated_router.get("/student/profile", response_model=PortalStudentProfile)
def get_student_profile(
    actor: User = Depends(require_permissions("portal:student")),
    db: Session = Depends(get_db),
) -> PortalStudentProfile:
    student = _student_for_user(db, actor.id)
    return PortalStudentProfile(
        id=student.id,
        roll_number=student.roll_number,
        full_name=student.full_name,
        email=actor.email,
        department_id=student.department_id,
        semester_id=student.semester_id,
        is_pwd=student.is_pwd,
        requires_ground_floor=student.requires_ground_floor,
        requires_sick_room=student.requires_sick_room,
    )


@authenticated_router.get("/student/timetable", response_model=PortalStudentTimetable)
def get_student_timetable(
    actor: User = Depends(require_permissions("portal:student")),
    db: Session = Depends(get_db),
) -> PortalStudentTimetable:
    student = _student_for_user(db, actor.id)
    version = db.scalars(
        select(ScheduleVersion)
        .where(
            ScheduleVersion.semester_id == student.semester_id,
            ScheduleVersion.status == VersionStatus.PUBLISHED.value,
        )
        .order_by(ScheduleVersion.published_at.desc(), ScheduleVersion.id.desc())
    ).first()
    profile = PortalStudentProfile(
        id=student.id,
        roll_number=student.roll_number,
        full_name=student.full_name,
        email=actor.email,
        department_id=student.department_id,
        semester_id=student.semester_id,
        is_pwd=student.is_pwd,
        requires_ground_floor=student.requires_ground_floor,
        requires_sick_room=student.requires_sick_room,
    )
    if version is None:
        return PortalStudentTimetable(student=profile, schedule_version_id=None, exams=[])

    rows = db.execute(
        select(SeatAssignment, Course, ExamDay, ExamSlot, Room)
        .join(Course, Course.id == SeatAssignment.course_id)
        .join(ExamSlot, ExamSlot.id == SeatAssignment.exam_slot_id)
        .join(ExamDay, ExamDay.id == ExamSlot.exam_day_id)
        .join(Room, Room.id == SeatAssignment.room_id)
        .where(
            SeatAssignment.version_id == version.id,
            SeatAssignment.student_id == student.id,
        )
        .order_by(ExamDay.exam_date, ExamSlot.start_time, Course.code)
    ).all()
    exams = [
        PortalExamEntry(
            course_code=course.code,
            course_title=course.title,
            exam_date=day.exam_date,
            slot_code=slot.slot_code,
            start_time=slot.start_time,
            end_time=slot.end_time,
            room_code=room.code,
            building=room.building,
            floor=room.floor,
            seat_row=seat.seat_row,
            seat_col=seat.seat_col,
        )
        for seat, course, day, slot, room in rows
    ]
    return PortalStudentTimetable(
        student=profile,
        schedule_version_id=version.id,
        exams=exams,
    )


def _faculty_duty_roster(
    db: Session,
    actor: User,
    profile: FacultyProfile,
) -> PortalDutyRoster:
    rows = db.execute(
        select(FacultyAssignment, ExamDay, ExamSlot, Room)
        .join(ScheduleVersion, ScheduleVersion.id == FacultyAssignment.version_id)
        .join(ExamSlot, ExamSlot.id == FacultyAssignment.exam_slot_id)
        .join(ExamDay, ExamDay.id == ExamSlot.exam_day_id)
        .outerjoin(Room, Room.id == FacultyAssignment.room_id)
        .where(
            FacultyAssignment.faculty_id == profile.id,
            ScheduleVersion.status == VersionStatus.PUBLISHED.value,
        )
        .order_by(ExamDay.exam_date, ExamSlot.start_time)
    ).all()
    duties = [
        PortalDutyEntry(
            assignment_id=assignment.id,
            exam_date=day.exam_date,
            slot_code=slot.slot_code,
            start_time=slot.start_time,
            end_time=slot.end_time,
            room_id=room.id if room else None,
            room_code=room.code if room else None,
            building=room.building if room else None,
            floor=room.floor if room else None,
            is_reserve=assignment.is_reserve,
        )
        for assignment, day, slot, room in rows
    ]
    return PortalDutyRoster(
        profile=PortalResourceProfile(
            id=profile.id,
            code=profile.employee_code,
            full_name=actor.full_name,
            email=actor.email,
            department_id=profile.department_id,
            designation=profile.designation,
        ),
        duties=duties,
    )


def _ta_duty_roster(db: Session, actor: User, profile: TAProfile) -> PortalDutyRoster:
    rows = db.execute(
        select(TAAssignment, ExamDay, ExamSlot, Room)
        .join(ScheduleVersion, ScheduleVersion.id == TAAssignment.version_id)
        .join(ExamSlot, ExamSlot.id == TAAssignment.exam_slot_id)
        .join(ExamDay, ExamDay.id == ExamSlot.exam_day_id)
        .join(Room, Room.id == TAAssignment.room_id)
        .where(
            TAAssignment.ta_id == profile.id,
            ScheduleVersion.status == VersionStatus.PUBLISHED.value,
        )
        .order_by(ExamDay.exam_date, ExamSlot.start_time)
    ).all()
    duties = [
        PortalDutyEntry(
            assignment_id=assignment.id,
            exam_date=day.exam_date,
            slot_code=slot.slot_code,
            start_time=slot.start_time,
            end_time=slot.end_time,
            room_id=room.id,
            room_code=room.code,
            building=room.building,
            floor=room.floor,
        )
        for assignment, day, slot, room in rows
    ]
    return PortalDutyRoster(
        profile=PortalResourceProfile(
            id=profile.id,
            code=profile.ta_code,
            full_name=actor.full_name,
            email=actor.email,
            department_id=profile.department_id,
        ),
        duties=duties,
    )


@authenticated_router.get("/faculty/profile", response_model=PortalResourceProfile)
def get_faculty_profile(
    actor: User = Depends(require_permissions("portal:faculty")),
    db: Session = Depends(get_db),
) -> PortalResourceProfile:
    profile = _faculty_for_user(db, actor.id)
    return PortalResourceProfile(
        id=profile.id,
        code=profile.employee_code,
        full_name=actor.full_name,
        email=actor.email,
        department_id=profile.department_id,
        designation=profile.designation,
    )


@authenticated_router.get("/faculty/duties", response_model=PortalDutyRoster)
def get_faculty_duties(
    actor: User = Depends(require_permissions("portal:faculty")),
    db: Session = Depends(get_db),
) -> PortalDutyRoster:
    return _faculty_duty_roster(db, actor, _faculty_for_user(db, actor.id))


@authenticated_router.get(
    "/faculty/duties/{assignment_id}/seating",
    response_model=PortalRoomSeating,
)
def get_faculty_room_seating(
    assignment_id: int,
    actor: User = Depends(require_permissions("portal:faculty")),
    db: Session = Depends(get_db),
) -> PortalRoomSeating:
    profile = _faculty_for_user(db, actor.id)
    assignment = db.scalars(
        select(FacultyAssignment)
        .join(ScheduleVersion, ScheduleVersion.id == FacultyAssignment.version_id)
        .where(
            FacultyAssignment.id == assignment_id,
            FacultyAssignment.faculty_id == profile.id,
            FacultyAssignment.is_reserve.is_(False),
            ScheduleVersion.status == VersionStatus.PUBLISHED.value,
        )
    ).first()
    if assignment is None or assignment.room_id is None:
        raise AppError(
            code="FACULTY_DUTY_NOT_FOUND",
            message="Published room duty not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return _room_seating_for_duty(
        db,
        assignment_id=assignment.id,
        version_id=assignment.version_id,
        exam_slot_id=assignment.exam_slot_id,
        room_id=assignment.room_id,
    )


@authenticated_router.get("/ta/profile", response_model=PortalResourceProfile)
def get_ta_profile(
    actor: User = Depends(require_permissions("portal:ta")),
    db: Session = Depends(get_db),
) -> PortalResourceProfile:
    profile = _ta_for_user(db, actor.id)
    return PortalResourceProfile(
        id=profile.id,
        code=profile.ta_code,
        full_name=actor.full_name,
        email=actor.email,
        department_id=profile.department_id,
    )


@authenticated_router.get("/ta/duties", response_model=PortalDutyRoster)
def get_ta_duties(
    actor: User = Depends(require_permissions("portal:ta")),
    db: Session = Depends(get_db),
) -> PortalDutyRoster:
    return _ta_duty_roster(db, actor, _ta_for_user(db, actor.id))


@authenticated_router.get("/ta/duties/{assignment_id}/seating", response_model=PortalRoomSeating)
def get_ta_room_seating(
    assignment_id: int,
    actor: User = Depends(require_permissions("portal:ta")),
    db: Session = Depends(get_db),
) -> PortalRoomSeating:
    profile = _ta_for_user(db, actor.id)
    assignment = db.scalars(
        select(TAAssignment)
        .join(ScheduleVersion, ScheduleVersion.id == TAAssignment.version_id)
        .where(
            TAAssignment.id == assignment_id,
            TAAssignment.ta_id == profile.id,
            ScheduleVersion.status == VersionStatus.PUBLISHED.value,
        )
    ).first()
    if assignment is None:
        raise AppError(
            code="TA_DUTY_NOT_FOUND",
            message="Published room duty not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return _room_seating_for_duty(
        db,
        assignment_id=assignment.id,
        version_id=assignment.version_id,
        exam_slot_id=assignment.exam_slot_id,
        room_id=assignment.room_id,
    )


def _room_seating_for_duty(
    db: Session,
    *,
    assignment_id: int,
    version_id: int,
    exam_slot_id: int,
    room_id: int,
) -> PortalRoomSeating:
    version = db.get(ScheduleVersion, version_id)
    slot = db.get(ExamSlot, exam_slot_id)
    room = db.get(Room, room_id)
    if version is None or slot is None or room is None:
        raise AppError(
            code="DUTY_ASSIGNMENT_INVALID",
            message="The published duty references missing schedule resources.",
            status_code=status.HTTP_409_CONFLICT,
        )
    policy = db.scalars(
        select(PolicyConfig).where(PolicyConfig.semester_id == version.semester_id)
    ).first()
    if (
        policy is None
        or policy.seating_window_start is None
        or policy.seating_window_end is None
        or policy.seating_window_end <= policy.seating_window_start
    ):
        raise AppError(
            code="SEATING_ACCESS_WINDOW_NOT_CONFIGURED",
            message="Room seating access is disabled until a valid policy window is configured.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    assert_within_time_window(policy.seating_window_start, policy.seating_window_end)
    day = db.get(ExamDay, slot.exam_day_id)
    if day is None:
        raise AppError(
            code="DUTY_ASSIGNMENT_INVALID",
            message="The published duty references a missing exam day.",
            status_code=status.HTTP_409_CONFLICT,
        )
    occupied = db.execute(
        select(SeatAssignment.seat_row, SeatAssignment.seat_col).where(
            SeatAssignment.version_id == version_id,
            SeatAssignment.exam_slot_id == exam_slot_id,
            SeatAssignment.room_id == room_id,
        )
    ).all()
    return PortalRoomSeating(
        assignment_id=assignment_id,
        room_id=room.id,
        room_code=room.code,
        exam_date=day.exam_date,
        slot_code=slot.slot_code,
        occupied_seats=[PortalOccupiedSeat(seat_row=row, seat_col=col) for row, col in occupied],
    )
