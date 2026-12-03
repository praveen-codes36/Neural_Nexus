"""SQLAlchemy 2.x ORM models for all 14 ExamSync institutional entities."""

from __future__ import annotations

import datetime as dt
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Time,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    """Declarative base providing clean dictionary conversion for ORM entities."""

    def to_dict(self) -> dict[str, Any]:
        """Convert mapped column attributes into a plain Python dictionary."""
        return {
            column.name: getattr(self, column.name)
            for column in self.__table__.columns
        }


class Department(Base):
    """Academic department entity."""

    __tablename__ = "departments"
    __table_args__ = (
        CheckConstraint("student_count >= 0", name="ck_departments_student_count_non_neg"),
    )

    department: Mapped[str] = mapped_column(String(32), primary_key=True)
    student_count: Mapped[int] = mapped_column(Integer, nullable=False)

    cohorts: Mapped[list[Cohort]] = relationship(back_populates="department_rel")
    students: Mapped[list[Student]] = relationship(back_populates="department_rel")
    subjects: Mapped[list[Subject]] = relationship(back_populates="department_rel")
    personnel: Mapped[list[Personnel]] = relationship(back_populates="department_rel")


class Cohort(Base):
    """Department-by-semester student cohort."""

    __tablename__ = "cohorts"
    __table_args__ = (
        CheckConstraint("semester > 0", name="ck_cohorts_semester_pos"),
        CheckConstraint("student_count >= 0", name="ck_cohorts_student_count_non_neg"),
    )

    department: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("departments.department", ondelete="RESTRICT"),
        primary_key=True,
    )
    semester: Mapped[int] = mapped_column(Integer, primary_key=True)
    student_count: Mapped[int] = mapped_column(Integer, nullable=False)

    department_rel: Mapped[Department] = relationship(back_populates="cohorts")
    students: Mapped[list[Student]] = relationship(
        back_populates="cohort",
        overlaps="department_rel,students",
    )
    subjects: Mapped[list[Subject]] = relationship(
        back_populates="cohort",
        overlaps="department_rel,subjects",
    )


class Student(Base):
    """Enrolled student entity."""

    __tablename__ = "students"
    __table_args__ = (
        ForeignKeyConstraint(
            ["department", "semester"],
            ["cohorts.department", "cohorts.semester"],
            ondelete="RESTRICT",
            name="fk_students_cohort",
        ),
        Index("ix_students_department", "department"),
        Index("ix_students_semester", "semester"),
    )

    student_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    department: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("departments.department", ondelete="RESTRICT"),
        nullable=False,
    )
    semester: Mapped[int] = mapped_column(Integer, nullable=False)
    requires_ground_floor: Mapped[bool] = mapped_column(Boolean, nullable=False)

    department_rel: Mapped[Department] = relationship(
        back_populates="students",
        overlaps="cohort,students",
    )
    cohort: Mapped[Cohort] = relationship(
        back_populates="students",
        overlaps="department_rel,students",
    )
    registrations: Mapped[list[Registration]] = relationship(back_populates="student")


class Subject(Base):
    """Examination course / subject entity."""

    __tablename__ = "subjects"
    __table_args__ = (
        ForeignKeyConstraint(
            ["department", "semester"],
            ["cohorts.department", "cohorts.semester"],
            ondelete="RESTRICT",
            name="fk_subjects_cohort",
        ),
        CheckConstraint("duration_minutes > 0", name="ck_subjects_duration_pos"),
        Index("ix_subjects_department", "department"),
        Index("ix_subjects_semester", "semester"),
    )

    exam_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    department: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("departments.department", ondelete="RESTRICT"),
        nullable=False,
    )
    semester: Mapped[int] = mapped_column(Integer, nullable=False)
    subject_name: Mapped[str] = mapped_column(String(255), nullable=False)
    duration_minutes: Mapped[int] = mapped_column(Integer, nullable=False)

    department_rel: Mapped[Department] = relationship(
        back_populates="subjects",
        overlaps="cohort,subjects",
    )
    cohort: Mapped[Cohort] = relationship(
        back_populates="subjects",
        overlaps="department_rel,subjects",
    )
    registrations: Mapped[list[Registration]] = relationship(back_populates="subject")


