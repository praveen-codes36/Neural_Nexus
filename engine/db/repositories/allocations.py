"""Transactional repository for Phase 6 generated allocation persistence."""

from __future__ import annotations

import json
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from engine.allocation.models import AllocationResult
from engine.db.allocation_models import (
    AllocationRun,
    ExamRoomAllocationRow,
    StaffDutyAllocationRow,
    StudentSeatAllocationRow,
    init_allocation_db,
)


class AllocationRepository:
    """Transactional CRUD and query operations for Phase 6 allocation outputs."""

    def __init__(self, session: Session) -> None:
        self.session = session

    def ensure_tables(self) -> None:
        """Create allocation output tables on the bound engine if missing."""
        bind = self.session.get_bind()
        init_allocation_db(bind)

    def save_allocation_result(
        self,
        result: AllocationResult,
        *,
        run_id: str | None = None,
        dataset_tag: str = "default",
        replace_existing: bool = False,
    ) -> AllocationRun:
        """Persist a complete AllocationResult atomically with explicit replacement semantics."""
        self.ensure_tables()
        resolved_run_id = run_id or f"alloc_{uuid.uuid4().hex[:12]}"

        existing = self.session.get(AllocationRun, resolved_run_id)
        if existing is not None:
            if not replace_existing:
                raise ValueError(
                    f"AllocationRun '{resolved_run_id}' already exists; pass replace_existing=True to overwrite."
                )
            self.session.delete(existing)
            self.session.flush()

        summary_payload = {
            "diagnostics": result.diagnostics.to_dict(),
            "utilization_stats": result.utilization_stats.to_dict(),
            "workload_stats": result.workload_stats.to_dict(),
            "validation": result.validation.to_dict(),
            "shortage_findings": [f.to_dict() for f in result.shortage_findings],
            "metadata": result.metadata,
        }

        run_row = AllocationRun(
            run_id=resolved_run_id,
            dataset_tag=dataset_tag,
            status=result.status.value,
            is_successful=result.is_successful,
            is_partial=result.is_partial,
            timetable_status=result.timetable_status,
            total_registrations=result.validation.total_registrations_seated,
            total_active_rooms=result.utilization_stats.active_regular_room_slots,
            total_seats_assigned=len(result.student_seat_assignments),
            total_regular_faculty=len(result.regular_faculty_roster),
            total_reserve_faculty=len(result.reserve_faculty_roster),
            total_sick_room_faculty=len(result.sick_room_roster),
            total_tas=len(result.ta_roster),
            summary_json=json.dumps(summary_payload),
        )
        self.session.add(run_row)
        self.session.flush()

        exam_room_rows = [
            ExamRoomAllocationRow(
                run_id=resolved_run_id,
                exam_id=er.exam_id,
                room_id=er.room_id,
                exam_date=er.date,
                slot_id=er.slot_id,
                student_count=er.student_count,
                room_capacity=er.room_capacity,
                occupied_seat_count=er.occupied_seat_count,
                department_count=er.department_count,
                utilization_ratio=er.utilization_ratio,
            )
            for er in result.exam_room_allocations
        ]
        seat_rows = [
            StudentSeatAllocationRow(
                run_id=resolved_run_id,
                student_id=sa.student_id,
                exam_id=sa.exam_id,
                room_id=sa.room_id,
                seat_id=sa.seat_id,
                row=sa.row,
                column=sa.column,
                department=sa.department,
                semester=sa.semester,
                exam_date=sa.date,
                slot_id=sa.slot_id,
            )
            for sa in result.student_seat_assignments
        ]

        staff_rows: list[StaffDutyAllocationRow] = []
        for f in result.regular_faculty_roster:
            staff_rows.append(
                StaffDutyAllocationRow(
                    run_id=resolved_run_id,
                    staff_role="regular_faculty",
                    person_id=f.person_id,
                    designation=f.designation,
                    room_id=f.room_id,
                    exam_id=f.exam_id,
                    exam_ids_csv=";".join(f.exam_ids),
                    exam_date=f.date,
                    slot_id=f.slot_id,
                    duty_type=f.duty_type,
                )
            )
        for r in result.reserve_faculty_roster:
            staff_rows.append(
                StaffDutyAllocationRow(
                    run_id=resolved_run_id,
                    staff_role="reserve_faculty",
                    person_id=r.person_id,
                    designation=r.designation,
                    room_id=r.reserve_base_room_id,
                    exam_id="",
                    exam_ids_csv="",
                    exam_date=r.date,
                    slot_id=r.slot_id,
                    duty_type=r.duty_type,
                    reserve_base_room_id=r.reserve_base_room_id,
                    reserve_category=r.reserve_category,
                )
            )
        for s in result.sick_room_roster:
            staff_rows.append(
                StaffDutyAllocationRow(
                    run_id=resolved_run_id,
                    staff_role="sick_room_faculty",
                    person_id=s.person_id,
                    designation=s.designation,
                    room_id=s.sick_room_id,
                    exam_id="",
                    exam_ids_csv="",
                    exam_date=s.date,
                    slot_id=s.slot_id,
                    duty_type=s.duty_type,
                )
            )
        for t in result.ta_roster:
            staff_rows.append(
                StaffDutyAllocationRow(
                    run_id=resolved_run_id,
                    staff_role="ta",
                    person_id=t.person_id,
                    designation="TA",
                    room_id=t.room_id,
                    exam_id=t.exam_id,
                    exam_ids_csv=";".join(t.exam_ids),
                    exam_date=t.date,
                    slot_id=t.slot_id,
                    duty_type="ta_duty",
                    workload_total=t.workload_total,
                )
            )

        self.session.add_all(exam_room_rows)
        self.session.add_all(seat_rows)
        self.session.add_all(staff_rows)
        self.session.flush()
        return run_row

    def get_run(self, run_id: str) -> AllocationRun | None:
        return self.session.get(AllocationRun, run_id)

    def list_runs(self) -> list[AllocationRun]:
        stmt = select(AllocationRun).order_by(AllocationRun.created_at.desc())
        return list(self.session.scalars(stmt))

    def delete_run(self, run_id: str) -> bool:
        row = self.session.get(AllocationRun, run_id)
        if row is None:
            return False
        self.session.delete(row)
        self.session.flush()
        return True

    def list_exam_room_allocations(
        self,
        run_id: str,
        *,
        slot_id: str | None = None,
        exam_id: str | None = None,
    ) -> list[ExamRoomAllocationRow]:
        stmt = select(ExamRoomAllocationRow).where(ExamRoomAllocationRow.run_id == run_id)
        if slot_id is not None:
            stmt = stmt.where(ExamRoomAllocationRow.slot_id == slot_id)
        if exam_id is not None:
            stmt = stmt.where(ExamRoomAllocationRow.exam_id == exam_id)
        stmt = stmt.order_by(
            ExamRoomAllocationRow.exam_date,
            ExamRoomAllocationRow.slot_id,
            ExamRoomAllocationRow.room_id,
            ExamRoomAllocationRow.exam_id,
        )
        return list(self.session.scalars(stmt))

    def list_student_seats(
        self,
        run_id: str,
        *,
        room_id: str | None = None,
        slot_id: str | None = None,
        student_id: str | None = None,
    ) -> list[StudentSeatAllocationRow]:
        stmt = select(StudentSeatAllocationRow).where(StudentSeatAllocationRow.run_id == run_id)
        if room_id is not None:
            stmt = stmt.where(StudentSeatAllocationRow.room_id == room_id)
        if slot_id is not None:
            stmt = stmt.where(StudentSeatAllocationRow.slot_id == slot_id)
        if student_id is not None:
            stmt = stmt.where(StudentSeatAllocationRow.student_id == student_id)
        stmt = stmt.order_by(
            StudentSeatAllocationRow.slot_id,
            StudentSeatAllocationRow.room_id,
            StudentSeatAllocationRow.row,
            StudentSeatAllocationRow.column,
            StudentSeatAllocationRow.student_id,
        )
        return list(self.session.scalars(stmt))

    def list_staff_duties(
        self,
        run_id: str,
        *,
        staff_role: str | None = None,
        slot_id: str | None = None,
        person_id: str | None = None,
    ) -> list[StaffDutyAllocationRow]:
        stmt = select(StaffDutyAllocationRow).where(StaffDutyAllocationRow.run_id == run_id)
        if staff_role is not None:
            stmt = stmt.where(StaffDutyAllocationRow.staff_role == staff_role)
        if slot_id is not None:
            stmt = stmt.where(StaffDutyAllocationRow.slot_id == slot_id)
        if person_id is not None:
            stmt = stmt.where(StaffDutyAllocationRow.person_id == person_id)
        stmt = stmt.order_by(
            StaffDutyAllocationRow.slot_id,
            StaffDutyAllocationRow.staff_role,
            StaffDutyAllocationRow.person_id,
        )
        return list(self.session.scalars(stmt))
