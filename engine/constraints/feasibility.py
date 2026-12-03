"""Preliminary cross-domain feasibility and resource shortage analysis."""

from __future__ import annotations

import math
from typing import Any

from engine.constraints.domain import (
    ConflictModel,
    EligibilityModel,
    FeasibilityFinding,
    FeasibilityReport,
    FeasibilityStatus,
    SeatingModel,
    SlotSpec,
    StaffingModel,
    StudentSpec,
    SubjectSpec,
)


def run_feasibility_analysis(
    *,
    students: dict[str, StudentSpec],
    subjects: dict[str, SubjectSpec],
    registrations: tuple[tuple[str, str], ...],
    slots: dict[str, SlotSpec],
    conflicts: ConflictModel,
    seating: SeatingModel,
    staffing: StaffingModel,
    eligibility: EligibilityModel,
) -> FeasibilityReport:
    """Assess resource sufficiency and surface definite or potential infeasibilities.

    Passing all preliminary aggregate checks never proves global feasibility;
    when no definite or potential infeasibility is detected, the report returns
    ``FEASIBILITY_NOT_PROVEN``.
    """
    findings: list[FeasibilityFinding] = []

    num_exams = len(subjects)
    num_slots = len(slots)
    total_registrations = len(registrations)

    # ------------------------------------------------------------------
    # A. Examination-slot feasibility
    # ------------------------------------------------------------------
    exams_no_slot = sorted(
        eid for eid, eslots in eligibility.exam_eligible_slots.items() if not eslots
    )
    if exams_no_slot:
        findings.append(
            FeasibilityFinding(
                finding_id="EXAM_NO_ELIGIBLE_SLOT",
                domain="examination_slots",
                status=FeasibilityStatus.DEFINITE_INFEASIBILITY,
                summary=f"{len(exams_no_slot)} examination(s) have zero eligible slots.",
                details={"exam_ids": exams_no_slot[:20]},
            )
        )

    max_exams_per_student = max(
        (len(ex) for ex in conflicts.student_to_exams.values()),
        default=0,
    )
    overloaded_students = sorted(
        sid
        for sid, ex in conflicts.student_to_exams.items()
        if len(ex) > len({s for e in ex for s in eligibility.exam_eligible_slots.get(e, ())})
    )
    if overloaded_students:
        findings.append(
            FeasibilityFinding(
                finding_id="STUDENT_SLOT_PIGEONHOLE_CONFLICT",
                domain="examination_slots",
                status=FeasibilityStatus.DEFINITE_INFEASIBILITY,
                summary=(
                    f"{len(overloaded_students)} student(s) have more registered exams "
                    "than distinct eligible slots available for those exams."
                ),
                details={"student_ids": overloaded_students[:20]},
            )
        )

    if num_exams > 0 and num_slots == 0:
        findings.append(
            FeasibilityFinding(
                finding_id="NO_VALID_SLOTS",
                domain="examination_slots",
                status=FeasibilityStatus.DEFINITE_INFEASIBILITY,
                summary="There are examinations to schedule but zero valid examination slots.",
                details={"num_exams": num_exams},
            )
        )

    # ------------------------------------------------------------------
    # B. Room capacity & availability feasibility
    # ------------------------------------------------------------------
    zero_seat_regular = [
        rid
        for rid in seating.regular_room_ids
        if seating.rooms_by_id[rid].exam_capacity <= 0
        or len(seating.room_seats.get(rid, ())) == 0
    ]
    if zero_seat_regular:
        findings.append(
            FeasibilityFinding(
                finding_id="ZERO_SEAT_REGULAR_ROOMS",
                domain="rooms",
                status=FeasibilityStatus.WARNING,
                summary=f"{len(zero_seat_regular)} regular room(s) have zero usable seats.",
                details={"room_ids": zero_seat_regular},
            )
        )

    unusable_all_window = [
        rid
        for rid in seating.regular_room_ids
        if not eligibility.room_eligible_slots.get(rid)
    ]
    if unusable_all_window:
        findings.append(
            FeasibilityFinding(
                finding_id="ROOMS_UNAVAILABLE_ENTIRE_WINDOW",
                domain="rooms",
                status=FeasibilityStatus.WARNING,
                summary=f"{len(unusable_all_window)} regular room(s) are unavailable across all slots.",
                details={"room_ids": unusable_all_window},
            )
        )

    slot_regular_capacity = {
        sid: sum(
            min(
                seating.rooms_by_id[rid].exam_capacity,
                len(seating.room_seats.get(rid, ())),
            )
            for rid in eligibility.slot_available_regular_rooms.get(sid, ())
        )
        for sid in slots
    }
    total_available_regular_seat_slots = sum(slot_regular_capacity.values())

    if total_available_regular_seat_slots < total_registrations:
        findings.append(
            FeasibilityFinding(
                finding_id="INSUFFICIENT_TOTAL_ROOM_CAPACITY",
                domain="rooms",
                status=FeasibilityStatus.DEFINITE_INFEASIBILITY,
                summary=(
                    f"Total available regular seat-slots ({total_available_regular_seat_slots}) "
                    f"is less than total student exam sittings ({total_registrations})."
                ),
                details={
                    "total_available_regular_seat_slots": total_available_regular_seat_slots,
                    "total_registrations": total_registrations,
                },
            )
        )

    # Check if every slot has zero regular capacity
    if total_registrations > 0 and all(cap == 0 for cap in slot_regular_capacity.values()):
        findings.append(
            FeasibilityFinding(
                finding_id="NO_AVAILABLE_REGULAR_ROOMS_IN_ANY_SLOT",
                domain="rooms",
                status=FeasibilityStatus.DEFINITE_INFEASIBILITY,
                summary="No regular classroom is available in any examination slot.",
            )
        )

    # ------------------------------------------------------------------
    # C. Faculty quota, availability & reserve/sick-room feasibility
    # ------------------------------------------------------------------
    total_regular_quota = sum(
        q for q in staffing.regular_quotas.values() if q is not None
    )
    total_reserve_quota = sum(staffing.reserve_quotas.values())

    no_avail_faculty = [
        fid
        for fid in staffing.faculty_ids
        if not staffing.personnel_available_slots.get(fid)
    ]
    insufficient_personal_slots: list[dict[str, Any]] = []
    for fid in staffing.faculty_ids:
        req_total = (staffing.regular_quotas[fid] or 0) + staffing.reserve_quotas[fid]
        avail_count = len(staffing.personnel_available_slots.get(fid, ()))
        if avail_count < req_total:
            insufficient_personal_slots.append(
                {
                    "person_id": fid,
                    "required_total_duties": req_total,
                    "available_slots": avail_count,
                }
            )

    if insufficient_personal_slots:
        findings.append(
            FeasibilityFinding(
                finding_id="FACULTY_INSUFFICIENT_AVAILABLE_SLOTS",
                domain="faculty",
                status=FeasibilityStatus.DEFINITE_INFEASIBILITY,
                summary=(
                    f"{len(insufficient_personal_slots)} faculty member(s) have fewer "
                    "available slots than their combined regular + reserve duty quota."
                ),
                details={"affected_faculty": insufficient_personal_slots},
            )
        )
    elif no_avail_faculty:
        findings.append(
            FeasibilityFinding(
                finding_id="FACULTY_ZERO_AVAILABLE_SLOTS",
                domain="faculty",
                status=FeasibilityStatus.WARNING,
                summary=f"{len(no_avail_faculty)} faculty member(s) have zero available slots.",
                details={"person_ids": no_avail_faculty},
            )
        )

    if not staffing.availability_consistency_passed:
        findings.append(
            FeasibilityFinding(
                finding_id="AVAILABILITY_UNAVAILABILITY_MISMATCH",
                domain="faculty",
                status=FeasibilityStatus.WARNING,
                summary=(
                    f"{staffing.availability_consistency_mismatches} discrepancy(ies) detected "
                    "between personnel_availability and personnel_unavailability."
                ),
                details={"mismatch_count": staffing.availability_consistency_mismatches},
            )
        )

    # Lower bound on regular room-slot activations needed to seat all registrations
    sorted_room_caps = sorted(
        (
            min(
                seating.rooms_by_id[rid].exam_capacity,
                len(seating.room_seats.get(rid, ())),
            )
            for rid in seating.regular_room_ids
            for _ in eligibility.room_eligible_slots.get(rid, ())
        ),
        reverse=True,
    )
    min_regular_room_activations = 0
    cum_seats = 0
    for cap in sorted_room_caps:
        if cum_seats >= total_registrations:
            break
        cum_seats += cap
        min_regular_room_activations += 1

    min_regular_room_faculty = (
        min_regular_room_activations * staffing.faculty_per_regular_room
    )
    min_active_slots_for_exams = max_exams_per_student
    min_sick_faculty_for_min_slots = (
        min_active_slots_for_exams * staffing.faculty_per_sick_room
        if staffing.sick_room_duty_counts_as_regular
        else 0
    )

    if total_regular_quota < min_regular_room_faculty + min_sick_faculty_for_min_slots:
        findings.append(
            FeasibilityFinding(
                finding_id="FACULTY_REGULAR_QUOTA_BELOW_LOWER_BOUND",
                domain="faculty",
                status=FeasibilityStatus.DEFINITE_INFEASIBILITY,
                summary=(
                    f"Total regular faculty quota ({total_regular_quota}) is below the "
                    f"minimum duties needed ({min_regular_room_faculty + min_sick_faculty_for_min_slots})."
                ),
                details={
                    "total_regular_quota": total_regular_quota,
                    "min_regular_room_faculty": min_regular_room_faculty,
                    "min_sick_room_faculty": min_sick_faculty_for_min_slots,
                },
            )
        )

    # Reserve quota absorbability across available slots
    max_absorbable_reserve = num_slots * staffing.max_reserve_faculty_per_active_slot
    if total_reserve_quota > max_absorbable_reserve:
        findings.append(
            FeasibilityFinding(
                finding_id="RESERVE_QUOTA_EXCEEDS_MAX_SLOT_CAPACITY",
                domain="faculty",
                status=FeasibilityStatus.DEFINITE_INFEASIBILITY,
                summary=(
                    f"Total reserve quota ({total_reserve_quota}) exceeds maximum absorbable "
                    f"reserve duties ({max_absorbable_reserve}) across {num_slots} slots."
                ),
                details={
                    "total_reserve_quota": total_reserve_quota,
                    "max_absorbable_reserve": max_absorbable_reserve,
                },
            )
        )

    min_active_slots_for_reserve = (
        math.ceil(total_reserve_quota / staffing.max_reserve_faculty_per_active_slot)
        if staffing.max_reserve_faculty_per_active_slot > 0 and total_reserve_quota > 0
        else 0
    )

    total_available_regular_room_slots = sum(
        len(eligibility.slot_available_regular_rooms.get(sid, ())) for sid in slots
    )
    max_sick_duties_all_slots = (
        num_slots * staffing.faculty_per_sick_room
        if staffing.sick_room_duty_counts_as_regular
        else 0
    )
    if (
        total_regular_quota
        < total_available_regular_room_slots * staffing.faculty_per_regular_room
        + max_sick_duties_all_slots
    ):
        findings.append(
            FeasibilityFinding(
                finding_id="TIGHT_REGULAR_FACULTY_BUDGET",
                domain="faculty",
                status=FeasibilityStatus.WARNING,
                summary=(
                    f"Total faculty regular quota ({total_regular_quota}) is less than "
                    f"all available regular room-slots ({total_available_regular_room_slots}) "
                    f"plus sick-room coverage ({max_sick_duties_all_slots}); not all "
                    "available classrooms can be activated simultaneously."
                ),
                details={
                    "total_regular_quota": total_regular_quota,
                    "available_regular_room_slots": total_available_regular_room_slots,
                    "max_sick_duties_all_slots": max_sick_duties_all_slots,
                    "min_active_slots_required_for_reserve": min_active_slots_for_reserve,
                },
            )
        )

    # ------------------------------------------------------------------
    # D. TA staffing & workload equity feasibility
    # ------------------------------------------------------------------
    num_tas = len(staffing.teaching_assistant_ids)
    total_ta_available_slots = sum(
        len(staffing.personnel_available_slots.get(tid, ()))
        for tid in staffing.teaching_assistant_ids
    )
    # Minimum TA-slots required by choosing the most seat-efficient regular rooms
    room_slot_efficiency = sorted(
        (
            (
                min(
                    seating.rooms_by_id[rid].exam_capacity,
                    len(seating.room_seats.get(rid, ())),
                ),
                seating.room_required_tas[rid],
            )
            for rid in seating.regular_room_ids
            for _ in eligibility.room_eligible_slots.get(rid, ())
        ),
        key=lambda x: (x[0] / x[1] if x[1] > 0 else float("inf")),
        reverse=True,
    )
    min_ta_duties_lower_bound = 0
    seated = 0
    for cap, req_ta in room_slot_efficiency:
        if seated >= total_registrations:
            break
        seated += cap
        min_ta_duties_lower_bound += req_ta

    if total_ta_available_slots < min_ta_duties_lower_bound:
        findings.append(
            FeasibilityFinding(
                finding_id="INSUFFICIENT_TA_AVAILABILITY",
                domain="teaching_assistants",
                status=FeasibilityStatus.DEFINITE_INFEASIBILITY,
                summary=(
                    f"Total available TA slot opportunities ({total_ta_available_slots}) "
                    f"are below the minimum TA duties needed ({min_ta_duties_lower_bound})."
                ),
                details={
                    "total_ta_available_slots": total_ta_available_slots,
                    "min_ta_duties_lower_bound": min_ta_duties_lower_bound,
                },
            )
        )

    if num_tas > 0 and min_ta_duties_lower_bound > 0:
        min_avg_ta_duties = math.floor(min_ta_duties_lower_bound / num_tas)
        tas_below_fair_min = [
            tid
            for tid in staffing.teaching_assistant_ids
            if len(staffing.personnel_available_slots.get(tid, ()))
            < max(0, min_avg_ta_duties - staffing.ta_max_workload_difference)
        ]
        if tas_below_fair_min:
            findings.append(
                FeasibilityFinding(
                    finding_id="TA_WORKLOAD_EQUITY_RISK",
                    domain="teaching_assistants",
                    status=FeasibilityStatus.POTENTIAL_INFEASIBILITY,
                    summary=(
                        f"{len(tas_below_fair_min)} TA(s) have limited availability that "
                        "may conflict with the maximum TA workload difference policy."
                    ),
                    details={"ta_ids": tas_below_fair_min},
                )
            )
    elif num_tas == 0 and min_ta_duties_lower_bound > 0:
        findings.append(
            FeasibilityFinding(
                finding_id="NO_TEACHING_ASSISTANTS_AVAILABLE",
                domain="teaching_assistants",
                status=FeasibilityStatus.DEFINITE_INFEASIBILITY,
                summary="Regular rooms require Teaching Assistants, but zero TAs exist.",
            )
        )

    # ------------------------------------------------------------------
    # E. Accessibility feasibility
    # ------------------------------------------------------------------
    accessible_sittings = sum(
        1 for sid, _ in registrations if students[sid].requires_ground_floor
    )
    total_accessible_seat_slots = sum(
        min(
            seating.rooms_by_id[rid].exam_capacity,
            len(seating.room_seats.get(rid, ())),
        )
        for sid in slots
        for rid in eligibility.slot_available_accessible_regular_rooms.get(sid, ())
    )

    if accessible_sittings > total_accessible_seat_slots:
        findings.append(
            FeasibilityFinding(
                finding_id="INSUFFICIENT_ACCESSIBLE_SEAT_CAPACITY",
                domain="accessibility",
                status=FeasibilityStatus.DEFINITE_INFEASIBILITY,
                summary=(
                    f"Ground-floor student sittings ({accessible_sittings}) exceed total "
                    f"available accessible regular seat-slots ({total_accessible_seat_slots})."
                ),
                details={
                    "accessible_sittings": accessible_sittings,
                    "total_accessible_seat_slots": total_accessible_seat_slots,
                },
            )
        )

    # Check per-exam ground-floor demand vs max accessible slot capacity
    max_accessible_slot_cap = max(
        (
            sum(
                min(
                    seating.rooms_by_id[rid].exam_capacity,
                    len(seating.room_seats.get(rid, ())),
                )
                for rid in eligibility.slot_available_accessible_regular_rooms.get(sid, ())
            )
            for sid in slots
        ),
        default=0,
    )
    impossible_acc_exams = [
        eid
        for eid, st_set in conflicts.exam_to_students.items()
        if sum(1 for sid in st_set if students[sid].requires_ground_floor)
        > max(
            (
                sum(
                    min(
                        seating.rooms_by_id[rid].exam_capacity,
                        len(seating.room_seats.get(rid, ())),
                    )
                    for rid in eligibility.slot_available_accessible_regular_rooms.get(slot_id, ())
                )
                for slot_id in eligibility.exam_eligible_slots.get(eid, ())
            ),
            default=0,
        )
    ]
    if impossible_acc_exams:
        findings.append(
            FeasibilityFinding(
                finding_id="EXAM_ACCESSIBLE_DEMAND_EXCEEDS_SLOT_CAPACITY",
                domain="accessibility",
                status=FeasibilityStatus.DEFINITE_INFEASIBILITY,
                summary=(
                    f"{len(impossible_acc_exams)} exam(s) have more ground-floor students "
                    "than accessible capacity in any eligible slot."
                ),
                details={"exam_ids": impossible_acc_exams[:20]},
            )
        )

    # Ground-floor faculty check: must have enough slots with an accessible room available
    gf_faculty_shortages = []
    for pid in staffing.accessible_personnel_ids:
        spec = staffing.personnel_by_id[pid]
        if spec.is_teaching_assistant:
            continue
        req_duties = (spec.regular_quota or 0) + spec.reserve_quota
        eligible_gf_slots = [
            sid
            for sid in staffing.personnel_available_slots.get(pid, ())
            if eligibility.slot_available_accessible_regular_rooms.get(sid)
            or eligibility.slot_available_sick_rooms.get(sid)
        ]
        if len(eligible_gf_slots) < req_duties:
            gf_faculty_shortages.append(
                {
                    "person_id": pid,
                    "required_duties": req_duties,
                    "accessible_available_slots": len(eligible_gf_slots),
                }
            )
    if gf_faculty_shortages:
        findings.append(
            FeasibilityFinding(
                finding_id="GROUND_FLOOR_FACULTY_SHORTAGE",
                domain="accessibility",
                status=FeasibilityStatus.DEFINITE_INFEASIBILITY,
                summary="Ground-floor faculty lack sufficient accessible-room slots to satisfy quotas.",
                details={"shortages": gf_faculty_shortages},
            )
        )

    # ------------------------------------------------------------------
    # F. Sick-room feasibility
    # ------------------------------------------------------------------
    if not seating.sick_room_ids and staffing.faculty_per_sick_room > 0:
        findings.append(
            FeasibilityFinding(
                finding_id="NO_SICK_ROOM_CONFIGURED",
                domain="sick_room",
                status=FeasibilityStatus.DEFINITE_INFEASIBILITY,
                summary="Policy requires sick-room faculty coverage, but no sick room exists.",
            )
        )
    else:
        slots_with_sick_room = [
            sid
            for sid in slots
            if eligibility.slot_available_sick_rooms.get(sid)
        ]
        slots_with_sick_faculty = [
            sid
            for sid in slots_with_sick_room
            if len(staffing.slot_available_faculty.get(sid, ()))
            >= staffing.faculty_per_sick_room
        ]
        if not slots_with_sick_faculty and num_exams > 0:
            findings.append(
                FeasibilityFinding(
                    finding_id="NO_SICK_ROOM_COVERAGE_POSSIBLE",
                    domain="sick_room",
                    status=FeasibilityStatus.DEFINITE_INFEASIBILITY,
                    summary="No examination slot has both an available sick room and required sick-room faculty.",
                )
            )
        elif len(slots_with_sick_room) < len(slots):
            findings.append(
                FeasibilityFinding(
                    finding_id="PARTIAL_SICK_ROOM_AVAILABILITY",
                    domain="sick_room",
                    status=FeasibilityStatus.WARNING,
                    summary=(
                        f"Sick room is available in {len(slots_with_sick_room)}/{len(slots)} slots; "
                        "remaining slots cannot be activated."
                    ),
                )
            )

    # Determine overall feasibility status without ever claiming proven feasibility.
    if any(f.status == FeasibilityStatus.DEFINITE_INFEASIBILITY for f in findings):
        overall_status = FeasibilityStatus.DEFINITE_INFEASIBILITY
    elif any(f.status == FeasibilityStatus.POTENTIAL_INFEASIBILITY for f in findings):
        overall_status = FeasibilityStatus.POTENTIAL_INFEASIBILITY
    else:
        overall_status = FeasibilityStatus.FEASIBILITY_NOT_PROVEN
        findings.append(
            FeasibilityFinding(
                finding_id="PRELIMINARY_CHECKS_PASSED_NOT_PROVEN",
                domain="overall",
                status=FeasibilityStatus.FEASIBILITY_NOT_PROVEN,
                summary=(
                    "Preliminary resource bounds and eligibility checks detected no definite "
                    "or potential infeasibilities; full schedule feasibility still requires "
                    "Phase 5 constraint solving."
                ),
            )
        )

    metrics = {
        "num_exams": num_exams,
        "num_valid_slots": num_slots,
        "total_registrations": total_registrations,
        "max_exams_per_student": max_exams_per_student,
        "max_exam_conflict_degree": max(
            conflicts.student_conflict_degree.values(),
            default=0,
        ),
        "total_available_regular_seat_slots": total_available_regular_seat_slots,
        "min_regular_room_activations_lower_bound": min_regular_room_activations,
        "total_faculty_regular_quota": total_regular_quota,
        "total_faculty_reserve_quota": total_reserve_quota,
        "min_active_slots_for_reserve": min_active_slots_for_reserve,
        "total_ta_available_slots": total_ta_available_slots,
        "min_ta_duties_lower_bound": min_ta_duties_lower_bound,
        "accessible_student_sittings": accessible_sittings,
        "total_accessible_seat_slots": total_accessible_seat_slots,
        "max_accessible_slot_capacity": max_accessible_slot_cap,
    }

    return FeasibilityReport(
        overall_status=overall_status,
        findings=tuple(findings),
        metrics=metrics,
    )
