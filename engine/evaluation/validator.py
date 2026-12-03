"""End-to-end validator reusing Phase 5 & Phase 6 independent validation reports."""

from __future__ import annotations

from collections import defaultdict
import re

from engine.allocation.models import AllocationConfig, AllocationResult
from engine.allocation.validator import validate_allocation
from engine.constraints.domain import OptimizationProblem
from engine.evaluation.models import ConstraintCheckRecord, EndToEndValidationReport
from engine.scheduling.models import TimetableResult
from engine.scheduling.validation import validate_timetable

_ID_PATTERNS = {
    "slot": re.compile(r"\b(T\d+|S\d+)\b"),
    "room": re.compile(r"\b(CR\d+|SICK|R[_A-Z0-9]+)\b"),
    "person": re.compile(r"\b(F\d+|TA\d+)\b"),
    "exam": re.compile(r"\b([A-Z]{2,4}\d{3}|E[_A-Z0-9]+)\b"),
}

_CHECK_CORRECTIONS: dict[str, str] = {
    "HC_01_SCHEDULE_EVERY_EXAM_ONCE": "Ensure every examination has at least one eligible active slot.",
    "HC_02_NO_STUDENT_OVERLAP": "Increase valid exam slots or resolve conflicting registrations.",
    "HC_03_VALID_EXAM_WINDOW_AND_SLOT_DURATION": "Verify exam duration <= slot duration and active calendar dates.",
    "HC_04_ROOM_AVAILABILITY": "Reallocate rooms only within slots allowed by room_availability.",
    "HC_05_ROOM_CAPACITY": "Split oversized cohorts across multiple rooms or add capacity.",
    "HC_06_ROOM_DEPARTMENT_MIXING": "Assign exams from >= min_departments distinct departments per regular room.",
    "HC_07_SEAT_ADJACENCY_SEPARATION": "Reseat students so no horizontal or vertical neighbors share a department.",
    "HC_08_UNIQUE_SEAT_PER_STUDENT": "Guarantee exactly one unique composite (room_id, seat_id) per registration.",
    "HC_09_FACULTY_PER_REGULAR_ROOM": "Assign required regular faculty to every active classroom.",
    "HC_10_NO_SIMULTANEOUS_PERSONNEL_DUTIES": "Remove overlapping regular, sick, or reserve duties in the same slot.",
    "HC_11_FACULTY_AVAILABILITY": "Replace faculty assigned during unavailable slots per personnel_availability.",
    "HC_12_FACULTY_QUOTAS": "Rebalance regular/sick/reserve assignments to satisfy faculty quotas.",
    "HC_13_RESERVE_FACULTY_COVERAGE": "Keep active-slot reserve count within [min_reserve, max_reserve] at SICK.",
    "HC_14_TA_ROOM_REQUIREMENTS": "Assign ceiling(exam_capacity / ta_students_per_assistant) TAs per active room.",
    "HC_15_TA_AVAILABILITY": "Replace TAs scheduled during unavailable slots.",
    "HC_16_TA_WORKLOAD_FAIRNESS": "Redistribute TA duties so max_workload - min_workload <= ta_max_workload_difference.",
    "HC_17_ACCESSIBLE_GROUND_FLOOR_ALLOCATION": "Move ground-floor students/personnel exclusively into accessible ground-floor rooms.",
    "HC_18_SICK_ROOM_AVAILABILITY_AND_EXCLUSION": "Keep SICK available in all active slots and exclude it from regular seating.",
    "HC_19_SICK_ROOM_FACULTY_COVERAGE": "Assign required faculty to SICK during every active exam slot.",
}


def _extract_entities(
    messages: list[str],
    problem: OptimizationProblem,
) -> tuple[tuple[str, ...], tuple[str, ...], tuple[str, ...], tuple[str, ...]]:
    exams: set[str] = set()
    slots: set[str] = set()
    rooms: set[str] = set()
    persons: set[str] = set()
    known_exams = set(problem.subjects.keys())
    known_slots = set(problem.slots.keys())
    known_rooms = set(problem.seating.rooms_by_id.keys())
    known_persons = set(problem.staffing.personnel_by_id.keys())

    for msg in messages:
        for tok in re.findall(r"[A-Za-z0-9_-]+", msg):
            if tok in known_exams:
                exams.add(tok)
            if tok in known_slots:
                slots.add(tok)
            if tok in known_rooms:
                rooms.add(tok)
            if tok in known_persons:
                persons.add(tok)
    return (
        tuple(sorted(exams)[:15]),
        tuple(sorted(slots)[:15]),
        tuple(sorted(rooms)[:15]),
        tuple(sorted(persons)[:15]),
    )


