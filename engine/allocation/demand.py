"""Stage 1: Resource demand analysis and pre-solve shortage detection."""

from __future__ import annotations

from dataclasses import dataclass
import math
from typing import Any

from engine.allocation.models import (
    AllocationConfig,
    ResourceShortageFinding,
    ShortageSeverity,
)
from engine.constraints.domain import OptimizationProblem
from engine.scheduling.models import SolverStatus, TimetableResult


@dataclass(frozen=True)
class SlotDemandSummary:
    """Computed demand and available resource bounds for one active slot."""

    slot_id: str
    exam_ids: tuple[str, ...]
    total_students: int
    accessible_students: int
    distinct_departments: tuple[str, ...]
    available_regular_rooms: tuple[str, ...]
    available_accessible_regular_rooms: tuple[str, ...]
    available_sick_rooms: tuple[str, ...]
    usable_regular_capacity: int
    usable_accessible_capacity: int
    available_faculty: tuple[str, ...]
    available_reserve_faculty: tuple[str, ...]
    available_tas: tuple[str, ...]


@dataclass(frozen=True)
class AllocationDemandReport:
    """Global and slot-wise resource demand summary prior to CP-SAT solving."""

    active_slot_ids: tuple[str, ...]
    slot_demands: dict[str, SlotDemandSummary]
    findings: tuple[ResourceShortageFinding, ...]
    total_students_to_seat: int
    total_accessible_students: int
    min_regular_rooms_lower_bound: int
    total_regular_faculty_quota: int
    total_reserve_faculty_quota: int
    sick_regular_duties_required: int

    @property
    def has_definite_infeasibility(self) -> bool:
        return any(
            f.severity == ShortageSeverity.DEFINITE_INFEASIBILITY for f in self.findings
        )


def usable_room_capacity(problem: OptimizationProblem, room_id: str) -> int:
    """Return smaller of declared exam_capacity and actual physical seat count."""
    room = problem.seating.rooms_by_id[room_id]
    physical_count = len(problem.seating.room_seats.get(room_id, ()))
    return min(room.exam_capacity, physical_count)