class Registration(Base):
    """Many-to-many student-to-subject examination registration."""

    __tablename__ = "registrations"
    __table_args__ = (
        Index("ix_registrations_exam_id", "exam_id"),
    )

    student_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("students.student_id", ondelete="RESTRICT"),
        primary_key=True,
    )
    exam_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("subjects.exam_id", ondelete="RESTRICT"),
        primary_key=True,
    )

    student: Mapped[Student] = relationship(back_populates="registrations")
    subject: Mapped[Subject] = relationship(back_populates="registrations")


class Personnel(Base):
    """Faculty and Teaching Assistant personnel entity."""

    __tablename__ = "personnel"
    __table_args__ = (
        CheckConstraint(
            "regular_quota IS NULL OR regular_quota >= 0",
            name="ck_personnel_regular_quota_non_neg",
        ),
        CheckConstraint("reserve_quota >= 0", name="ck_personnel_reserve_quota_non_neg"),
        Index("ix_personnel_designation", "designation"),
        Index("ix_personnel_department", "department"),
    )

    person_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    designation: Mapped[str] = mapped_column(String(64), nullable=False)
    department: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("departments.department", ondelete="RESTRICT"),
        nullable=False,
    )
    requires_ground_floor: Mapped[bool] = mapped_column(Boolean, nullable=False)
    regular_quota: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reserve_quota: Mapped[int] = mapped_column(Integer, nullable=False)

    department_rel: Mapped[Department] = relationship(back_populates="personnel")
    availabilities: Mapped[list[PersonnelAvailability]] = relationship(
        back_populates="person"
    )
    unavailabilities: Mapped[list[PersonnelUnavailability]] = relationship(
        back_populates="person"
    )


class ExamDay(Base):
    """Full calendar window day including active and inactive dates."""

    __tablename__ = "exam_days"

    date: Mapped[dt.date] = mapped_column(Date, primary_key=True)
    is_exam_day: Mapped[bool] = mapped_column(Boolean, nullable=False)

    slots: Mapped[list[Slot]] = relationship(back_populates="exam_day")


class Slot(Base):
    """Discrete examination session slot on an examination day."""

    __tablename__ = "slots"
    __table_args__ = (
        UniqueConstraint("date", "start_time", name="uq_slots_date_start_time"),
        CheckConstraint("start_time < end_time", name="ck_slots_time_order"),
        Index("ix_slots_date", "date"),
    )

    slot_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    date: Mapped[dt.date] = mapped_column(
        Date,
        ForeignKey("exam_days.date", ondelete="RESTRICT"),
        nullable=False,
    )
    start_time: Mapped[dt.time] = mapped_column(Time, nullable=False)
    end_time: Mapped[dt.time] = mapped_column(Time, nullable=False)

    exam_day: Mapped[ExamDay] = relationship(back_populates="slots")
    personnel_availabilities: Mapped[list[PersonnelAvailability]] = relationship(
        back_populates="slot"
    )
    room_availabilities: Mapped[list[RoomAvailability]] = relationship(
        back_populates="slot"
    )


class PersonnelAvailability(Base):
    """Authoritative slot-level availability matrix for personnel."""

    __tablename__ = "personnel_availability"
    __table_args__ = (
        Index("ix_personnel_availability_slot_id", "slot_id"),
    )

    person_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("personnel.person_id", ondelete="RESTRICT"),
        primary_key=True,
    )
    slot_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("slots.slot_id", ondelete="RESTRICT"),
        primary_key=True,
    )
    available: Mapped[bool] = mapped_column(Boolean, nullable=False)

    person: Mapped[Personnel] = relationship(back_populates="availabilities")
    slot: Mapped[Slot] = relationship(back_populates="personnel_availabilities")


