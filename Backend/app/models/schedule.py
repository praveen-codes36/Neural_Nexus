from datetime import datetime
from enum import StrEnum

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class RunStatus(StrEnum):
    QUEUED = "QUEUED"
    RUNNING = "RUNNING"
    SUCCEEDED = "SUCCEEDED"
    INFEASIBLE = "INFEASIBLE"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


class VersionStatus(StrEnum):
    DRAFT = "DRAFT"
    VALIDATED = "VALIDATED"
    PUBLISHED = "PUBLISHED"
    ARCHIVED = "ARCHIVED"


class ValidationStatus(StrEnum):
    PENDING = "PENDING"
    VALID = "VALID"
    INVALID = "INVALID"


class ScheduleRun(Base, TimestampMixin):
    __tablename__ = "schedule_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    semester_id: Mapped[int] = mapped_column(
        ForeignKey("semesters.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    initiated_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    run_mode: Mapped[str] = mapped_column(String(20), default="FULL", nullable=False)
    parent_version_id: Mapped[int | None] = mapped_column(
        ForeignKey("schedule_versions.id", ondelete="SET NULL"), nullable=True
    )
    random_seed: Mapped[int] = mapped_column(Integer, nullable=False)
    repair_config_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), default=RunStatus.QUEUED.value, nullable=False, index=True
    )
    current_stage: Mapped[str] = mapped_column(String(50), default="QUEUED", nullable=False)
    dataset_checksum: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    policy_snapshot_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    stage_timings_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    infeasibility_findings_json: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    worker_lease_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    worker_attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    dispatch_requested_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class ScheduleVersion(Base, TimestampMixin):
    __tablename__ = "schedule_versions"
    __table_args__ = (
        UniqueConstraint("semester_id", "version_number", name="semester_version_number"),
        CheckConstraint(
            "status != 'PUBLISHED' OR validation_status = 'VALID'",
            name="publish_requires_valid_schedule",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    semester_id: Mapped[int] = mapped_column(
        ForeignKey("semesters.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    run_id: Mapped[int] = mapped_column(
        ForeignKey("schedule_runs.id", ondelete="RESTRICT"), unique=True, nullable=False
    )
    parent_version_id: Mapped[int | None] = mapped_column(
        ForeignKey("schedule_versions.id", ondelete="SET NULL"), nullable=True
    )
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    run_mode: Mapped[str] = mapped_column(String(20), default="FULL", nullable=False)
    status: Mapped[str] = mapped_column(
        String(20), default=VersionStatus.DRAFT.value, nullable=False, index=True
    )
    is_locked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    validation_status: Mapped[str] = mapped_column(
        String(20), default=ValidationStatus.PENDING.value, nullable=False
    )
    validation_report_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    policy_snapshot_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    room_layout_snapshot_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    dataset_checksum: Mapped[str] = mapped_column(String(128), nullable=False)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    published_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )


class ScheduleValidationAttempt(Base, TimestampMixin):
    __tablename__ = "schedule_validation_attempts"
    __table_args__ = (
        Index(
            "ix_schedule_validation_attempts_version_created",
            "schedule_version_id",
            "created_at",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    schedule_version_id: Mapped[int] = mapped_column(
        ForeignKey("schedule_versions.id", ondelete="CASCADE"), nullable=False
    )
    validated_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    status: Mapped[str] = mapped_column(String(20), nullable=False)
    report_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)


class ExamAssignment(Base):
    __tablename__ = "exam_assignments"
    __table_args__ = (UniqueConstraint("version_id", "course_id", name="version_course"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    version_id: Mapped[int] = mapped_column(
        ForeignKey("schedule_versions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    exam_slot_id: Mapped[int] = mapped_column(
        ForeignKey("exam_slots.id", ondelete="RESTRICT"), nullable=False, index=True
    )


class RoomAssignment(Base):
    __tablename__ = "room_assignments"
    __table_args__ = (
        UniqueConstraint("version_id", "course_id", "room_id", name="version_course_room"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    version_id: Mapped[int] = mapped_column(
        ForeignKey("schedule_versions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    exam_slot_id: Mapped[int] = mapped_column(
        ForeignKey("exam_slots.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    room_id: Mapped[int] = mapped_column(
        ForeignKey("rooms.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    allocated_count: Mapped[int] = mapped_column(Integer, nullable=False)


class SeatAssignment(Base):
    __tablename__ = "seat_assignments"
    __table_args__ = (
        UniqueConstraint("version_id", "student_id", "course_id", name="version_student_course"),
        UniqueConstraint(
            "version_id", "exam_slot_id", "room_id", "seat_row", "seat_col", name="version_seat"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    version_id: Mapped[int] = mapped_column(
        ForeignKey("schedule_versions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    student_id: Mapped[int] = mapped_column(
        ForeignKey("students.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    department_id: Mapped[int] = mapped_column(
        ForeignKey("departments.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    exam_slot_id: Mapped[int] = mapped_column(
        ForeignKey("exam_slots.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    room_id: Mapped[int] = mapped_column(
        ForeignKey("rooms.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    seat_row: Mapped[int] = mapped_column(Integer, nullable=False)
    seat_col: Mapped[int] = mapped_column(Integer, nullable=False)
    is_sick_room_seat: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class FacultyAssignment(Base):
    __tablename__ = "faculty_assignments"
    __table_args__ = (
        UniqueConstraint("version_id", "exam_slot_id", "faculty_id", name="version_slot_faculty"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    version_id: Mapped[int] = mapped_column(
        ForeignKey("schedule_versions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    faculty_id: Mapped[int] = mapped_column(
        ForeignKey("faculty_profiles.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    exam_slot_id: Mapped[int] = mapped_column(
        ForeignKey("exam_slots.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    room_id: Mapped[int | None] = mapped_column(
        ForeignKey("rooms.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    is_reserve: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class TAAssignment(Base):
    __tablename__ = "ta_assignments"
    __table_args__ = (
        UniqueConstraint("version_id", "exam_slot_id", "ta_id", name="version_slot_ta"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    version_id: Mapped[int] = mapped_column(
        ForeignKey("schedule_versions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    ta_id: Mapped[int] = mapped_column(
        ForeignKey("ta_profiles.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    exam_slot_id: Mapped[int] = mapped_column(
        ForeignKey("exam_slots.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    room_id: Mapped[int] = mapped_column(
        ForeignKey("rooms.id", ondelete="RESTRICT"), nullable=False, index=True
    )


class ScheduleDiff(Base, TimestampMixin):
    __tablename__ = "schedule_diffs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    base_version_id: Mapped[int] = mapped_column(
        ForeignKey("schedule_versions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    target_version_id: Mapped[int] = mapped_column(
        ForeignKey("schedule_versions.id", ondelete="CASCADE"), nullable=False, index=True
    )
    diff_json: Mapped[dict] = mapped_column(JSON, nullable=False)


class SSETicket(Base, TimestampMixin):
    __tablename__ = "sse_tickets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    run_id: Mapped[int] = mapped_column(
        ForeignKey("schedule_runs.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    ticket_hash: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
