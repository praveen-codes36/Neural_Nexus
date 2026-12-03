"""SQLAlchemy 2.x ORM models for Phase 6 generated allocation outputs."""

from __future__ import annotations

import datetime as dt
from typing import Any

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Engine,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class AllocationBase(DeclarativeBase):
    """Separate DeclarativeBase for Phase 6 allocation outputs (keeps institutional 14-table Base intact)."""

    def to_dict(self) -> dict[str, Any]:
        return {
            column.name: getattr(self, column.name)
            for column in self.__table__.columns
        }


class AllocationRun(AllocationBase):
    """Metadata header for a persisted Phase 6 resource-allocation run."""

    __tablename__ = "allocation_runs"

    run_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    dataset_tag: Mapped[str] = mapped_column(String(64), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    is_successful: Mapped[bool] = mapped_column(Boolean, nullable=False)
    is_partial: Mapped[bool] = mapped_column(Boolean, nullable=False)
    timetable_status: Mapped[str] = mapped_column(String(32), nullable=False)
    total_registrations: Mapped[int] = mapped_column(Integer, nullable=False)
    total_active_rooms: Mapped[int] = mapped_column(Integer, nullable=False)
    total_seats_assigned: Mapped[int] = mapped_column(Integer, nullable=False)
    total_regular_faculty: Mapped[int] = mapped_column(Integer, nullable=False)
    total_reserve_faculty: Mapped[int] = mapped_column(Integer, nullable=False)
    total_sick_room_faculty: Mapped[int] = mapped_column(Integer, nullable=False)
    total_tas: Mapped[int] = mapped_column(Integer, nullable=False)
    summary_json: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[dt.datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: dt.datetime.now(dt.timezone.utc),
        nullable=False,
    )

    exam_rooms: Mapped[list[ExamRoomAllocationRow]] = relationship(
        back_populates="run",
        cascade="all, delete-orphan",
    )
    student_seats: Mapped[list[StudentSeatAllocationRow]] = relationship(
        back_populates="run",
        cascade="all, delete-orphan",
    )
    staff_duties: Mapped[list[StaffDutyAllocationRow]] = relationship(
        back_populates="run",
        cascade="all, delete-orphan",
    )


class ExamRoomAllocationRow(AllocationBase):
    """Persisted exam-to-room summary row per allocation run."""

    __tablename__ = "allocation_exam_rooms"
    __table_args__ = (
        UniqueConstraint(
            "run_id",
            "slot_id",
            "room_id",
            "exam_id",
            name="uq_alloc_exam_room",
        ),
        Index("ix_alloc_exam_rooms_run_slot", "run_id", "slot_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[str] = mapped_column(
        ForeignKey("allocation_runs.run_id", ondelete="CASCADE"),
        nullable=False,
    )
    exam_id: Mapped[str] = mapped_column(String(64), nullable=False)
    room_id: Mapped[str] = mapped_column(String(32), nullable=False)
    exam_date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    slot_id: Mapped[str] = mapped_column(String(32), nullable=False)
    student_count: Mapped[int] = mapped_column(Integer, nullable=False)
    room_capacity: Mapped[int] = mapped_column(Integer, nullable=False)
    occupied_seat_count: Mapped[int] = mapped_column(Integer, nullable=False)
    department_count: Mapped[int] = mapped_column(Integer, nullable=False)
    utilization_ratio: Mapped[float] = mapped_column(Float, nullable=False)

    run: Mapped[AllocationRun] = relationship(back_populates="exam_rooms")


class StudentSeatAllocationRow(AllocationBase):
    """Persisted physical student seat assignment with composite seat uniqueness."""

    __tablename__ = "allocation_student_seats"
    __table_args__ = (
        UniqueConstraint(
            "run_id",
            "slot_id",
            "room_id",
            "seat_id",
            name="uq_alloc_slot_room_seat",
        ),
        UniqueConstraint(
            "run_id",
            "exam_id",
            "student_id",
            name="uq_alloc_exam_student",
        ),
        Index("ix_alloc_seats_run_slot_room", "run_id", "slot_id", "room_id"),
        Index("ix_alloc_seats_run_student", "run_id", "student_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[str] = mapped_column(
        ForeignKey("allocation_runs.run_id", ondelete="CASCADE"),
        nullable=False,
    )
    student_id: Mapped[str] = mapped_column(String(64), nullable=False)
    exam_id: Mapped[str] = mapped_column(String(64), nullable=False)
    room_id: Mapped[str] = mapped_column(String(32), nullable=False)
    seat_id: Mapped[str] = mapped_column(String(32), nullable=False)
    row: Mapped[int] = mapped_column(Integer, nullable=False)
    column: Mapped[int] = mapped_column(Integer, nullable=False)
    department: Mapped[str] = mapped_column(String(32), nullable=False)
    semester: Mapped[int] = mapped_column(Integer, nullable=False)
    exam_date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    slot_id: Mapped[str] = mapped_column(String(32), nullable=False)

    run: Mapped[AllocationRun] = relationship(back_populates="student_seats")


class StaffDutyAllocationRow(AllocationBase):
    """Persisted regular faculty, reserve faculty, sick-room faculty, and TA assignments."""

    __tablename__ = "allocation_staff_duties"
    __table_args__ = (
        UniqueConstraint(
            "run_id",
            "slot_id",
            "person_id",
            name="uq_alloc_staff_slot_person",
        ),
        Index("ix_alloc_staff_run_role", "run_id", "staff_role"),
        Index("ix_alloc_staff_run_person", "run_id", "person_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[str] = mapped_column(
        ForeignKey("allocation_runs.run_id", ondelete="CASCADE"),
        nullable=False,
    )
    staff_role: Mapped[str] = mapped_column(String(32), nullable=False)
    person_id: Mapped[str] = mapped_column(String(64), nullable=False)
    designation: Mapped[str] = mapped_column(String(64), nullable=False)
    room_id: Mapped[str] = mapped_column(String(32), nullable=False)
    exam_id: Mapped[str] = mapped_column(String(64), nullable=False)
    exam_ids_csv: Mapped[str] = mapped_column(Text, nullable=False)
    exam_date: Mapped[dt.date] = mapped_column(Date, nullable=False)
    slot_id: Mapped[str] = mapped_column(String(32), nullable=False)
    duty_type: Mapped[str] = mapped_column(String(64), nullable=False)
    reserve_base_room_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    reserve_category: Mapped[str | None] = mapped_column(String(64), nullable=True)
    workload_total: Mapped[int | None] = mapped_column(Integer, nullable=True)

    run: Mapped[AllocationRun] = relationship(back_populates="staff_duties")


def init_allocation_db(engine: Engine) -> None:
    """Create Phase 6 allocation output tables if they do not exist."""
    AllocationBase.metadata.create_all(bind=engine)