class PersonnelUnavailability(Base):
    """Declared date-interval and session-scope personnel unavailability."""

    __tablename__ = "personnel_unavailability"
    __table_args__ = (
        CheckConstraint(
            "start_date <= end_date",
            name="ck_personnel_unavailability_date_order",
        ),
        CheckConstraint(
            "scope IN ('full_day', 'morning', 'afternoon')",
            name="ck_personnel_unavailability_scope",
        ),
    )

    person_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("personnel.person_id", ondelete="RESTRICT"),
        primary_key=True,
    )
    start_date: Mapped[dt.date] = mapped_column(Date, primary_key=True)
    end_date: Mapped[dt.date] = mapped_column(Date, primary_key=True)
    scope: Mapped[str] = mapped_column(String(16), primary_key=True)

    person: Mapped[Personnel] = relationship(back_populates="unavailabilities")


class Room(Base):
    """Examination room or dedicated sick room."""

    __tablename__ = "rooms"
    __table_args__ = (
        CheckConstraint("exam_capacity > 0", name="ck_rooms_capacity_pos"),
        CheckConstraint("rows > 0 AND columns > 0", name="ck_rooms_dims_pos"),
        CheckConstraint("required_tas >= 0", name="ck_rooms_required_tas_non_neg"),
    )

    room_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    building: Mapped[str] = mapped_column(String(128), nullable=False)
    floor: Mapped[int] = mapped_column(Integer, nullable=False)
    exam_capacity: Mapped[int] = mapped_column(Integer, nullable=False)
    rows: Mapped[int] = mapped_column(Integer, nullable=False)
    columns: Mapped[int] = mapped_column(Integer, nullable=False)
    accessible: Mapped[bool] = mapped_column(Boolean, nullable=False)
    room_type: Mapped[str] = mapped_column(String(32), nullable=False)
    required_tas: Mapped[int] = mapped_column(Integer, nullable=False)

    seats: Mapped[list[Seat]] = relationship(back_populates="room")
    availabilities: Mapped[list[RoomAvailability]] = relationship(back_populates="room")


class Seat(Base):
    """Physical seat within a room, uniquely identified by (room_id, seat_id)."""

    __tablename__ = "seats"
    __table_args__ = (
        UniqueConstraint("room_id", "row", "column", name="uq_seats_room_row_col"),
        CheckConstraint('"row" >= 1 AND "column" >= 1', name="ck_seats_coords_pos"),
    )

    room_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("rooms.room_id", ondelete="RESTRICT"),
        primary_key=True,
    )
    seat_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    row: Mapped[int] = mapped_column(Integer, nullable=False)
    column: Mapped[int] = mapped_column(Integer, nullable=False)

    room: Mapped[Room] = relationship(back_populates="seats")


class RoomAvailability(Base):
    """Authoritative slot-level availability matrix for rooms."""

    __tablename__ = "room_availability"
    __table_args__ = (
        Index("ix_room_availability_slot_id", "slot_id"),
    )

    room_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("rooms.room_id", ondelete="RESTRICT"),
        primary_key=True,
    )
    slot_id: Mapped[str] = mapped_column(
        String(32),
        ForeignKey("slots.slot_id", ondelete="RESTRICT"),
        primary_key=True,
    )
    available: Mapped[bool] = mapped_column(Boolean, nullable=False)

    room: Mapped[Room] = relationship(back_populates="availabilities")
    slot: Mapped[Slot] = relationship(back_populates="room_availabilities")


class PolicyEntry(Base):
    """Key-value institutional policy configuration table."""

    __tablename__ = "policy"

    parameter: Mapped[str] = mapped_column(String(128), primary_key=True)
    value: Mapped[str] = mapped_column(String(255), nullable=False)
