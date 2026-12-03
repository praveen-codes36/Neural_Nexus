from typing import Any

from fastapi import status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.dependencies.authz import (
    GLOBAL_SCOPE_ROLES,
    assert_department_scope,
    assert_not_in_lock_window,
    get_user_department_ids,
    get_user_permission_codes,
)
from app.audit.logger import record_audit_event
from app.core.exceptions import AppError
from app.core.security import hash_token
from app.models.academic import Course, Department, Registration, Semester, Student
from app.models.auth import RoleName, User
from app.models.policy import PolicyConfig
from app.models.resource import (
    AvailabilityRequest,
    AvailabilityStatus,
    ExamDay,
    ExamSlot,
    FacultyProfile,
    Room,
    TAProfile,
)
from app.repositories.domain_repo import DomainRepository
from app.schemas.domain import (
    AvailabilityCreate,
    AvailabilityResponse,
    AvailabilityReviewRequest,
    CourseCreate,
    CourseResponse,
    CourseUpdate,
    DepartmentCreate,
    DepartmentResponse,
    DepartmentUpdate,
    ExamDayCreate,
    ExamDayResponse,
    ExamDayUpdate,
    ExamSlotCreate,
    ExamSlotResponse,
    ExamSlotUpdate,
    FacultyCreate,
    FacultyResponse,
    FacultyUpdate,
    RegistrationCreate,
    RegistrationResponse,
    RoomCreate,
    RoomLayoutUpdate,
    RoomResponse,
    RoomUpdate,
    SemesterCreate,
    SemesterResponse,
    SemesterUpdate,
    StudentCreate,
    StudentResponse,
    StudentUpdate,
    TACreate,
    TAResponse,
    TAUpdate,
)


def _allowed_depts_for_actor(actor: User) -> set[int] | None:
    if actor.role.name in GLOBAL_SCOPE_ROLES:
        return None
    if actor.role.name == RoleName.DEPT_COORDINATOR.value:
        return get_user_department_ids(actor)
    return set()


def _assert_version(current_version: int, expected_version: int) -> None:
    if current_version != expected_version:
        raise AppError(
            code="OPTIMISTIC_LOCK_CONFLICT",
            message=(
                f"Version conflict: expected {expected_version}, "
                f"but current version is {current_version}."
            ),
            status_code=status.HTTP_409_CONFLICT,
        )


