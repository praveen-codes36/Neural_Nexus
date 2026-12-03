from collections import Counter

from app.solvers.types import InfeasibilityFinding, SolverDataset


def run_prefeasibility_check(dataset: SolverDataset) -> list[InfeasibilityFinding]:
    """Stage 1: Mathematical capacity, accessibility, availability, and slot-count bounds."""
    findings: list[InfeasibilityFinding] = []
    policy = dataset.policy

    regular_rooms = [r for r in dataset.rooms.values() if not r.is_sick_room]
    sick_rooms = [r for r in dataset.rooms.values() if r.is_sick_room]

    total_regular_capacity = sum(r.regular_capacity for r in regular_rooms)
    accessible_gf_capacity = sum(
        r.regular_capacity
        for r in regular_rooms
        if r.is_accessible and (not policy.pwd_require_ground_floor or r.is_ground_floor)
    )

    # 1. Check per-course capacity & PwD ground-floor capacity
    for cid, sids in dataset.registrations.items():
        reg_students = [
            dataset.students[sid] for sid in sids if not dataset.students[sid].requires_sick_room
        ]
        pwd_gf_students = [
            st for st in reg_students if st.requires_ground_floor
        ]
        if len(reg_students) > total_regular_capacity:
            findings.append(
                InfeasibilityFinding(
                    stage="PRECHECK",
                    code="INSUFFICIENT_REGULAR_CAPACITY",
                    message=(
                        f"Course {dataset.courses[cid].code} has {len(reg_students)} regular "
                        f"students, exceeding total regular room capacity {total_regular_capacity}."
                    ),
                    details={
                        "course_id": cid,
                        "deficit": len(reg_students) - total_regular_capacity,
                    },
                )
            )
        if len(pwd_gf_students) > accessible_gf_capacity:
            findings.append(
                InfeasibilityFinding(
                    stage="PRECHECK",
                    code="INSUFFICIENT_ACCESSIBLE_CAPACITY",
                    message=(
                        f"Course {dataset.courses[cid].code} has {len(pwd_gf_students)} students "
                        "requiring ground-floor accessible seating, exceeding capacity "
                        f"{accessible_gf_capacity}."
                    ),
                    details={
                        "course_id": cid,
                        "deficit": len(pwd_gf_students) - accessible_gf_capacity,
                    },
                )
            )

    # 2. Sick room capacity check
    total_sick_capacity = sum(r.regular_capacity for r in sick_rooms)
    max_sick_in_course = max(
        (
            sum(1 for sid in sids if dataset.students[sid].requires_sick_room)
            for sids in dataset.registrations.values()
        ),
        default=0,
    )
    if max_sick_in_course > total_sick_capacity:
        findings.append(
            InfeasibilityFinding(
                stage="PRECHECK",
                code="INSUFFICIENT_SICK_ROOM_CAPACITY",
                message=(
                    f"Sick-room demand ({max_sick_in_course}) exceeds dedicated sick-room "
                    f"capacity ({total_sick_capacity})."
                ),
                details={"deficit": max_sick_in_course - total_sick_capacity},
            )
        )

    # 3. Student exam count vs available day-capacity
    student_course_counts: Counter[int] = Counter()
    for sids in dataset.registrations.values():
        for sid in sids:
            student_course_counts[sid] += 1

    num_days = len({s.exam_day_id for s in dataset.slots.values()})
    max_possible_exams_per_student = num_days * policy.max_exams_per_student_per_day
    for sid, cnt in student_course_counts.items():
        if cnt > max_possible_exams_per_student:
            findings.append(
                InfeasibilityFinding(
                    stage="PRECHECK",
                    code="STUDENT_DAY_LIMIT_EXCEEDED",
                    message=(
                        f"Student {dataset.students[sid].roll_number} has {cnt} exams, "
                        f"exceeding max {max_possible_exams_per_student} across {num_days} days."
                    ),
                    details={"student_id": sid, "exam_count": cnt},
                )
            )
            break

    # 4. Faculty duty capacity vs reserve requirement
    total_faculty_cap = sum(
        f.max_duties_override if f.max_duties_override is not None else policy.faculty_max_duties
        for f in dataset.faculty.values()
    )
    if len(dataset.faculty) < policy.reserve_faculty_per_slot:
        findings.append(
            InfeasibilityFinding(
                stage="PRECHECK",
                code="INSUFFICIENT_FACULTY_FOR_RESERVE",
                message=(
                    f"Total faculty ({len(dataset.faculty)}) is less than "
                    f"reserve_faculty_per_slot ({policy.reserve_faculty_per_slot})."
                ),
            )
        )
    if total_faculty_cap == 0 and dataset.courses:
        findings.append(
            InfeasibilityFinding(
                stage="PRECHECK",
                code="ZERO_FACULTY_CAPACITY",
                message="Total available faculty duty capacity is zero.",
            )
        )

    # 5. TA availability check
    if policy.ta_min_per_room > 0 and not dataset.tas and dataset.courses:
        findings.append(
            InfeasibilityFinding(
                stage="PRECHECK",
                code="NO_TAS_AVAILABLE",
                message="Policy requires TAs per room, but no active TAs are configured.",
            )
        )

    return findings
