"""Phase 4 orchestration: build solver-independent OptimizationProblem from Phase 3 DB."""

from __future__ import annotations

from collections.abc import Sequence
import datetime as dt
from typing import Any

from sqlalchemy import Engine
from sqlalchemy.orm import Session

from engine.constraints.conflicts import build_conflict_model
from engine.constraints.domain import (
    ConstraintRegistry,
    EligibilityModel,
    OptimizationProblem,
    PersonnelSpec,
    RoomSpec,
    SeatSpec,
    SeatingModel,
    SlotSpec,
    StaffingModel,
    StudentSpec,
    SubjectSpec,
)
from engine.constraints.feasibility import run_feasibility_analysis
from engine.constraints.registry import build_constraint_registry
from engine.constraints.seating import build_seating_model, compute_room_required_tas
from engine.constraints.staffing import build_staffing_model
from engine.data.policy import PolicyConfig
from engine.db.database import create_session_factory, get_session_factory, session_scope
from engine.db.repositories import InstitutionalRepository


def _slot_duration_minutes(start_time: dt.time, end_time: dt.time) -> int:
    start_dt = dt.datetime.combine(dt.date(2000, 1, 1), start_time)
    end_dt = dt.datetime.combine(dt.date(2000, 1, 1), end_time)
    return int((end_dt - start_dt).total_seconds() // 60)


def build_eligibility_model(
    *,
    subjects: dict[str, SubjectSpec],
    slots: dict[str, SlotSpec],
    seating: SeatingModel,
    staffing: StaffingModel,
) -> EligibilityModel:
    """Derive cross-domain eligibility sets from normalized slots, rooms, and staff."""
    exam_eligible_slots = {
        eid: tuple(
            sid
            for sid, slot in slots.items()
            if slot.duration_minutes >= subj.duration_minutes
        )
        for eid, subj in subjects.items()
    }

    room_eligible_slots = dict(seating.room_to_available_slots)
    regular_set = set(seating.regular_room_ids)
    sick_set = set(seating.sick_room_ids)
    accessible_set = set(seating.accessible_room_ids)

    regular_room_eligible_slots = {
        rid: room_eligible_slots.get(rid, ()) for rid in seating.regular_room_ids
    }
    sick_room_eligible_slots = {
        rid: room_eligible_slots.get(rid, ()) for rid in seating.sick_room_ids
    }

    slot_available_regular_rooms = {
        sid: tuple(rid for rid in rids if rid in regular_set)
        for sid, rids in seating.slot_to_available_rooms.items()
    }
    slot_available_accessible_regular_rooms = {
        sid: tuple(rid for rid in rids if rid in regular_set and rid in accessible_set)
        for sid, rids in seating.slot_to_available_rooms.items()
    }
    slot_available_sick_rooms = {
        sid: tuple(rid for rid in rids if rid in sick_set)
        for sid, rids in seating.slot_to_available_rooms.items()
    }

    personnel_eligible_regular_slots: dict[str, tuple[str, ...]] = {}
    personnel_eligible_reserve_slots: dict[str, tuple[str, ...]] = {}
    personnel_eligible_sick_slots: dict[str, tuple[str, ...]] = {}

    for pid, spec in staffing.personnel_by_id.items():
        avail = staffing.personnel_available_slots.get(pid, ())
        if spec.is_teaching_assistant:
            personnel_eligible_regular_slots[pid] = avail
            personnel_eligible_reserve_slots[pid] = ()
            personnel_eligible_sick_slots[pid] = ()
            continue

        reg_eligible = avail if (spec.regular_quota or 0) > 0 else ()
        if spec.requires_ground_floor:
            reg_eligible = tuple(
                sid for sid in reg_eligible if slot_available_accessible_regular_rooms.get(sid)
            )
            sick_eligible = tuple(
                sid
                for sid in (avail if (spec.regular_quota or 0) > 0 else ())
                if any(rid in accessible_set for rid in slot_available_sick_rooms.get(sid, ()))
            )
        else:
            sick_eligible = tuple(
                sid
                for sid in (avail if (spec.regular_quota or 0) > 0 else ())
                if slot_available_sick_rooms.get(sid)
            )

        res_eligible = avail if spec.reserve_quota > 0 else ()
        if spec.requires_ground_floor and staffing.reserve_base_room_id not in accessible_set:
            res_eligible = ()

        personnel_eligible_regular_slots[pid] = reg_eligible
        personnel_eligible_reserve_slots[pid] = res_eligible
        personnel_eligible_sick_slots[pid] = sick_eligible

    return EligibilityModel(
        exam_eligible_slots=exam_eligible_slots,
        room_eligible_slots=room_eligible_slots,
        regular_room_eligible_slots=regular_room_eligible_slots,
        sick_room_eligible_slots=sick_room_eligible_slots,
        student_eligible_regular_rooms=dict(seating.student_eligible_rooms),
        personnel_eligible_regular_slots=personnel_eligible_regular_slots,
        personnel_eligible_reserve_slots=personnel_eligible_reserve_slots,
        personnel_eligible_sick_slots=personnel_eligible_sick_slots,
        slot_available_regular_rooms=slot_available_regular_rooms,
        slot_available_accessible_regular_rooms=slot_available_accessible_regular_rooms,
        slot_available_sick_rooms=slot_available_sick_rooms,
    )


def prepare_constraints(policy: PolicyConfig) -> ConstraintRegistry:
    """Create the formal Phase 4 hard/soft constraint registry from ``policy``."""
    return build_constraint_registry(policy)


def _build_problem_from_session(
    session: Session,
    *,
    dataset_version: str = "db",
) -> OptimizationProblem:
    repo = InstitutionalRepository(session)

    policy = repo.get_policy_config()
    departments_orm = repo.list_departments()
    cohorts_orm = repo.list_cohorts()
    students_orm = repo.list_students()
    subjects_orm = repo.list_subjects()
    registrations_orm = repo.list_registrations()
    exam_days_orm = repo.list_exam_days()
    slots_orm = repo.list_slots()
    rooms_orm = repo.list_rooms()
    seats_orm = repo.list_seats()
    room_avail_orm = repo.list_room_availability()
    personnel_orm = repo.list_personnel()
    person_avail_orm = repo.list_personnel_availability()
    person_unavail_orm = repo.list_personnel_unavailability()

    departments = tuple(d.department for d in departments_orm)
    cohorts = tuple((c.department, c.semester) for c in cohorts_orm)

    students = {
        s.student_id: StudentSpec(
            student_id=s.student_id,
            department=s.department,
            semester=s.semester,
            requires_ground_floor=bool(s.requires_ground_floor),
        )
        for s in students_orm
    }
    subjects = {
        sub.exam_id: SubjectSpec(
            exam_id=sub.exam_id,
            department=sub.department,
            semester=sub.semester,
            subject_name=sub.subject_name,
            duration_minutes=int(sub.duration_minutes),
        )
        for sub in subjects_orm
    }
    registrations = tuple((r.student_id, r.exam_id) for r in registrations_orm)

    calendar_days = {ed.date: bool(ed.is_exam_day) for ed in exam_days_orm}
    active_dates = {d for d, is_active in calendar_days.items() if is_active}
    exam_days = tuple(sorted(active_dates))

    # Only slots on active exam days are valid scheduling slots.
    valid_slots = {
        sl.slot_id: SlotSpec(
            slot_id=sl.slot_id,
            date=sl.date,
            start_time=sl.start_time,
            end_time=sl.end_time,
            duration_minutes=_slot_duration_minutes(sl.start_time, sl.end_time),
        )
        for sl in slots_orm
        if sl.date in active_dates
    }

    room_specs = [
        RoomSpec(
            room_id=r.room_id,
            building=r.building,
            floor=int(r.floor),
            exam_capacity=int(r.exam_capacity),
            rows=int(r.rows),
            columns=int(r.columns),
            accessible=bool(r.accessible),
            room_type=r.room_type,
            policy_required_tas=compute_room_required_tas(
                int(r.exam_capacity), r.room_type, policy
            ),
            recorded_required_tas=int(r.required_tas),
        )
        for r in rooms_orm
    ]
    seat_specs = [
        SeatSpec(
            room_id=st.room_id,
            seat_id=st.seat_id,
            row=int(st.row),
            column=int(st.column),
        )
        for st in seats_orm
    ]
    room_avail_rows = [
        (ra.room_id, ra.slot_id, bool(ra.available)) for ra in room_avail_orm
    ]

    personnel_specs = [
        PersonnelSpec(
            person_id=p.person_id,
            designation=p.designation,
            department=p.department,
            requires_ground_floor=bool(p.requires_ground_floor),
            regular_quota=p.regular_quota,
            reserve_quota=int(p.reserve_quota),
            is_teaching_assistant=(p.designation.strip().lower() == "teaching assistant"),
        )
        for p in personnel_orm
    ]
    person_avail_rows = [
        (pa.person_id, pa.slot_id, bool(pa.available)) for pa in person_avail_orm
    ]
    person_unavail_rows = [
        (pu.person_id, pu.start_date, pu.end_date, pu.scope)
        for pu in person_unavail_orm
    ]

    conflicts = build_conflict_model(students, subjects, registrations)
    seating = build_seating_model(
        room_specs,
        seat_specs,
        room_avail_rows,
        valid_slots,
        students,
        policy,
    )
    staffing = build_staffing_model(
        personnel_specs,
        person_avail_rows,
        person_unavail_rows,
        valid_slots,
        policy,
    )
    eligibility = build_eligibility_model(
        subjects=subjects,
        slots=valid_slots,
        seating=seating,
        staffing=staffing,
    )
    constraints = prepare_constraints(policy)
    feasibility = run_feasibility_analysis(
        students=students,
        subjects=subjects,
        registrations=registrations,
        slots=valid_slots,
        conflicts=conflicts,
        seating=seating,
        staffing=staffing,
        eligibility=eligibility,
    )

    metadata: dict[str, Any] = {
        "phase": "phase_4_constraint_preparation",
        "source": "phase_3_database",
        "dataset_version": dataset_version,
        "exam_start_date": policy.value("exam_start_date").isoformat(),
        "exam_calendar_days": int(policy.value("exam_calendar_days")),
    }

    return OptimizationProblem(
        students=students,
        departments=departments,
        cohorts=cohorts,
        subjects=subjects,
        registrations=registrations,
        calendar_days=calendar_days,
        exam_days=exam_days,
        slots=valid_slots,
        policy=policy,
        conflicts=conflicts,
        seating=seating,
        staffing=staffing,
        eligibility=eligibility,
        constraints=constraints,
        feasibility=feasibility,
        metadata=metadata,
    )


def build_optimization_problem(
    *,
    session: Session | None = None,
    database_url: str | None = None,
    engine: Engine | None = None,
    dataset_version: str = "db",
) -> OptimizationProblem:
    """Load persisted Phase 3 data and construct a solver-independent OptimizationProblem.

    Uses ``session`` directly when provided, or opens and closes a dedicated
    read session via ``engine`` / ``database_url``.
    """
    if session is not None:
        return _build_problem_from_session(session, dataset_version=dataset_version)

    factory = (
        create_session_factory(engine)
        if engine is not None
        else get_session_factory(database_url)
    )
    with session_scope(factory) as db_session:
        return _build_problem_from_session(db_session, dataset_version=dataset_version)
