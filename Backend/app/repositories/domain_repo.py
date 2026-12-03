from typing import TypeVar

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.academic import Course, Department, Registration, Semester, Student
from app.models.resource import (
    AvailabilityRequest,
    ExamDay,
    ExamSlot,
    FacultyProfile,
    Room,
    TAProfile,
)
from app.models.schedule import (
    ExamAssignment,
    FacultyAssignment,
    RoomAssignment,
    SeatAssignment,
    TAAssignment,
)

ModelT = TypeVar("ModelT")


def paginate_query(
    db: Session,
    stmt,
    count_stmt,
    *,
    page: int,
    page_size: int,
) -> tuple[list, int]:
    total = int(db.scalar(count_stmt) or 0)
    items = list(db.scalars(stmt.offset((page - 1) * page_size).limit(page_size)).all())
    return items, total


class DomainRepository:
    """Scope-aware CRUD queries and historical schedule reference checks."""

    @staticmethod
    def list_departments(
        db: Session,
        *,
        search: str | None,
        is_active: bool | None,
        allowed_dept_ids: set[int] | None,
        page: int,
        page_size: int,
    ) -> tuple[list[Department], int]:
        stmt = select(Department)
        cnt = select(func.count(Department.id))
        if allowed_dept_ids is not None:
            stmt = stmt.where(Department.id.in_(allowed_dept_ids))
            cnt = cnt.where(Department.id.in_(allowed_dept_ids))
        if is_active is not None:
            stmt = stmt.where(Department.is_active.is_(is_active))
            cnt = cnt.where(Department.is_active.is_(is_active))
        if search:
            pat = f"%{search.strip()}%"
            cond = Department.code.ilike(pat) | Department.name.ilike(pat)
            stmt = stmt.where(cond)
            cnt = cnt.where(cond)
        return paginate_query(db, stmt.order_by(Department.id), cnt, page=page, page_size=page_size)

    @staticmethod
    def list_semesters(
        db: Session,
        *,
        search: str | None,
        is_active: bool | None,
        page: int,
        page_size: int,
    ) -> tuple[list[Semester], int]:
        stmt = select(Semester)
        cnt = select(func.count(Semester.id))
        if is_active is not None:
            stmt = stmt.where(Semester.is_active.is_(is_active))
            cnt = cnt.where(Semester.is_active.is_(is_active))
        if search:
            pat = f"%{search.strip()}%"
            cond = Semester.code.ilike(pat) | Semester.name.ilike(pat)
            stmt = stmt.where(cond)
            cnt = cnt.where(cond)
        return paginate_query(db, stmt.order_by(Semester.id), cnt, page=page, page_size=page_size)

    @staticmethod
    def list_courses(
        db: Session,
        *,
        semester_id: int | None,
        department_id: int | None,
        search: str | None,
        is_active: bool | None,
        allowed_dept_ids: set[int] | None,
        page: int,
        page_size: int,
    ) -> tuple[list[Course], int]:
        stmt = select(Course)
        cnt = select(func.count(Course.id))
        if allowed_dept_ids is not None:
            stmt = stmt.where(Course.department_id.in_(allowed_dept_ids))
            cnt = cnt.where(Course.department_id.in_(allowed_dept_ids))
        if semester_id is not None:
            stmt = stmt.where(Course.semester_id == semester_id)
            cnt = cnt.where(Course.semester_id == semester_id)
        if department_id is not None:
            stmt = stmt.where(Course.department_id == department_id)
            cnt = cnt.where(Course.department_id == department_id)
        if is_active is not None:
            stmt = stmt.where(Course.is_active.is_(is_active))
            cnt = cnt.where(Course.is_active.is_(is_active))
        if search:
            pat = f"%{search.strip()}%"
            cond = Course.code.ilike(pat) | Course.title.ilike(pat)
            stmt = stmt.where(cond)
            cnt = cnt.where(cond)
        return paginate_query(db, stmt.order_by(Course.id), cnt, page=page, page_size=page_size)

    @staticmethod
    def list_students(
        db: Session,
        *,
        semester_id: int | None,
        department_id: int | None,
        search: str | None,
        is_active: bool | None,
        allowed_dept_ids: set[int] | None,
        page: int,
        page_size: int,
    ) -> tuple[list[Student], int]:
        stmt = select(Student)
        cnt = select(func.count(Student.id))
        if allowed_dept_ids is not None:
            stmt = stmt.where(Student.department_id.in_(allowed_dept_ids))
            cnt = cnt.where(Student.department_id.in_(allowed_dept_ids))
        if semester_id is not None:
            stmt = stmt.where(Student.semester_id == semester_id)
            cnt = cnt.where(Student.semester_id == semester_id)
        if department_id is not None:
            stmt = stmt.where(Student.department_id == department_id)
            cnt = cnt.where(Student.department_id == department_id)
        if is_active is not None:
            stmt = stmt.where(Student.is_active.is_(is_active))
            cnt = cnt.where(Student.is_active.is_(is_active))
        if search:
            pat = f"%{search.strip()}%"
            cond = Student.roll_number.ilike(pat) | Student.full_name.ilike(pat)
            stmt = stmt.where(cond)
            cnt = cnt.where(cond)
        return paginate_query(db, stmt.order_by(Student.id), cnt, page=page, page_size=page_size)

    @staticmethod
    def list_registrations(
        db: Session,
        *,
        semester_id: int | None,
        course_id: int | None,
        student_id: int | None,
        allowed_dept_ids: set[int] | None,
        page: int,
        page_size: int,
    ) -> tuple[list[Registration], int]:
        stmt = select(Registration)
        cnt = select(func.count(Registration.id))
        if allowed_dept_ids is not None:
            stmt = stmt.join(Student, Registration.student_id == Student.id).where(
                Student.department_id.in_(allowed_dept_ids)
            )
            cnt = cnt.join(Student, Registration.student_id == Student.id).where(
                Student.department_id.in_(allowed_dept_ids)
            )
        if semester_id is not None:
            stmt = stmt.where(Registration.semester_id == semester_id)
            cnt = cnt.where(Registration.semester_id == semester_id)
        if course_id is not None:
            stmt = stmt.where(Registration.course_id == course_id)
            cnt = cnt.where(Registration.course_id == course_id)
        if student_id is not None:
            stmt = stmt.where(Registration.student_id == student_id)
            cnt = cnt.where(Registration.student_id == student_id)
        return paginate_query(
            db, stmt.order_by(Registration.id), cnt, page=page, page_size=page_size
        )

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
    ) -> tuple[list[Room], int]:
        stmt = select(Room)
        cnt = select(func.count(Room.id))
        if is_sick_room is not None:
            stmt = stmt.where(Room.is_sick_room.is_(is_sick_room))
            cnt = cnt.where(Room.is_sick_room.is_(is_sick_room))
        if is_accessible is not None:
            stmt = stmt.where(Room.is_accessible.is_(is_accessible))
            cnt = cnt.where(Room.is_accessible.is_(is_accessible))
        if is_active is not None:
            stmt = stmt.where(Room.is_active.is_(is_active))
            cnt = cnt.where(Room.is_active.is_(is_active))
        if search:
            pat = f"%{search.strip()}%"
            cond = Room.code.ilike(pat) | Room.building.ilike(pat)
            stmt = stmt.where(cond)
            cnt = cnt.where(cond)
        return paginate_query(db, stmt.order_by(Room.id), cnt, page=page, page_size=page_size)

    @staticmethod
    def list_faculty(
        db: Session,
        *,
        department_id: int | None,
        search: str | None,
        is_active: bool | None,
        allowed_dept_ids: set[int] | None,
        page: int,
        page_size: int,
    ) -> tuple[list[FacultyProfile], int]:
        stmt = select(FacultyProfile)
        cnt = select(func.count(FacultyProfile.id))
        if allowed_dept_ids is not None:
            stmt = stmt.where(FacultyProfile.department_id.in_(allowed_dept_ids))
            cnt = cnt.where(FacultyProfile.department_id.in_(allowed_dept_ids))
        if department_id is not None:
            stmt = stmt.where(FacultyProfile.department_id == department_id)
            cnt = cnt.where(FacultyProfile.department_id == department_id)
        if is_active is not None:
            stmt = stmt.where(FacultyProfile.is_active.is_(is_active))
            cnt = cnt.where(FacultyProfile.is_active.is_(is_active))
        if search:
            pat = f"%{search.strip()}%"
            cond = FacultyProfile.employee_code.ilike(pat) | FacultyProfile.designation.ilike(pat)
            stmt = stmt.where(cond)
            cnt = cnt.where(cond)
        return paginate_query(
            db, stmt.order_by(FacultyProfile.id), cnt, page=page, page_size=page_size
        )

    @staticmethod
    def list_tas(
        db: Session,
        *,
        department_id: int | None,
        search: str | None,
        is_active: bool | None,
        allowed_dept_ids: set[int] | None,
        page: int,
        page_size: int,
    ) -> tuple[list[TAProfile], int]:
        stmt = select(TAProfile)
        cnt = select(func.count(TAProfile.id))
        if allowed_dept_ids is not None:
            stmt = stmt.where(TAProfile.department_id.in_(allowed_dept_ids))
            cnt = cnt.where(TAProfile.department_id.in_(allowed_dept_ids))
        if department_id is not None:
            stmt = stmt.where(TAProfile.department_id == department_id)
            cnt = cnt.where(TAProfile.department_id == department_id)
        if is_active is not None:
            stmt = stmt.where(TAProfile.is_active.is_(is_active))
            cnt = cnt.where(TAProfile.is_active.is_(is_active))
        if search:
            pat = f"%{search.strip()}%"
            stmt = stmt.where(TAProfile.ta_code.ilike(pat))
            cnt = cnt.where(TAProfile.ta_code.ilike(pat))
        return paginate_query(db, stmt.order_by(TAProfile.id), cnt, page=page, page_size=page_size)

    @staticmethod
    def list_exam_days(
        db: Session,
        *,
        semester_id: int | None,
        page: int,
        page_size: int,
    ) -> tuple[list[ExamDay], int]:
        stmt = select(ExamDay)
        cnt = select(func.count(ExamDay.id))
        if semester_id is not None:
            stmt = stmt.where(ExamDay.semester_id == semester_id)
            cnt = cnt.where(ExamDay.semester_id == semester_id)
        return paginate_query(
            db, stmt.order_by(ExamDay.day_index), cnt, page=page, page_size=page_size
        )

    @staticmethod
    def list_exam_slots(
        db: Session,
        *,
        exam_day_id: int | None,
        semester_id: int | None,
        page: int,
        page_size: int,
    ) -> tuple[list[ExamSlot], int]:
        stmt = select(ExamSlot)
        cnt = select(func.count(ExamSlot.id))
        if exam_day_id is not None:
            stmt = stmt.where(ExamSlot.exam_day_id == exam_day_id)
            cnt = cnt.where(ExamSlot.exam_day_id == exam_day_id)
        if semester_id is not None:
            stmt = stmt.join(ExamDay, ExamSlot.exam_day_id == ExamDay.id).where(
                ExamDay.semester_id == semester_id
            )
            cnt = cnt.join(ExamDay, ExamSlot.exam_day_id == ExamDay.id).where(
                ExamDay.semester_id == semester_id
            )
        return paginate_query(
            db, stmt.order_by(ExamSlot.slot_order), cnt, page=page, page_size=page_size
        )

    @staticmethod
    def list_availability(
        db: Session,
        *,
        user_id: int | None,
        department_id: int | None,
        status_filter: str | None,
        allowed_dept_ids: set[int] | None,
        page: int,
        page_size: int,
    ) -> tuple[list[AvailabilityRequest], int]:
        stmt = select(AvailabilityRequest)
        cnt = select(func.count(AvailabilityRequest.id))
        if user_id is not None:
            stmt = stmt.where(AvailabilityRequest.user_id == user_id)
            cnt = cnt.where(AvailabilityRequest.user_id == user_id)
        if allowed_dept_ids is not None:
            stmt = stmt.where(AvailabilityRequest.department_id.in_(allowed_dept_ids))
            cnt = cnt.where(AvailabilityRequest.department_id.in_(allowed_dept_ids))
        if department_id is not None:
            stmt = stmt.where(AvailabilityRequest.department_id == department_id)
            cnt = cnt.where(AvailabilityRequest.department_id == department_id)
        if status_filter:
            stmt = stmt.where(AvailabilityRequest.status == status_filter)
            cnt = cnt.where(AvailabilityRequest.status == status_filter)
        return paginate_query(
            db, stmt.order_by(AvailabilityRequest.id.desc()), cnt, page=page, page_size=page_size
        )

    @staticmethod
    def is_referenced_in_schedules(db: Session, entity_type: str, entity_id: int) -> bool:
        """Check whether historical schedule assignments reference this entity."""
        if entity_type == "course":
            return bool(
                db.scalar(
                    select(ExamAssignment.id).where(ExamAssignment.course_id == entity_id).limit(1)
                )
            )
        if entity_type == "student":
            return bool(
                db.scalar(
                    select(SeatAssignment.id).where(SeatAssignment.student_id == entity_id).limit(1)
                )
            )
        if entity_type == "room":
            return bool(
                db.scalar(
                    select(RoomAssignment.id).where(RoomAssignment.room_id == entity_id).limit(1)
                )
            )
        if entity_type == "faculty":
            return bool(
                db.scalar(
                    select(FacultyAssignment.id)
                    .where(FacultyAssignment.faculty_id == entity_id)
                    .limit(1)
                )
            )
        if entity_type == "ta":
            return bool(
                db.scalar(select(TAAssignment.id).where(TAAssignment.ta_id == entity_id).limit(1))
            )
        if entity_type == "slot":
            return bool(
                db.scalar(
                    select(ExamAssignment.id)
                    .where(ExamAssignment.exam_slot_id == entity_id)
                    .limit(1)
                )
            )
        return False