def validate_end_to_end(
    problem: OptimizationProblem,
    timetable: TimetableResult,
    allocation: AllocationResult,
    *,
    allocation_config: AllocationConfig | None = None,
) -> EndToEndValidationReport:
    """Re-verify the complete Phase 5 + Phase 6 solution using existing independent validators."""
    cfg = allocation_config or AllocationConfig()

    # Reuse Phase 5 & Phase 6 independent validators directly (zero duplicated logic).
    tt_val = validate_timetable(problem, timetable.exam_schedule)
    alloc_val = validate_allocation(
        problem,
        timetable,
        exam_room_allocations=allocation.exam_room_allocations,
        student_seat_assignments=allocation.student_seat_assignments,
        regular_faculty_roster=allocation.regular_faculty_roster,
        reserve_faculty_roster=allocation.reserve_faculty_roster,
        sick_room_roster=allocation.sick_room_roster,
        ta_roster=allocation.ta_roster,
        config=cfg,
    )

    alloc_v = alloc_val.violations_by_category
    room_msgs = alloc_v.get("rooms", [])
    seat_msgs = alloc_v.get("seating", [])
    fac_msgs = alloc_v.get("faculty", [])
    res_msgs = alloc_v.get("reserve", [])
    sick_msgs = alloc_v.get("sick_room", [])
    ta_msgs = alloc_v.get("ta", [])
    acc_msgs = alloc_v.get("accessibility", [])

    # Partition messages accurately across HC_01..HC_19 without re-scanning source tables.
    hc_messages: dict[str, list[str]] = defaultdict(list)

    if tt_val.missing_exams or tt_val.duplicate_exams or tt_val.unexpected_exams:
        if tt_val.missing_exams:
            hc_messages["HC_01_SCHEDULE_EVERY_EXAM_ONCE"].append(
                f"Missing exams: {list(tt_val.missing_exams[:10])}"
            )
        if tt_val.duplicate_exams:
            hc_messages["HC_01_SCHEDULE_EVERY_EXAM_ONCE"].append(
                f"Duplicate exams: {list(tt_val.duplicate_exams[:10])}"
            )
        if tt_val.unexpected_exams:
            hc_messages["HC_01_SCHEDULE_EVERY_EXAM_ONCE"].append(
                f"Unexpected exams: {list(tt_val.unexpected_exams[:10])}"
            )

    for c in tt_val.student_conflicts:
        hc_messages["HC_02_NO_STUDENT_OVERLAP"].append(
            f"Student conflict between {c.get('exam_1')} and {c.get('exam_2')} in slots "
            f"{c.get('slot_1')}/{c.get('slot_2')} ({c.get('shared_students')} student(s))."
        )

    for eid, sid in tt_val.invalid_slots + tt_val.ineligible_slots:
        hc_messages["HC_03_VALID_EXAM_WINDOW_AND_SLOT_DURATION"].append(
            f"Invalid/ineligible slot {sid} for exam {eid}."
        )
    for wv in tt_val.window_violations:
        hc_messages["HC_03_VALID_EXAM_WINDOW_AND_SLOT_DURATION"].append(str(wv))
    for me in tt_val.metadata_errors + tt_val.errors:
        if "Missing" not in me and "Duplicate" not in me and "Unexpected" not in me:
            hc_messages["HC_03_VALID_EXAM_WINDOW_AND_SLOT_DURATION"].append(me)

    for m in room_msgs:
        ml = m.lower()
        if "non-regular room" in ml or "sick room" in ml:
            hc_messages["HC_18_SICK_ROOM_AVAILABILITY_AND_EXCLUSION"].append(m)
        elif "unavailable" in ml:
            hc_messages["HC_04_ROOM_AVAILABILITY"].append(m)
        elif "department(s)" in ml:
            hc_messages["HC_06_ROOM_DEPARTMENT_MIXING"].append(m)
        else:
            hc_messages["HC_05_ROOM_CAPACITY"].append(m)

    for m in seat_msgs:
        ml = m.lower()
        if "adjacency violation" in ml:
            hc_messages["HC_07_SEAT_ADJACENCY_SEPARATION"].append(m)
        else:
            hc_messages["HC_08_UNIQUE_SEAT_PER_STUDENT"].append(m)

    for m in fac_msgs:
        ml = m.lower()
        if "double-booked" in ml:
            hc_messages["HC_10_NO_SIMULTANEOUS_PERSONNEL_DUTIES"].append(m)
        elif "unavailable/ineligible" in ml:
            hc_messages["HC_11_FACULTY_AVAILABILITY"].append(m)
        elif "quota" in ml:
            hc_messages["HC_12_FACULTY_QUOTAS"].append(m)
        else:
            hc_messages["HC_09_FACULTY_PER_REGULAR_ROOM"].append(m)

    for m in res_msgs:
        ml = m.lower()
        if "quota" in ml:
            hc_messages["HC_12_FACULTY_QUOTAS"].append(m)
        elif "ineligible" in ml:
            hc_messages["HC_11_FACULTY_AVAILABILITY"].append(m)
        else:
            hc_messages["HC_13_RESERVE_FACULTY_COVERAGE"].append(m)

    for m in sick_msgs:
        ml = m.lower()
        if "unavailable in slot" in ml or "non-sick" in ml:
            hc_messages["HC_18_SICK_ROOM_AVAILABILITY_AND_EXCLUSION"].append(m)
        elif "ineligible/unavailable" in ml:
            hc_messages["HC_11_FACULTY_AVAILABILITY"].append(m)
        else:
            hc_messages["HC_19_SICK_ROOM_FACULTY_COVERAGE"].append(m)

    for m in ta_msgs:
        ml = m.lower()
        if "assigned multiple rooms" in ml:
            hc_messages["HC_10_NO_SIMULTANEOUS_PERSONNEL_DUTIES"].append(m)
        elif "unavailable/ineligible" in ml:
            hc_messages["HC_15_TA_AVAILABILITY"].append(m)
        elif "fairness" in ml or "workload" in ml:
            hc_messages["HC_16_TA_WORKLOAD_FAIRNESS"].append(m)
        else:
            hc_messages["HC_14_TA_ROOM_REQUIREMENTS"].append(m)

    for m in acc_msgs:
        hc_messages["HC_17_ACCESSIBLE_GROUND_FLOOR_ALLOCATION"].append(m)

    checks: list[ConstraintCheckRecord] = []
    combined_violations: dict[str, list[str]] = defaultdict(list)

    for cat, msgs in alloc_v.items():
        combined_violations[cat].extend(msgs)
    if not tt_val.is_valid:
        for e in tt_val.errors:
            combined_violations["timetable"].append(e)
        for c in tt_val.student_conflicts:
            combined_violations["timetable"].append(
                f"Overlap: {c.get('exam_1')} & {c.get('exam_2')} ({c.get('shared_students')} shared)"
            )
        for eid, sid in tt_val.invalid_slots + tt_val.ineligible_slots:
            combined_violations["timetable"].append(f"Ineligible/invalid slot ({eid}, {sid})")
        for m in tt_val.metadata_errors:
            combined_violations["timetable"].append(m)

    for cdef in problem.constraints.hard_constraints:
        msgs = hc_messages.get(cdef.constraint_id, [])
        passed = len(msgs) == 0
        exams, slots, rooms, persons = _extract_entities(msgs, problem)
        checks.append(
            ConstraintCheckRecord(
                check_id=cdef.constraint_id,
                name=cdef.name,
                category=",".join(cdef.entities),
                severity="mandatory",
                passed=passed,
                violation_count=len(msgs),
                affected_exams=exams,
                affected_slots=slots,
                affected_rooms=rooms,
                affected_personnel=persons,
                explanation=(
                    "Satisfied." if passed else "; ".join(msgs[:5])
                ),
                suggested_correction=(
                    "" if passed else _CHECK_CORRECTIONS.get(cdef.constraint_id, "")
                ),
            )
        )

    passed_count = sum(1 for c in checks if c.passed)
    failed_count = len(checks) - passed_count
    is_valid = tt_val.is_valid and alloc_val.is_valid and failed_count == 0

    return EndToEndValidationReport(
        is_valid=is_valid,
        total_checks_performed=len(checks),
        passed_checks=passed_count,
        failed_checks=failed_count,
        checks=tuple(checks),
        violations_by_category={k: v for k, v in sorted(combined_violations.items()) if v},
        timetable_validation=tt_val,
        allocation_validation=alloc_val,
    )
