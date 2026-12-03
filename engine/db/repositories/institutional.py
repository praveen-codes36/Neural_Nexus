"""Session-bound SQLAlchemy 2.x repository for ExamSync institutional data."""

from __future__ import annotations

import datetime as dt
from typing import Any, TypeVar

import pandas as pd
from sqlalchemy import Select, select
from sqlalchemy.orm import Session, selectinload

from engine.data.policy import PolicyConfig, load_policy
from engine.db.models import (
    Base,
    Cohort,
    Department,
    ExamDay,
    Personnel,
    PersonnelAvailability,
    PersonnelUnavailability,
    PolicyEntry,
    Registration,
    Room,
    RoomAvailability,
    Seat,
    Slot,
    Student,
    Subject,
)

ModelT = TypeVar("ModelT", bound=Base)


class InstitutionalRepository:
    """Clean data-access facade operating on an injected SQLAlchemy Session."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def _all(self, stmt: Select[tuple[ModelT]]) -> list[ModelT]:
        return list(self.session.execute(stmt).scalars().all())

    # ------------------------------------------------------------------
    # Generic primary-key / CRUD / existence helpers
    # ------------------------------------------------------------------
    def get_by_pk(self, model_cls: type[ModelT], pk: Any) -> ModelT | None:
        """Fetch an entity by scalar or composite primary key."""
        return self.session.get(model_cls, pk)

    def exists(self, model_cls: type[ModelT], pk: Any) -> bool:
        """Check whether an entity with primary key ``pk`` exists."""
        return self.session.get(model_cls, pk) is not None

    def add(self, entity: ModelT, *, flush: bool = True) -> ModelT:
        """Add a new ORM entity to the active session and optionally flush."""
        self.session.add(entity)
        if flush:
            self.session.flush()
        return entity

    def update(self, entity: ModelT, *, flush: bool = True, **updates: Any) -> ModelT:
        """Update mapped attributes on an existing ORM entity."""
        valid_cols = {col.name for col in entity.__table__.columns}
        for key, value in updates.items():
            if key not in valid_cols:
                raise AttributeError(
                    f"Column '{key}' does not exist on model {type(entity).__name__}."
                )
            setattr(entity, key, value)
        if flush:
            self.session.flush()
        return entity

    def delete(self, entity: Base, *, flush: bool = True) -> None:
        """Delete an ORM entity from the active session."""
        self.session.delete(entity)
        if flush:
            self.session.flush()

    # ------------------------------------------------------------------
    # Academic structure
    # ------------------------------------------------------------------
    def list_departments(self) -> list[Department]:
        """Return all departments ordered by department code."""
        return self._all(select(Department).order_by(Department.department))

    def get_department(self, department: str) -> Department | None:
        return self.session.get(Department, department)

    def list_cohorts(self, *, department: str | None = None) -> list[Cohort]:
        """Return cohorts, optionally filtered by ``department``."""
        stmt = select(Cohort)
        if department is not None:
            stmt = stmt.where(Cohort.department == department)
        return self._all(stmt.order_by(Cohort.department, Cohort.semester))

    def get_cohort(self, department: str, semester: int) -> Cohort | None:
        return self.session.get(Cohort, (department, semester))

    def list_students(
        self,
        *,
        department: str | None = None,
        semester: int | None = None,
        requires_ground_floor: bool | None = None,
    ) -> list[Student]:
        """Return students with optional department, semester, and accessibility filters."""
        stmt = select(Student)
        if department is not None:
            stmt = stmt.where(Student.department == department)
        if semester is not None:
            stmt = stmt.where(Student.semester == semester)
        if requires_ground_floor is not None:
            stmt = stmt.where(Student.requires_ground_floor == requires_ground_floor)
        return self._all(stmt.order_by(Student.student_id))

    def get_student(self, student_id: str) -> Student | None:
        return self.session.get(Student, student_id)

    def list_subjects(
        self,
        *,
        department: str | None = None,
        semester: int | None = None,
    ) -> list[Subject]:
        """Return subjects with optional department and semester filters."""
        stmt = select(Subject)
        if department is not None:
            stmt = stmt.where(Subject.department == department)
        if semester is not None:
            stmt = stmt.where(Subject.semester == semester)
        return self._all(stmt.order_by(Subject.exam_id))

    def get_subject(self, exam_id: str) -> Subject | None:
        return self.session.get(Subject, exam_id)

    def list_registrations(
        self,
        *,
        student_id: str | None = None,
        exam_id: str | None = None,
    ) -> list[Registration]:
        """Return registrations, optionally filtered by student or exam."""
        stmt = select(Registration)
        if student_id is not None:
            stmt = stmt.where(Registration.student_id == student_id)
        if exam_id is not None:
            stmt = stmt.where(Registration.exam_id == exam_id)
        return self._all(stmt.order_by(Registration.student_id, Registration.exam_id))

    def get_registration(self, student_id: str, exam_id: str) -> Registration | None:
        return self.session.get(Registration, (student_id, exam_id))

    def get_subjects_for_student(self, student_id: str) -> list[Subject]:
        """Return all Subject entities registered by ``student_id``."""
        stmt = (
            select(Subject)
            .join(Registration, Registration.exam_id == Subject.exam_id)
            .where(Registration.student_id == student_id)
            .order_by(Subject.exam_id)
        )
        return self._all(stmt)

    def get_students_for_exam(self, exam_id: str) -> list[Student]:
        """Return all Student entities registered for ``exam_id``."""
        stmt = (
            select(Student)
            .join(Registration, Registration.student_id == Student.student_id)
            .where(Registration.exam_id == exam_id)
            .order_by(Student.student_id)
        )
        return self._all(stmt)

    # ------------------------------------------------------------------
    # Personnel & availability
    # ------------------------------------------------------------------
    def list_personnel(
        self,
        *,
        designation: str | None = None,
        department: str | None = None,
        requires_ground_floor: bool | None = None,
    ) -> list[Personnel]:
        """Return personnel with optional designation, department, or ground-floor filters."""
        stmt = select(Personnel)
        if designation is not None:
            stmt = stmt.where(Personnel.designation == designation)
        if department is not None:
            stmt = stmt.where(Personnel.department == department)
        if requires_ground_floor is not None:
            stmt = stmt.where(Personnel.requires_ground_floor == requires_ground_floor)
        return self._all(stmt.order_by(Personnel.person_id))

    def get_personnel(self, person_id: str) -> Personnel | None:
        return self.session.get(Personnel, person_id)

    def list_personnel_by_designation(self, designation: str) -> list[Personnel]:
        """Return personnel matching a specific academic designation."""
        return self.list_personnel(designation=designation)

    def list_personnel_availability(
        self,
        *,
        person_id: str | None = None,
        slot_id: str | None = None,
        available: bool | None = None,
    ) -> list[PersonnelAvailability]:
        """Return authoritative personnel availability entries."""
        stmt = select(PersonnelAvailability)
        if person_id is not None:
            stmt = stmt.where(PersonnelAvailability.person_id == person_id)
        if slot_id is not None:
            stmt = stmt.where(PersonnelAvailability.slot_id == slot_id)
        if available is not None:
            stmt = stmt.where(PersonnelAvailability.available == available)
        return self._all(
            stmt.order_by(
                PersonnelAvailability.person_id,
                PersonnelAvailability.slot_id,
            )
        )

    def get_personnel_availability(
        self,
        person_id: str,
        slot_id: str,
    ) -> PersonnelAvailability | None:
        return self.session.get(PersonnelAvailability, (person_id, slot_id))

    def list_available_personnel_for_slot(
        self,
        slot_id: str,
        *,
        designation: str | None = None,
    ) -> list[Personnel]:
        """Return Personnel marked available in ``slot_id``."""
        stmt = (
            select(Personnel)
            .join(
                PersonnelAvailability,
                PersonnelAvailability.person_id == Personnel.person_id,
            )
            .where(
                PersonnelAvailability.slot_id == slot_id,
                PersonnelAvailability.available.is_(True),
            )
        )
        if designation is not None:
            stmt = stmt.where(Personnel.designation == designation)
        return self._all(stmt.order_by(Personnel.person_id))

    def list_personnel_unavailability(
        self,
        *,
        person_id: str | None = None,
    ) -> list[PersonnelUnavailability]:
        """Return declared unavailability interval entries."""
        stmt = select(PersonnelUnavailability)
        if person_id is not None:
            stmt = stmt.where(PersonnelUnavailability.person_id == person_id)
        return self._all(
            stmt.order_by(
                PersonnelUnavailability.person_id,
                PersonnelUnavailability.start_date,
                PersonnelUnavailability.end_date,
                PersonnelUnavailability.scope,
            )
        )

    # ------------------------------------------------------------------
    # Rooms, seats & room availability
    # ------------------------------------------------------------------
    def list_rooms(
        self,
        *,
        room_type: str | None = None,
        accessible: bool | None = None,
    ) -> list[Room]:
        """Return examination rooms with optional type and accessibility filters."""
        stmt = select(Room)
        if room_type is not None:
            stmt = stmt.where(Room.room_type == room_type)
        if accessible is not None:
            stmt = stmt.where(Room.accessible == accessible)
        return self._all(stmt.order_by(Room.room_id))

    def get_room(self, room_id: str, *, include_seats: bool = False) -> Room | None:
        """Fetch a Room by ID, optionally eager-loading its seats."""
        if not include_seats:
            return self.session.get(Room, room_id)
        stmt = (
            select(Room)
            .options(selectinload(Room.seats))
            .where(Room.room_id == room_id)
        )
        return self.session.execute(stmt).scalar_one_or_none()

    def list_seats(self, *, room_id: str | None = None) -> list[Seat]:
        """Return seats ordered by (room_id, row, column, seat_id)."""
        stmt = select(Seat)
        if room_id is not None:
            stmt = stmt.where(Seat.room_id == room_id)
        return self._all(stmt.order_by(Seat.room_id, Seat.row, Seat.column, Seat.seat_id))

    def list_seats_for_room(self, room_id: str) -> list[Seat]:
        """Return seats belonging to ``room_id`` ordered by (row, column, seat_id)."""
        return self.list_seats(room_id=room_id)

    def get_seat(self, room_id: str, seat_id: str) -> Seat | None:
        """Fetch a seat using its composite identity (room_id, seat_id)."""
        return self.session.get(Seat, (room_id, seat_id))

    def list_room_availability(
        self,
        *,
        room_id: str | None = None,
        slot_id: str | None = None,
        available: bool | None = None,
    ) -> list[RoomAvailability]:
        """Return room availability entries."""
        stmt = select(RoomAvailability)
        if room_id is not None:
            stmt = stmt.where(RoomAvailability.room_id == room_id)
        if slot_id is not None:
            stmt = stmt.where(RoomAvailability.slot_id == slot_id)
        if available is not None:
            stmt = stmt.where(RoomAvailability.available == available)
        return self._all(
            stmt.order_by(RoomAvailability.room_id, RoomAvailability.slot_id)
        )

    def get_room_availability(
        self,
        room_id: str,
        slot_id: str,
    ) -> RoomAvailability | None:
        return self.session.get(RoomAvailability, (room_id, slot_id))

    def list_available_rooms_for_slot(
        self,
        slot_id: str,
        *,
        room_type: str | None = None,
        accessible: bool | None = None,
    ) -> list[Room]:
        """Return Room entities available during ``slot_id``."""
        stmt = (
            select(Room)
            .join(RoomAvailability, RoomAvailability.room_id == Room.room_id)
            .where(
                RoomAvailability.slot_id == slot_id,
                RoomAvailability.available.is_(True),
            )
        )
        if room_type is not None:
            stmt = stmt.where(Room.room_type == room_type)
        if accessible is not None:
            stmt = stmt.where(Room.accessible == accessible)
        return self._all(stmt.order_by(Room.room_id))

    # ------------------------------------------------------------------
    # Examination calendar & slots
    # ------------------------------------------------------------------
    def list_exam_days(self, *, active_only: bool = False) -> list[ExamDay]:
        """Return calendar days ordered chronologically."""
        stmt = select(ExamDay)
        if active_only:
            stmt = stmt.where(ExamDay.is_exam_day.is_(True))
        return self._all(stmt.order_by(ExamDay.date))

    def get_exam_day(self, day: dt.date) -> ExamDay | None:
        return self.session.get(ExamDay, day)

    def list_slots(self, *, date: dt.date | None = None) -> list[Slot]:
        """Return examination slots ordered chronologically."""
        stmt = select(Slot)
        if date is not None:
            stmt = stmt.where(Slot.date == date)
        return self._all(stmt.order_by(Slot.date, Slot.start_time, Slot.slot_id))

    def get_slot(self, slot_id: str) -> Slot | None:
        return self.session.get(Slot, slot_id)

    # ------------------------------------------------------------------
    # Institutional policy
    # ------------------------------------------------------------------
    def list_policy_entries(self) -> list[PolicyEntry]:
        """Return all persisted policy rows ordered by parameter name."""
        return self._all(select(PolicyEntry).order_by(PolicyEntry.parameter))

    def get_policy_entry(self, parameter: str) -> PolicyEntry | None:
        return self.session.get(PolicyEntry, parameter)

    def get_policy_config(self) -> PolicyConfig:
        """Load persisted policy entries into a typed Phase 2 ``PolicyConfig``."""
        entries = self.list_policy_entries()
        policy_df = pd.DataFrame(
            [{"parameter": e.parameter, "value": e.value} for e in entries],
            columns=["parameter", "value"],
        )
        return load_policy(policy_df)