def analyze_allocation_demand(
    problem: OptimizationProblem,
    timetable: TimetableResult,
    config: AllocationConfig,
) -> AllocationDemandReport:
    """Inspect validated Phase 5 timetable and identify resource shortages before solving."""
    findings: list[ResourceShortageFinding] = []

    if (
        not timetable.is_successful
        or not timetable.validation.is_valid
        or timetable.status not in {SolverStatus.OPTIMAL, SolverStatus.FEASIBLE}
    ):
        findings.append(
            ResourceShortageFinding(
                issue_id="INVALID_INPUT_TIMETABLE",
                category="timetable_input",
                severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                constraint_involved="Phase 5 prerequisite",
                explanation=(
                    f"Phase 5 timetable is not valid/successful (status={timetable.status.value}, "
                    f"validation={timetable.validation.is_valid})."
                ),
                suggested_investigation="Resolve Phase 5 timetable generation errors before Phase 6.",
            )
        )
        return AllocationDemandReport(
            active_slot_ids=(),
            slot_demands={},
            findings=tuple(findings),
            total_students_to_seat=0,
            total_accessible_students=0,
            min_regular_rooms_lower_bound=0,
            total_regular_faculty_quota=0,
            total_reserve_faculty_quota=0,
            sick_regular_duties_required=0,
        )

    ordered_slots = [
        sid
        for sid in sorted(
            timetable.session_wise_timetable.keys(),
            key=lambda s: (
                problem.slots[s].date,
                problem.slots[s].start_time,
                problem.slots[s].end_time,
                s,
            ),
        )
    ]

    min_depts = problem.seating.min_departments_per_regular_room
    fac_per_reg = problem.staffing.faculty_per_regular_room
    fac_per_sick = problem.staffing.faculty_per_sick_room
    min_res = problem.staffing.min_reserve_faculty_per_active_slot
    max_res = problem.staffing.max_reserve_faculty_per_active_slot

    slot_demands: dict[str, SlotDemandSummary] = {}
    total_students_to_seat = 0
    total_accessible_students = 0
    min_regular_rooms_lb = 0

    for sid in ordered_slots:
        scheduled_exams = timetable.session_wise_timetable[sid]
        exam_ids = tuple(item.exam_id for item in scheduled_exams)
        slot_students = [
            st_id
            for eid in exam_ids
            for st_id in sorted(problem.conflicts.exam_to_students.get(eid, ()))
        ]
        stu_count = len(slot_students)
        acc_count = sum(
            1 for st_id in slot_students if problem.students[st_id].requires_ground_floor
        )
        depts = tuple(sorted({problem.students[st_id].department for st_id in slot_students}))

        avail_reg_rooms = problem.eligibility.slot_available_regular_rooms.get(sid, ())
        avail_acc_rooms = problem.eligibility.slot_available_accessible_regular_rooms.get(sid, ())
        avail_sick_rooms = problem.eligibility.slot_available_sick_rooms.get(sid, ())

        reg_cap = sum(usable_room_capacity(problem, r) for r in avail_reg_rooms)
        acc_cap = sum(usable_room_capacity(problem, r) for r in avail_acc_rooms)

        avail_fac = problem.staffing.slot_available_faculty.get(sid, ())
        avail_res = tuple(
            fid for fid in avail_fac if problem.staffing.reserve_quotas.get(fid, 0) > 0
        )
        avail_tas = problem.staffing.slot_available_tas.get(sid, ())

        slot_demands[sid] = SlotDemandSummary(
            slot_id=sid,
            exam_ids=exam_ids,
            total_students=stu_count,
            accessible_students=acc_count,
            distinct_departments=depts,
            available_regular_rooms=avail_reg_rooms,
            available_accessible_regular_rooms=avail_acc_rooms,
            available_sick_rooms=avail_sick_rooms,
            usable_regular_capacity=reg_cap,
            usable_accessible_capacity=acc_cap,
            available_faculty=avail_fac,
            available_reserve_faculty=avail_res,
            available_tas=avail_tas,
        )

        total_students_to_seat += stu_count
        total_accessible_students += acc_count

        # Minimum rooms needed in this slot by sorting largest usable capacities
        caps_desc = sorted((usable_room_capacity(problem, r) for r in avail_reg_rooms), reverse=True)
        cum = 0
        rooms_needed = 0
        for c in caps_desc:
            if cum >= stu_count:
                break
            cum += c
            rooms_needed += 1
        min_regular_rooms_lb += rooms_needed

        if stu_count > reg_cap:
            findings.append(
                ResourceShortageFinding(
                    issue_id=f"ROOM_CAPACITY_SHORTAGE_{sid}",
                    category="room_shortage",
                    severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                    affected_slot=sid,
                    constraint_involved="HC_04 / HC_05 (Room availability & capacity)",
                    required_count=stu_count,
                    available_count=reg_cap,
                    explanation=(
                        f"Slot '{sid}' schedules {stu_count} student sittings, exceeding "
                        f"available regular room capacity ({reg_cap})."
                    ),
                    suggested_investigation="Add room capacity or revise the Phase 5 timetable slot loads.",
                )
            )

        if acc_count > acc_cap:
            findings.append(
                ResourceShortageFinding(
                    issue_id=f"ACCESSIBLE_CAPACITY_SHORTAGE_{sid}",
                    category="accessibility_shortage",
                    severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                    affected_slot=sid,
                    constraint_involved="HC_17 (Ground-floor accessibility)",
                    required_count=acc_count,
                    available_count=acc_cap,
                    explanation=(
                        f"Slot '{sid}' has {acc_count} ground-floor students, exceeding "
                        f"accessible regular room capacity ({acc_cap})."
                    ),
                    suggested_investigation="Increase accessible ground-floor room availability or balance accessible students.",
                )
            )

        if stu_count > 0 and len(depts) < min_depts:
            findings.append(
                ResourceShortageFinding(
                    issue_id=f"DEPARTMENTAL_MIXING_IMPOSSIBLE_{sid}",
                    category="departmental_mixing",
                    severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                    affected_slot=sid,
                    constraint_involved="HC_06 (Minimum departments per regular room)",
                    required_count=min_depts,
                    available_count=len(depts),
                    explanation=(
                        f"Slot '{sid}' only has {len(depts)} distinct department(s) ({list(depts)}), "
                        f"below required minimum {min_depts}."
                    ),
                    suggested_investigation="Schedule exams from at least two departments in active slots.",
                )
            )

        if not config.allow_multi_exam_per_room:
            for eid in exam_ids:
                e_depts = {
                    problem.students[st_id].department
                    for st_id in problem.conflicts.exam_to_students.get(eid, ())
                }
                if len(e_depts) < min_depts:
                    findings.append(
                        ResourceShortageFinding(
                            issue_id=f"SINGLE_EXAM_MIXING_CONFLICT_{eid}",
                            category="departmental_mixing",
                            severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                            affected_exam=eid,
                            affected_slot=sid,
                            constraint_involved="HC_06 with allow_multi_exam_per_room=False",
                            required_count=min_depts,
                            available_count=len(e_depts),
                            explanation=(
                                f"Exam '{eid}' has students from only {len(e_depts)} department(s) "
                                "and cannot satisfy mixing without multi-exam classroom sharing."
                            ),
                            suggested_investigation="Enable allow_multi_exam_per_room=True.",
                        )
                    )

        if fac_per_sick > 0 and not avail_sick_rooms:
            findings.append(
                ResourceShortageFinding(
                    issue_id=f"SICK_ROOM_UNAVAILABLE_{sid}",
                    category="sick_room_shortage",
                    severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                    affected_slot=sid,
                    constraint_involved="HC_18 (Sick room available in active slots)",
                    required_count=1,
                    available_count=0,
                    explanation=f"No sick room is available during active slot '{sid}'.",
                    suggested_investigation="Mark a dedicated sick room available in room_availability.",
                )
            )

        if len(avail_fac) < fac_per_sick + rooms_needed * fac_per_reg:
            findings.append(
                ResourceShortageFinding(
                    issue_id=f"SLOT_FACULTY_SHORTAGE_{sid}",
                    category="faculty_shortage",
                    severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                    affected_slot=sid,
                    constraint_involved="HC_09 / HC_19 / HC_11 (Slot faculty coverage)",
                    required_count=fac_per_sick + rooms_needed * fac_per_reg,
                    available_count=len(avail_fac),
                    explanation=(
                        f"Slot '{sid}' requires at least {fac_per_sick + rooms_needed * fac_per_reg} "
                        f"faculty (sick + min rooms), but only {len(avail_fac)} are available."
                    ),
                    suggested_investigation="Increase faculty availability in this slot.",
                )
            )

        if len(avail_res) < min_res:
            findings.append(
                ResourceShortageFinding(
                    issue_id=f"RESERVE_FACULTY_SHORTAGE_{sid}",
                    category="reserve_shortage",
                    severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                    affected_slot=sid,
                    constraint_involved="HC_13 (Reserve coverage per active slot)",
                    required_count=min_res,
                    available_count=len(avail_res),
                    explanation=(
                        f"Slot '{sid}' requires at least {min_res} reserve-eligible faculty, "
                        f"but only {len(avail_res)} are available."
                    ),
                    suggested_investigation="Adjust reserve availability or min_reserve_faculty_per_active_slot.",
                )
            )

        # Minimum TAs needed for minimum rooms in slot (sorted by fewest TAs per seat)
        ta_eff = sorted(
            (
                (
                    usable_room_capacity(problem, r),
                    problem.seating.room_required_tas[r],
                )
                for r in avail_reg_rooms
            ),
            key=lambda x: (x[1] / x[0] if x[0] > 0 else float("inf")),
        )
        cum_cap = 0
        min_slot_tas = 0
        for cap, req_ta in ta_eff:
            if cum_cap >= stu_count:
                break
            cum_cap += cap
            min_slot_tas += req_ta
        if len(avail_tas) < min_slot_tas:
            findings.append(
                ResourceShortageFinding(
                    issue_id=f"SLOT_TA_SHORTAGE_{sid}",
                    category="ta_shortage",
                    severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                    affected_slot=sid,
                    constraint_involved="HC_14 / HC_15 (Room-wise TA demand & availability)",
                    required_count=min_slot_tas,
                    available_count=len(avail_tas),
                    explanation=(
                        f"Slot '{sid}' needs at least {min_slot_tas} TAs for minimum room capacity, "
                        f"but only {len(avail_tas)} TAs are available."
                    ),
                    suggested_investigation="Increase TA availability or revise TA staffing ratio.",
                )
            )

    total_reg_quota = sum(
        q for q in problem.staffing.regular_quotas.values() if q is not None
    )
    total_res_quota = sum(problem.staffing.reserve_quotas.values())
    sick_reg_duties = (
        len(ordered_slots) * fac_per_sick
        if problem.staffing.sick_room_duty_counts_as_regular
        else 0
    )

    if config.exact_faculty_quotas:
        min_req_reg = min_regular_rooms_lb * fac_per_reg + sick_reg_duties
        max_avail_reg = (
            sum(len(d.available_regular_rooms) for d in slot_demands.values()) * fac_per_reg
            + sick_reg_duties
        )
        if total_reg_quota < min_req_reg:
            findings.append(
                ResourceShortageFinding(
                    issue_id="GLOBAL_REGULAR_FACULTY_DEFICIT",
                    category="faculty_shortage",
                    severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                    constraint_involved="HC_12 (Exact regular faculty quotas)",
                    required_count=min_req_reg,
                    available_count=total_reg_quota,
                    explanation=(
                        f"Minimum room + sick-room duties ({min_req_reg}) exceed total "
                        f"faculty regular quota ({total_reg_quota})."
                    ),
                    suggested_investigation="Adjust faculty regular quotas or reduce active slot count.",
                )
            )
        elif total_reg_quota > max_avail_reg:
            findings.append(
                ResourceShortageFinding(
                    issue_id="GLOBAL_REGULAR_FACULTY_SURPLUS_UNFULFILLABLE",
                    category="faculty_shortage",
                    severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                    constraint_involved="HC_12 (Exact regular faculty quotas)",
                    required_count=total_reg_quota,
                    available_count=max_avail_reg,
                    explanation=(
                        f"Exact faculty regular quota ({total_reg_quota}) exceeds maximum "
                        f"available regular room + sick-room duties ({max_avail_reg})."
                    ),
                    suggested_investigation="Activate more slots in Phase 5 or disable exact_faculty_quotas.",
                )
            )

        min_res_total = len(ordered_slots) * min_res
        max_res_total = len(ordered_slots) * max_res
        if total_res_quota < min_res_total or total_res_quota > max_res_total:
            findings.append(
                ResourceShortageFinding(
                    issue_id="GLOBAL_RESERVE_QUOTA_INFEASIBLE",
                    category="reserve_shortage",
                    severity=ShortageSeverity.DEFINITE_INFEASIBILITY,
                    constraint_involved="HC_12 / HC_13 (Exact reserve quotas vs active-slot bounds)",
                    required_count=total_res_quota,
                    available_count=max_res_total,
                    explanation=(
                        f"Total faculty reserve quota ({total_res_quota}) falls outside "
                        f"active-slot reserve bounds [{min_res_total}, {max_res_total}] "
                        f"for {len(ordered_slots)} active slot(s)."
                    ),
                    suggested_investigation="Adjust active slot count or reserve policy bounds.",
                )
            )

    return AllocationDemandReport(
        active_slot_ids=tuple(ordered_slots),
        slot_demands=slot_demands,
        findings=tuple(findings),
        total_students_to_seat=total_students_to_seat,
        total_accessible_students=total_accessible_students,
        min_regular_rooms_lower_bound=min_regular_rooms_lb,
        total_regular_faculty_quota=total_reg_quota,
        total_reserve_faculty_quota=total_res_quota,
        sick_regular_duties_required=sick_reg_duties,
    )