def _get_or_404(db: Session, model, entity_id: int, label: str):
    obj = db.get(model, entity_id)
    if obj is None:
        raise AppError(
            code=f"{label.upper()}_NOT_FOUND",
            message=f"{label} not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return obj


def _student_to_response(student: Student, *, include_accessibility: bool) -> StudentResponse:
    return StudentResponse(
        id=student.id,
        roll_number=student.roll_number,
        full_name=student.full_name,
        department_id=student.department_id,
        semester_id=student.semester_id,
        user_id=student.user_id,
        is_active=student.is_active,
        version=student.version,
        is_pwd=student.is_pwd if include_accessibility else None,
        requires_ground_floor=student.requires_ground_floor if include_accessibility else None,
        requires_sick_room=student.requires_sick_room if include_accessibility else None,
        accessibility_notes=student.accessibility_notes if include_accessibility else None,
    )


class DomainService:
    """Business logic for institutional entities, optimistic locking, and scope enforcement."""

    # --- Departments ---
    @staticmethod
    def list_departments(
        db: Session,
        *,
        actor: User,
        search: str | None,
        is_active: bool | None,
        page: int,
        page_size: int,
    ) -> tuple[list[DepartmentResponse], int]:
        items, total = DomainRepository.list_departments(
            db,
            search=search,
            is_active=is_active,
            allowed_dept_ids=_allowed_depts_for_actor(actor),
            page=page,
            page_size=page_size,
        )
        return [DepartmentResponse.model_validate(d, from_attributes=True) for d in items], total

    @staticmethod
    def create_department(
        db: Session, *, actor: User, payload: DepartmentCreate
    ) -> DepartmentResponse:
        dept = Department(code=payload.code.strip().upper(), name=payload.name.strip())
        db.add(dept)
        try:
            db.flush()
        except IntegrityError as exc:
            db.rollback()
            raise AppError(
                code="DEPARTMENT_EXISTS",
                message="Department code already exists.",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc
        record_audit_event(
            db,
            actor_user_id=actor.id,
            actor_role=actor.role.name,
            action="DEPARTMENT_CREATED",
            resource_type="department",
            resource_id=dept.id,
            department_id=dept.id,
        )
        db.commit()
        db.refresh(dept)
        return DepartmentResponse.model_validate(dept, from_attributes=True)

    @staticmethod
    def update_department(
        db: Session, *, actor: User, department_id: int, payload: DepartmentUpdate
    ) -> DepartmentResponse:
        dept = _get_or_404(db, Department, department_id, "Department")
        _assert_version(dept.version, payload.version)
        if payload.name is not None:
            dept.name = payload.name.strip()
        if payload.is_active is not None:
            dept.is_active = payload.is_active
        dept.version += 1
        record_audit_event(
            db,
            actor_user_id=actor.id,
            actor_role=actor.role.name,
            action="DEPARTMENT_UPDATED",
            resource_type="department",
            resource_id=dept.id,
            department_id=dept.id,
        )
        db.commit()
        db.refresh(dept)
        return DepartmentResponse.model_validate(dept, from_attributes=True)

    # --- Semesters ---
    @staticmethod
    def list_semesters(
        db: Session, *, search: str | None, is_active: bool | None, page: int, page_size: int
    ) -> tuple[list[SemesterResponse], int]:
        items, total = DomainRepository.list_semesters(
            db, search=search, is_active=is_active, page=page, page_size=page_size
        )
        return [SemesterResponse.model_validate(s, from_attributes=True) for s in items], total

    @staticmethod
    def create_semester(db: Session, *, actor: User, payload: SemesterCreate) -> SemesterResponse:
        sem = Semester(
            code=payload.code.strip().upper(),
            name=payload.name.strip(),
            start_date=payload.start_date,
            end_date=payload.end_date,
        )
        db.add(sem)
        try:
            db.flush()
        except IntegrityError as exc:
            db.rollback()
            raise AppError(
                code="SEMESTER_EXISTS",
                message="Semester code already exists.",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc
        record_audit_event(
            db,
            actor_user_id=actor.id,
            actor_role=actor.role.name,
            action="SEMESTER_CREATED",
            resource_type="semester",
            resource_id=sem.id,
        )
        db.commit()
        db.refresh(sem)
        return SemesterResponse.model_validate(sem, from_attributes=True)

    @staticmethod
    def update_semester(
        db: Session, *, actor: User, semester_id: int, payload: SemesterUpdate
    ) -> SemesterResponse:
        sem = _get_or_404(db, Semester, semester_id, "Semester")
        _assert_version(sem.version, payload.version)
        new_start = payload.start_date or sem.start_date
        new_end = payload.end_date or sem.end_date
        if new_end < new_start:
            raise AppError(
                code="INVALID_DATE_RANGE",
                message="end_date must be on or after start_date.",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        if payload.name is not None:
            sem.name = payload.name.strip()
        sem.start_date = new_start
        sem.end_date = new_end
        if payload.is_active is not None:
            sem.is_active = payload.is_active
        sem.version += 1
        db.commit()
        db.refresh(sem)
        return SemesterResponse.model_validate(sem, from_attributes=True)

    # --- Courses ---
    @staticmethod
    def list_courses(
        db: Session,
        *,
        actor: User,
        semester_id: int | None,
        department_id: int | None,
        search: str | None,
        is_active: bool | None,
        page: int,
        page_size: int,
    ) -> tuple[list[CourseResponse], int]:
        if department_id is not None:
            assert_department_scope(actor, department_id)
        items, total = DomainRepository.list_courses(
            db,
            semester_id=semester_id,
            department_id=department_id,
            search=search,
            is_active=is_active,
            allowed_dept_ids=_allowed_depts_for_actor(actor),
            page=page,
            page_size=page_size,
        )
        return [CourseResponse.model_validate(c, from_attributes=True) for c in items], total

    @staticmethod
    def create_course(db: Session, *, actor: User, payload: CourseCreate) -> CourseResponse:
        assert_department_scope(actor, payload.department_id)
        _get_or_404(db, Department, payload.department_id, "Department")
        _get_or_404(db, Semester, payload.semester_id, "Semester")
        course = Course(
            code=payload.code.strip().upper(),
            title=payload.title.strip(),
            department_id=payload.department_id,
            semester_id=payload.semester_id,
            exam_duration_minutes=payload.exam_duration_minutes,
            is_exam_required=payload.is_exam_required,
        )
        db.add(course)
        try:
            db.flush()
        except IntegrityError as exc:
            db.rollback()
            raise AppError(
                code="COURSE_EXISTS",
                message="Course code already exists in this semester.",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc
        db.commit()
        db.refresh(course)
        return CourseResponse.model_validate(course, from_attributes=True)

    @staticmethod
    def update_course(
        db: Session, *, actor: User, course_id: int, payload: CourseUpdate
    ) -> CourseResponse:
        course = _get_or_404(db, Course, course_id, "Course")
        assert_department_scope(actor, course.department_id)
        _assert_version(course.version, payload.version)
        if payload.title is not None:
            course.title = payload.title.strip()
        if payload.exam_duration_minutes is not None:
            course.exam_duration_minutes = payload.exam_duration_minutes
        if payload.is_exam_required is not None:
            course.is_exam_required = payload.is_exam_required
        if payload.is_active is not None:
            course.is_active = payload.is_active
        course.version += 1
        db.commit()
        db.refresh(course)
        return CourseResponse.model_validate(course, from_attributes=True)

    @staticmethod
    def delete_course(db: Session, *, actor: User, course_id: int) -> None:
        course = _get_or_404(db, Course, course_id, "Course")
        assert_department_scope(actor, course.department_id)
        if DomainRepository.is_referenced_in_schedules(db, "course", course_id):
            course.is_active = False
            course.version += 1
        else:
            db.delete(course)
        db.commit()

    # --- Students ---
    @staticmethod
    def list_students(
        db: Session,
        *,
        actor: User,
        semester_id: int | None,
        department_id: int | None,
        search: str | None,
        is_active: bool | None,
        page: int,
        page_size: int,
    ) -> tuple[list[StudentResponse], int]:
        if department_id is not None:
            assert_department_scope(actor, department_id)
        include_acc = "accessibility:read" in get_user_permission_codes(actor)
        items, total = DomainRepository.list_students(
            db,
            semester_id=semester_id,
            department_id=department_id,
            search=search,
            is_active=is_active,
            allowed_dept_ids=_allowed_depts_for_actor(actor),
            page=page,
            page_size=page_size,
        )
        return [_student_to_response(s, include_accessibility=include_acc) for s in items], total

    @staticmethod
    def create_student(db: Session, *, actor: User, payload: StudentCreate) -> StudentResponse:
        assert_department_scope(actor, payload.department_id)
        _get_or_404(db, Department, payload.department_id, "Department")
        _get_or_404(db, Semester, payload.semester_id, "Semester")
        student = Student(
            roll_number=payload.roll_number.strip().upper(),
            full_name=payload.full_name.strip(),
            department_id=payload.department_id,
            semester_id=payload.semester_id,
            user_id=payload.user_id,
            date_of_birth=payload.date_of_birth,
            verification_code_hash=(
                hash_token(payload.verification_code.strip()) if payload.verification_code else None
            ),
            is_pwd=payload.is_pwd,
            requires_ground_floor=payload.requires_ground_floor,
            requires_sick_room=payload.requires_sick_room,
            accessibility_notes=payload.accessibility_notes,
        )
        db.add(student)
        try:
            db.flush()
        except IntegrityError as exc:
            db.rollback()
            raise AppError(
                code="STUDENT_EXISTS",
                message="Student roll number or linked user already exists.",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc
        db.commit()
        db.refresh(student)
        include_acc = "accessibility:read" in get_user_permission_codes(actor)
        return _student_to_response(student, include_accessibility=include_acc)

    @staticmethod
    def update_student(
        db: Session, *, actor: User, student_id: int, payload: StudentUpdate
    ) -> StudentResponse:
        student = _get_or_404(db, Student, student_id, "Student")
        assert_department_scope(actor, student.department_id)
        _assert_version(student.version, payload.version)
        if payload.full_name is not None:
            student.full_name = payload.full_name.strip()
        if payload.date_of_birth is not None:
            student.date_of_birth = payload.date_of_birth
        if payload.is_pwd is not None:
            student.is_pwd = payload.is_pwd
        if payload.requires_ground_floor is not None:
            student.requires_ground_floor = payload.requires_ground_floor
        if payload.requires_sick_room is not None:
            student.requires_sick_room = payload.requires_sick_room
        if payload.accessibility_notes is not None:
            student.accessibility_notes = payload.accessibility_notes
        if payload.is_active is not None:
            student.is_active = payload.is_active
        student.version += 1
        db.commit()
        db.refresh(student)
        include_acc = "accessibility:read" in get_user_permission_codes(actor)
        return _student_to_response(student, include_accessibility=include_acc)

    @staticmethod
    def delete_student(db: Session, *, actor: User, student_id: int) -> None:
        student = _get_or_404(db, Student, student_id, "Student")
        assert_department_scope(actor, student.department_id)
        if DomainRepository.is_referenced_in_schedules(db, "student", student_id):
            student.is_active = False
            student.version += 1
        else:
            db.delete(student)
        db.commit()

    # --- Registrations ---
    @staticmethod
    def list_registrations(
        db: Session,
        *,
        actor: User,
        semester_id: int | None,
        course_id: int | None,
        student_id: int | None,
        page: int,
        page_size: int,
    ) -> tuple[list[RegistrationResponse], int]:
        items, total = DomainRepository.list_registrations(
            db,
            semester_id=semester_id,
            course_id=course_id,
            student_id=student_id,
            allowed_dept_ids=_allowed_depts_for_actor(actor),
            page=page,
            page_size=page_size,
        )
        return [RegistrationResponse.model_validate(r, from_attributes=True) for r in items], total

    @staticmethod
    def create_registration(
        db: Session, *, actor: User, payload: RegistrationCreate
    ) -> RegistrationResponse:
        student = _get_or_404(db, Student, payload.student_id, "Student")
        course = _get_or_404(db, Course, payload.course_id, "Course")
        assert_department_scope(actor, student.department_id)
        if student.semester_id != payload.semester_id or course.semester_id != payload.semester_id:
            raise AppError(
                code="SEMESTER_MISMATCH",
                message="Student and course must belong to the target semester.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        reg = Registration(
            student_id=payload.student_id,
            course_id=payload.course_id,
            semester_id=payload.semester_id,
            is_eligible=payload.is_eligible,
        )
        db.add(reg)
        try:
            db.flush()
        except IntegrityError as exc:
            db.rollback()
            raise AppError(
                code="REGISTRATION_EXISTS",
                message="Student is already registered for this course.",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc
        db.commit()
        db.refresh(reg)
        return RegistrationResponse.model_validate(reg, from_attributes=True)

    # --- Rooms ---
    @staticmethod
    def list_rooms(
        db: Session,
        *,
        search: str | None,
        is_sick_room: bool | None,
        is_accessible: bool | None,
        is_active: bool | None,
        page: int,
        page_size: int,
    ) -> tuple[list[RoomResponse], int]:
        items, total = DomainRepository.list_rooms(
            db,
            search=search,
            is_sick_room=is_sick_room,
            is_accessible=is_accessible,
            is_active=is_active,
            page=page,
            page_size=page_size,
        )
        return [RoomResponse.model_validate(r, from_attributes=True) for r in items], total

    @staticmethod
    def create_room(db: Session, *, actor: User, payload: RoomCreate) -> RoomResponse:
        room = Room(
            code=payload.code.strip().upper(),
            building=payload.building.strip(),
            floor=payload.floor,
            rows=payload.rows,
            cols=payload.cols,
            regular_capacity=payload.regular_capacity,
            is_ground_floor=payload.is_ground_floor,
            is_accessible=payload.is_accessible,
            is_sick_room=payload.is_sick_room,
        )
        db.add(room)
        try:
            db.flush()
        except IntegrityError as exc:
            db.rollback()
            raise AppError(
                code="ROOM_EXISTS",
                message="Room code already exists.",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc
        record_audit_event(
            db,
            actor_user_id=actor.id,
            actor_role=actor.role.name,
            action="ROOM_CREATED",
            resource_type="room",
            resource_id=room.id,
        )
        db.commit()
        db.refresh(room)
        return RoomResponse.model_validate(room, from_attributes=True)

    @staticmethod
    def update_room(db: Session, *, actor: User, room_id: int, payload: RoomUpdate) -> RoomResponse:
        room = _get_or_404(db, Room, room_id, "Room")
        _assert_version(room.version, payload.version)
        rows = payload.rows if payload.rows is not None else room.rows
        cols = payload.cols if payload.cols is not None else room.cols
        cap = (
            payload.regular_capacity
            if payload.regular_capacity is not None
            else room.regular_capacity
        )
        if room.seat_layout_json is not None and (
            rows != room.rows or cols != room.cols or cap != room.regular_capacity
        ):
            raise AppError(
                code="ROOM_LAYOUT_MUST_USE_LAYOUT_ENDPOINT",
                message="Update room dimensions or capacity through the seat-layout endpoint.",
                status_code=status.HTTP_409_CONFLICT,
            )
        if (
            payload.is_accessible is False
            and room.seat_layout_json is not None
            and any(
                seat.get("usable") is True and seat.get("accessible") is True
                for seat in room.seat_layout_json
            )
        ):
            raise AppError(
                code="ROOM_ACCESSIBILITY_LAYOUT_CONFLICT",
                message=(
                    "Remove accessible seats from the layout before disabling room accessibility."
                ),
                status_code=status.HTTP_409_CONFLICT,
            )
        if rows * cols < cap:
            raise AppError(
                code="INVALID_ROOM_CAPACITY",
                message="rows * cols must be >= regular_capacity.",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        if payload.building is not None:
            room.building = payload.building.strip()
        if payload.floor is not None:
            room.floor = payload.floor
        room.rows = rows
        room.cols = cols
        room.regular_capacity = cap
        if payload.is_ground_floor is not None:
            room.is_ground_floor = payload.is_ground_floor
        if payload.is_accessible is not None:
            room.is_accessible = payload.is_accessible
        if payload.is_sick_room is not None:
            room.is_sick_room = payload.is_sick_room
        if payload.is_active is not None:
            room.is_active = payload.is_active
        room.version += 1
        db.commit()
        db.refresh(room)
        return RoomResponse.model_validate(room, from_attributes=True)

    @staticmethod
    def get_room_layout(db: Session, *, room_id: int) -> dict[str, Any]:
        room = _get_or_404(db, Room, room_id, "Room")
        return {
            "roomId": str(room.id),
            "rows": room.rows,
            "columns": room.cols,
            "capacity": room.regular_capacity,
            "configured": room.seat_layout_json is not None,
            "seats": [
                {
                    "id": seat["id"],
                    "roomId": str(room.id),
                    "row": seat["row"],
                    "column": seat["column"],
                    "label": seat["label"],
                    "accessible": seat["accessible"],
                    "usable": seat["usable"],
                }
                for seat in room.seat_layout_json or []
            ],
        }

    @staticmethod
    def save_room_layout(
        db: Session,
        *,
        actor: User,
        room_id: int,
        payload: RoomLayoutUpdate,
    ) -> dict[str, Any]:
        room = _get_or_404(db, Room, room_id, "Room")
        if any(seat.room_id != str(room.id) for seat in payload.seats):
            raise AppError(
                code="ROOM_LAYOUT_ID_MISMATCH",
                message="Every seat in the layout must belong to the requested room.",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        if not room.is_accessible and any(seat.accessible for seat in payload.seats):
            raise AppError(
                code="ROOM_NOT_ACCESSIBLE",
                message="Accessible seats require the room to be marked accessible.",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        capacity = sum(seat.usable for seat in payload.seats)
        if capacity > 5000:
            raise AppError(
                code="ROOM_CAPACITY_TOO_LARGE",
                message="Room capacity cannot exceed 5000 usable seats.",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        room.rows = payload.rows
        room.cols = payload.columns
        room.regular_capacity = capacity
        room.seat_layout_json = [seat.model_dump(exclude={"room_id"}) for seat in payload.seats]
        room.version += 1
        record_audit_event(
            db,
            actor_user_id=actor.id,
            actor_role=actor.role.name,
            action="ROOM_LAYOUT_UPDATED",
            resource_type="room",
            resource_id=room.id,
        )
        db.commit()
        db.refresh(room)
        return DomainService.get_room_layout(db, room_id=room.id)

    @staticmethod
    def delete_room(db: Session, *, room_id: int) -> None:
        room = _get_or_404(db, Room, room_id, "Room")
        if DomainRepository.is_referenced_in_schedules(db, "room", room_id):
            room.is_active = False
            room.version += 1
        else:
            db.delete(room)
        db.commit()

    # --- Faculty & TAs ---
    @staticmethod
    def list_faculty(
        db: Session,
        *,
        actor: User,
        department_id: int | None,
        search: str | None,
        is_active: bool | None,
        page: int,
        page_size: int,
    ) -> tuple[list[FacultyResponse], int]:
        if department_id is not None:
            assert_department_scope(actor, department_id)
        items, total = DomainRepository.list_faculty(
            db,
            department_id=department_id,
            search=search,
            is_active=is_active,
            allowed_dept_ids=_allowed_depts_for_actor(actor),
            page=page,
            page_size=page_size,
        )
        return [FacultyResponse.model_validate(f, from_attributes=True) for f in items], total

    @staticmethod
    def create_faculty(db: Session, *, actor: User, payload: FacultyCreate) -> FacultyResponse:
        assert_department_scope(actor, payload.department_id)
        _get_or_404(db, User, payload.user_id, "User")
        _get_or_404(db, Department, payload.department_id, "Department")
        faculty = FacultyProfile(
            user_id=payload.user_id,
            employee_code=payload.employee_code.strip().upper(),
            department_id=payload.department_id,
            designation=payload.designation.strip(),
            max_duties_override=payload.max_duties_override,
        )
        db.add(faculty)
        try:
            db.flush()
        except IntegrityError as exc:
            db.rollback()
            raise AppError(
                code="FACULTY_EXISTS",
                message="Faculty profile for this user or employee_code already exists.",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc
        db.commit()
        db.refresh(faculty)
        return FacultyResponse.model_validate(faculty, from_attributes=True)

    @staticmethod
    def update_faculty(
        db: Session, *, actor: User, faculty_id: int, payload: FacultyUpdate
    ) -> FacultyResponse:
        faculty = _get_or_404(db, FacultyProfile, faculty_id, "Faculty")
        assert_department_scope(actor, faculty.department_id)
        _assert_version(faculty.version, payload.version)
        if payload.designation is not None:
            faculty.designation = payload.designation.strip()
        if payload.max_duties_override is not None:
            faculty.max_duties_override = payload.max_duties_override
        if payload.is_active is not None:
            faculty.is_active = payload.is_active
        faculty.version += 1
        db.commit()
        db.refresh(faculty)
        return FacultyResponse.model_validate(faculty, from_attributes=True)

    @staticmethod
    def list_tas(
        db: Session,
        *,
        actor: User,
        department_id: int | None,
        search: str | None,
        is_active: bool | None,
        page: int,
        page_size: int,
    ) -> tuple[list[TAResponse], int]:
        if department_id is not None:
            assert_department_scope(actor, department_id)
        items, total = DomainRepository.list_tas(
            db,
            department_id=department_id,
            search=search,
            is_active=is_active,
            allowed_dept_ids=_allowed_depts_for_actor(actor),
            page=page,
            page_size=page_size,
        )
        return [TAResponse.model_validate(t, from_attributes=True) for t in items], total

    @staticmethod
    def create_ta(db: Session, *, actor: User, payload: TACreate) -> TAResponse:
        assert_department_scope(actor, payload.department_id)
        _get_or_404(db, User, payload.user_id, "User")
        _get_or_404(db, Department, payload.department_id, "Department")
        ta = TAProfile(
            user_id=payload.user_id,
            ta_code=payload.ta_code.strip().upper(),
            department_id=payload.department_id,
            student_id=payload.student_id,
            max_duties_override=payload.max_duties_override,
        )
        db.add(ta)
        try:
            db.flush()
        except IntegrityError as exc:
            db.rollback()
            raise AppError(
                code="TA_EXISTS",
                message="TA profile for this user or ta_code already exists.",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc
        db.commit()
        db.refresh(ta)
        return TAResponse.model_validate(ta, from_attributes=True)

    @staticmethod
    def update_ta(db: Session, *, actor: User, ta_id: int, payload: TAUpdate) -> TAResponse:
        ta = _get_or_404(db, TAProfile, ta_id, "TA")
        assert_department_scope(actor, ta.department_id)
        _assert_version(ta.version, payload.version)
        if payload.student_id is not None:
            ta.student_id = payload.student_id
        if payload.max_duties_override is not None:
            ta.max_duties_override = payload.max_duties_override
        if payload.is_active is not None:
            ta.is_active = payload.is_active
        ta.version += 1
        db.commit()
        db.refresh(ta)
        return TAResponse.model_validate(ta, from_attributes=True)

    # --- Exam Days & Slots ---
    @staticmethod
    def list_exam_days(
        db: Session, *, semester_id: int | None, page: int, page_size: int
    ) -> tuple[list[ExamDayResponse], int]:
        items, total = DomainRepository.list_exam_days(
            db, semester_id=semester_id, page=page, page_size=page_size
        )
        return [ExamDayResponse.model_validate(d, from_attributes=True) for d in items], total

    @staticmethod
    def create_exam_day(db: Session, *, payload: ExamDayCreate) -> ExamDayResponse:
        _get_or_404(db, Semester, payload.semester_id, "Semester")
        day = ExamDay(
            semester_id=payload.semester_id,
            exam_date=payload.exam_date,
            day_index=payload.day_index,
        )
        db.add(day)
        try:
            db.flush()
        except IntegrityError as exc:
            db.rollback()
            raise AppError(
                code="EXAM_DAY_EXISTS",
                message="Exam day already exists for this semester and date.",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc
        db.commit()
        db.refresh(day)
        return ExamDayResponse.model_validate(day, from_attributes=True)

    @staticmethod
    def update_exam_day(
        db: Session, *, exam_day_id: int, payload: ExamDayUpdate
    ) -> ExamDayResponse:
        day = _get_or_404(db, ExamDay, exam_day_id, "ExamDay")
        _assert_version(day.version, payload.version)
        if payload.exam_date is not None:
            day.exam_date = payload.exam_date
        if payload.day_index is not None:
            day.day_index = payload.day_index
        if payload.is_active is not None:
            day.is_active = payload.is_active
        day.version += 1
        db.commit()
        db.refresh(day)
        return ExamDayResponse.model_validate(day, from_attributes=True)

    @staticmethod
    def list_exam_slots(
        db: Session,
        *,
        exam_day_id: int | None,
        semester_id: int | None,
        page: int,
        page_size: int,
    ) -> tuple[list[ExamSlotResponse], int]:
        items, total = DomainRepository.list_exam_slots(
            db, exam_day_id=exam_day_id, semester_id=semester_id, page=page, page_size=page_size
        )
        return [ExamSlotResponse.model_validate(s, from_attributes=True) for s in items], total

    @staticmethod
    def create_exam_slot(db: Session, *, payload: ExamSlotCreate) -> ExamSlotResponse:
        _get_or_404(db, ExamDay, payload.exam_day_id, "ExamDay")
        slot = ExamSlot(
            exam_day_id=payload.exam_day_id,
            slot_code=payload.slot_code.strip().upper(),
            start_time=payload.start_time,
            end_time=payload.end_time,
            slot_order=payload.slot_order,
        )
        db.add(slot)
        try:
            db.flush()
        except IntegrityError as exc:
            db.rollback()
            raise AppError(
                code="EXAM_SLOT_EXISTS",
                message="Slot code already exists for this exam day.",
                status_code=status.HTTP_409_CONFLICT,
            ) from exc
        db.commit()
        db.refresh(slot)
        return ExamSlotResponse.model_validate(slot, from_attributes=True)

    @staticmethod
    def update_exam_slot(db: Session, *, slot_id: int, payload: ExamSlotUpdate) -> ExamSlotResponse:
        slot = _get_or_404(db, ExamSlot, slot_id, "ExamSlot")
        _assert_version(slot.version, payload.version)
        start = payload.start_time or slot.start_time
        end = payload.end_time or slot.end_time
        if end <= start:
            raise AppError(
                code="INVALID_TIME_RANGE",
                message="end_time must be after start_time.",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        slot.start_time = start
        slot.end_time = end
        if payload.slot_order is not None:
            slot.slot_order = payload.slot_order
        if payload.is_active is not None:
            slot.is_active = payload.is_active
        slot.version += 1
        db.commit()
        db.refresh(slot)
        return ExamSlotResponse.model_validate(slot, from_attributes=True)

    # --- Availability Requests ---
    @staticmethod
    def list_availability(
        db: Session,
        *,
        actor: User,
        department_id: int | None,
        status_filter: str | None,
        page: int,
        page_size: int,
    ) -> tuple[list[AvailabilityResponse], int]:
        if actor.role.name in {RoleName.FACULTY.value, RoleName.TEACHING_ASSISTANT.value}:
            items, total = DomainRepository.list_availability(
                db,
                user_id=actor.id,
                department_id=None,
                status_filter=status_filter,
                allowed_dept_ids=None,
                page=page,
                page_size=page_size,
            )
        else:
            if department_id is not None:
                assert_department_scope(actor, department_id)
            items, total = DomainRepository.list_availability(
                db,
                user_id=None,
                department_id=department_id,
                status_filter=status_filter,
                allowed_dept_ids=_allowed_depts_for_actor(actor),
                page=page,
                page_size=page_size,
            )
        return [AvailabilityResponse.model_validate(a, from_attributes=True) for a in items], total

    @staticmethod
    def submit_availability(
        db: Session, *, actor: User, payload: AvailabilityCreate
    ) -> AvailabilityResponse:
        slot = _get_or_404(db, ExamSlot, payload.exam_slot_id, "ExamSlot")
        day = _get_or_404(db, ExamDay, slot.exam_day_id, "ExamDay")
        _get_or_404(db, Department, payload.department_id, "Department")
        if actor.role.name == RoleName.FACULTY.value:
            profile = db.scalars(
                select(FacultyProfile).where(FacultyProfile.user_id == actor.id)
            ).first()
            if profile is None or profile.department_id != payload.department_id:
                raise AppError(
                    code="AVAILABILITY_SCOPE_DENIED",
                    message="Availability requests must use your own faculty department.",
                    status_code=status.HTTP_403_FORBIDDEN,
                )
        elif actor.role.name == RoleName.TEACHING_ASSISTANT.value:
            profile = db.scalars(select(TAProfile).where(TAProfile.user_id == actor.id)).first()
            if profile is None or profile.department_id != payload.department_id:
                raise AppError(
                    code="AVAILABILITY_SCOPE_DENIED",
                    message="Availability requests must use your own TA department.",
                    status_code=status.HTTP_403_FORBIDDEN,
                )

        policy = db.scalars(
            select(PolicyConfig).where(PolicyConfig.semester_id == day.semester_id)
        ).first()
        if policy is not None:
            assert_not_in_lock_window(policy.lock_window_start)

        req = AvailabilityRequest(
            user_id=actor.id,
            department_id=payload.department_id,
            exam_slot_id=payload.exam_slot_id,
            is_available=payload.is_available,
            reason=payload.reason.strip(),
            status=AvailabilityStatus.PENDING.value,
        )
        db.add(req)
        db.flush()
        record_audit_event(
            db,
            actor_user_id=actor.id,
            actor_role=actor.role.name,
            action="AVAILABILITY_SUBMITTED",
            resource_type="availability_request",
            resource_id=req.id,
            department_id=req.department_id,
        )
        db.commit()
        db.refresh(req)
        return AvailabilityResponse.model_validate(req, from_attributes=True)

    @staticmethod
    def review_availability(
        db: Session, *, actor: User, request_id: int, payload: AvailabilityReviewRequest
    ) -> AvailabilityResponse:
        req = _get_or_404(db, AvailabilityRequest, request_id, "AvailabilityRequest")
        assert_department_scope(actor, req.department_id)
        _assert_version(req.version, payload.version)

        req.status = payload.status
        req.reviewed_by_user_id = actor.id
        req.review_note = payload.review_note
        req.version += 1
        record_audit_event(
            db,
            actor_user_id=actor.id,
            actor_role=actor.role.name,
            action=f"AVAILABILITY_{payload.status}",
            resource_type="availability_request",
            resource_id=req.id,
            department_id=req.department_id,
        )
        db.commit()
        db.refresh(req)
        return AvailabilityResponse.model_validate(req, from_attributes=True)
