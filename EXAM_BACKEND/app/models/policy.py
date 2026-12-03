from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin


class PolicyConfig(Base, TimestampMixin):
    __tablename__ = "policy_configs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    semester_id: Mapped[int] = mapped_column(
        ForeignKey("semesters.id", ondelete="CASCADE"), unique=True, nullable=False
    )

    # Scheduling & Solver Policies
    max_exams_per_student_per_day: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    min_prep_gap_slots: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    enforce_prep_gap_hard: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    min_departments_per_room: Mapped[int] = mapped_column(Integer, default=2, nullable=False)

    # Faculty & TA Policies
    faculty_min_duties: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    faculty_max_duties: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    forbid_own_course_invigilation: Mapped[bool] = mapped_column(
        Boolean, default=True, nullable=False
    )
    reserve_faculty_per_slot: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    ta_students_per_ta: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    ta_min_per_room: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    ta_max_duties: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    ta_workload_balance_tolerance: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    sick_room_faculty_required: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    sick_room_ta_required: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    # Accessibility & Time Windows
    pwd_require_ground_floor: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    seating_window_start: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    seating_window_end: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    lock_window_start: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    # Visibility & Verification Policies
    public_lookup_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    student_verification_mode: Mapped[str] = mapped_column(
        String(40), default="ROLL_AND_DOB", nullable=False
    )
    solver_time_limit_seconds: Mapped[float] = mapped_column(Float, default=30.0, nullable=False)
    extra_policies: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)


class PolicyRevision(Base, TimestampMixin):
    __tablename__ = "policy_revisions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    policy_config_id: Mapped[int] = mapped_column(
        ForeignKey("policy_configs.id", ondelete="CASCADE"), nullable=False, index=True
    )
    changed_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    snapshot_json: Mapped[dict] = mapped_column(JSON, nullable=False)
