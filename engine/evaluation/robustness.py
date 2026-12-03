"""Controlled stress & infeasibility scenario helpers reusing Phase 4-6 models."""

from __future__ import annotations

from dataclasses import replace

from engine.constraints import (
    OptimizationProblem,
    PersonnelSpec,
    RoomSpec,
    SeatSpec,
    build_eligibility_model,
    build_seating_model,
    build_staffing_model,
    run_feasibility_analysis,
)


def perturb_problem(
    base_problem: OptimizationProblem,
    *,
    remove_regular_rooms: set[str] | None = None,
    make_accessible_rooms_upper_floor: bool = False,
    unavailable_faculty_ids: set[str] | None = None,
    remove_reserve_quotas: bool = False,
    remove_ta_count: int = 0,
    min_reserve_override: int | None = None,
) -> OptimizationProblem:
    """Create an isolated perturbed OptimizationProblem for Phase 7 robustness testing."""
    drop_rooms = remove_regular_rooms or set()
    rooms: list[RoomSpec] = []
    for rid, r in base_problem.seating.rooms_by_id.items():
        if rid in drop_rooms:
            continue
        if make_accessible_rooms_upper_floor and rid in base_problem.seating.regular_room_ids:
            rooms.append(replace(r, accessible=False, floor=2))
        else:
            rooms.append(r)

    kept_room_ids = {r.room_id for r in rooms}
    seats: list[SeatSpec] = [
        s for s in base_problem.seating.seats_by_key.values() if s.room_id in kept_room_ids
    ]

    room_avail = [
        (rid, sid, sid in base_problem.seating.room_to_available_slots.get(rid, ()))
        for rid in kept_room_ids
        for sid in base_problem.slots
    ]

    ta_keep = list(sorted(base_problem.staffing.teaching_assistant_ids))
    if remove_ta_count > 0:
        ta_keep = ta_keep[: max(0, len(ta_keep) - remove_ta_count)]
    ta_keep_set = set(ta_keep)

    block_fac = unavailable_faculty_ids or set()
    personnel: list[PersonnelSpec] = []
    for pid, p in base_problem.staffing.personnel_by_id.items():
        if p.is_teaching_assistant and pid not in ta_keep_set:
            continue
        if remove_reserve_quotas and not p.is_teaching_assistant:
            personnel.append(replace(p, reserve_quota=0))
        else:
            personnel.append(p)

    personnel_avail = [
        (
            p.person_id,
            sid,
            (False if p.person_id in block_fac else sid in base_problem.staffing.personnel_available_slots.get(p.person_id, ())),
        )
        for p in personnel
        for sid in base_problem.slots
    ]

    policy = base_problem.policy
    if min_reserve_override is not None:
        # Clone policy mapping with overridden min_reserve
        import pandas as pd
        from engine.data.policy import load_policy

        rows = [
            {
                "parameter": k,
                "value": str(min_reserve_override if k == "min_reserve_faculty_per_active_slot" else v),
            }
            for k, v in policy.raw_values.items()
        ]
        policy = load_policy(pd.DataFrame(rows))

    seating = build_seating_model(
        rooms,
        seats,
        room_avail,
        base_problem.slots,
        base_problem.students,
        policy,
    )
    staffing = build_staffing_model(
        personnel,
        personnel_avail,
        (),
        base_problem.slots,
        policy,
    )
    eligibility = build_eligibility_model(
        subjects=base_problem.subjects,
        slots=base_problem.slots,
        seating=seating,
        staffing=staffing,
    )
    feasibility = run_feasibility_analysis(
        students=base_problem.students,
        subjects=base_problem.subjects,
        registrations=base_problem.registrations,
        slots=base_problem.slots,
        conflicts=base_problem.conflicts,
        seating=seating,
        staffing=staffing,
        eligibility=eligibility,
    )
    return replace(
        base_problem,
        policy=policy,
        seating=seating,
        staffing=staffing,
        eligibility=eligibility,
        feasibility=feasibility,
        metadata={**base_problem.metadata, "perturbed": True},
    )
