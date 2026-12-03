import math
from collections import Counter
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.academic import Course, Registration, Semester, Student
from app.models.policy import PolicyConfig
from app.models.resource import (
    AvailabilityRequest,
    AvailabilityStatus,
    ExamDay,
    ExamSlot,
    FacultyProfile,
    Room,
    TAProfile,
)
from app.models.schedule import (
    ExamAssignment,
    FacultyAssignment,
    RoomAssignment,
    ScheduleVersion,
    SeatAssignment,
    TAAssignment,
    ValidationStatus,
)


@dataclass(frozen=True)
class ValidationViolation:
    rule: str
    message: str
    details: dict[str, Any] = field(default_factory=dict)


@dataclass
class ValidationReport:
    is_valid: bool
    status: str  # VALID or INVALID
    checks_run: list[str] = field(default_factory=list)
    violations: list[ValidationViolation] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "is_valid": self.is_valid,
            "status": self.status,
            "checks_run": self.checks_run,
            "violation_count": len(self.violations),
            "violations": [
                {"rule": v.rule, "message": v.message, "details": v.details}
                for v in self.violations
            ],
        }


def validate_schedule_version(db: Session, version_id: int) -> ValidationReport:
    """Stage 7: Independently verify every hard constraint of a persisted ScheduleVersion."""
    violations: list[ValidationViolation] = []
    checks_run: list[str] = []

    version = db.get(ScheduleVersion, version_id)
    if version is None:
        return ValidationReport(
            is_valid=False,
            status=ValidationStatus.INVALID.value,
            checks_run=["VERSION_EXISTS"],
            violations=[
                ValidationViolation(
                    rule="VERSION_EXISTS",
                    message=f"ScheduleVersion {version_id} does not exist.",
                )
            ],
        )

    semester = db.get(Semester, version.semester_id)
    policy_snap = version.policy_snapshot_json or {}
    if not policy_snap:
        policy_row = db.scalars(
            select(PolicyConfig).where(PolicyConfig.semester_id == version.semester_id)
        ).first()
        if policy_row is None:
            violations.append(
                ValidationViolation(
                    rule="POLICY_PRESENT",
                    message="No policy snapshot or PolicyConfig found for semester.",
                )
            )
            return ValidationReport(
                is_valid=False,
                status=ValidationStatus.INVALID.value,
                checks_run=["POLICY_PRESENT"],
                violations=violations,
            )
        policy_snap = {
            "max_exams_per_student_per_day": policy_row.max_exams_per_student_per_day,
            "min_prep_gap_slots": policy_row.min_prep_gap_slots,
            "enforce_prep_gap_hard": policy_row.enforce_prep_gap_hard,
            "min_departments_per_room": policy_row.min_departments_per_room,
            "faculty_min_duties": policy_row.faculty_min_duties,
            "faculty_max_duties": policy_row.faculty_max_duties,
            "reserve_faculty_per_slot": policy_row.reserve_faculty_per_slot,
            "ta_students_per_ta": policy_row.ta_students_per_ta,
            "ta_min_per_room": policy_row.ta_min_per_room,
            "ta_max_duties": policy_row.ta_max_duties,
            "ta_workload_balance_tolerance": policy_row.ta_workload_balance_tolerance,
            "sick_room_faculty_required": policy_row.sick_room_faculty_required,
            "sick_room_ta_required": policy_row.sick_room_ta_required,
            "pwd_require_ground_floor": policy_row.pwd_require_ground_floor,
        }
    scenario_constraints = policy_snap.get("scenario_constraints", {})
    excluded_slots = {int(value) for value in scenario_constraints.get("excluded_slot_ids", [])}
    excluded_rooms = {int(value) for value in scenario_constraints.get("excluded_room_ids", [])}
    excluded_faculty = {
        int(value) for value in scenario_constraints.get("excluded_faculty_ids", [])
    }
    excluded_tas = {int(value) for value in scenario_constraints.get("excluded_ta_ids", [])}
    room_capacity_overrides = {
        int(room_id): int(capacity)
        for room_id, capacity in scenario_constraints.get("room_capacity_overrides", {}).items()
    }

    # Load all domain & assignment records directly from DB
    courses = {
        c.id: c
        for c in db.scalars(
            select(Course).where(
                Course.semester_id == version.semester_id,
                Course.is_active.is_(True),
                Course.is_exam_required.is_(True),
            )
        ).all()
    }
    students = {
        s.id: s
        for s in db.scalars(
            select(Student).where(
                Student.semester_id == version.semester_id, Student.is_active.is_(True)
            )
        ).all()
    }
    registrations = list(
        db.scalars(
            select(Registration).where(
                Registration.semester_id == version.semester_id,
                Registration.is_eligible.is_(True),
            )
        ).all()
    )
    eligible_student_courses = {
        (registration.student_id, registration.course_id) for registration in registrations
    }
    rooms = {r.id: r for r in db.scalars(select(Room)).all()}
    days = {
        d.id: d
        for d in db.scalars(select(ExamDay).where(ExamDay.semester_id == version.semester_id)).all()
    }
    slots_list = list(
        db.scalars(select(ExamSlot).where(ExamSlot.exam_day_id.in_(days.keys() or [-1]))).all()
    )
    slots_list.sort(key=lambda s: (days[s.exam_day_id].day_index, s.slot_order, s.id))
    slots = {s.id: s for s in slots_list}
    slot_global_order = {s.id: idx for idx, s in enumerate(slots_list)}

    all_faculty = {f.id: f for f in db.scalars(select(FacultyProfile)).all()}
    faculty_map = {
        profile_id: profile
        for profile_id, profile in all_faculty.items()
        if profile.is_active and profile_id not in excluded_faculty
    }
    all_tas = {ta.id: ta for ta in db.scalars(select(TAProfile)).all()}
    ta_map = {
        profile_id: profile
        for profile_id, profile in all_tas.items()
        if profile.is_active and profile_id not in excluded_tas
    }
    unavail_reqs = list(
        db.scalars(
            select(AvailabilityRequest).where(
                AvailabilityRequest.status == AvailabilityStatus.APPROVED.value,
                AvailabilityRequest.is_available.is_(False),
            )
        ).all()
    )
    unavail_slots_by_user: dict[int, set[int]] = {}
    for req in unavail_reqs:
        unavail_slots_by_user.setdefault(req.user_id, set()).add(req.exam_slot_id)

    exam_assigns = list(
        db.scalars(select(ExamAssignment).where(ExamAssignment.version_id == version_id)).all()
    )
    room_assigns = list(
        db.scalars(select(RoomAssignment).where(RoomAssignment.version_id == version_id)).all()
    )
    seat_assigns = list(
        db.scalars(select(SeatAssignment).where(SeatAssignment.version_id == version_id)).all()
    )
    faculty_assigns = list(
        db.scalars(
            select(FacultyAssignment).where(FacultyAssignment.version_id == version_id)
        ).all()
    )
    ta_assigns = list(
        db.scalars(select(TAAssignment).where(TAAssignment.version_id == version_id)).all()
    )

    # 1. Working-day, exam-window, and course completeness
    checks_run.append("EXAM_COMPLETENESS_AND_WINDOW")
    course_slot: dict[int, int] = {}
    for ea in exam_assigns:
        if ea.exam_slot_id not in slots:
            violations.append(
                ValidationViolation(
                    rule="EXAM_WINDOW",
                    message=(
                        f"Course {ea.course_id} assigned to invalid/inactive slot "
                        f"{ea.exam_slot_id}."
                    ),
                )
            )
            continue
        if ea.exam_slot_id in excluded_slots:
            violations.append(
                ValidationViolation(
                    rule="EXCLUDED_SCENARIO_SLOT",
                    message=(
                        f"Course {ea.course_id} remains assigned to excluded slot "
                        f"{ea.exam_slot_id}."
                    ),
                )
            )
        day = days[slots[ea.exam_slot_id].exam_day_id]
        if not day.is_active or not slots[ea.exam_slot_id].is_active:
            violations.append(
                ValidationViolation(
                    rule="EXAM_WINDOW",
                    message=f"Course {ea.course_id} scheduled on inactive day/slot.",
                )
            )
        if semester and not (semester.start_date <= day.exam_date <= semester.end_date):
            violations.append(
                ValidationViolation(
                    rule="EXAM_WINDOW",
                    message=f"Exam date {day.exam_date} outside semester window.",
                )
            )
        course_slot[ea.course_id] = ea.exam_slot_id

    for cid in courses:
        if cid not in course_slot:
            violations.append(
                ValidationViolation(
                    rule="EXAM_COMPLETENESS",
                    message=f"Active course {courses[cid].code} has no exam assignment.",
                    details={"course_id": cid},
                )
            )

    # 2. Student conflicts, day limits, and prep gaps
    checks_run.append("STUDENT_CONFLICTS_AND_GAPS")
    student_slots: dict[int, list[int]] = {}
    for reg in registrations:
        if reg.course_id in course_slot and reg.student_id in students:
            student_slots.setdefault(reg.student_id, []).append(course_slot[reg.course_id])

    max_per_day = int(policy_snap["max_exams_per_student_per_day"])
    min_gap = int(policy_snap["min_prep_gap_slots"])
    enforce_gap = bool(policy_snap["enforce_prep_gap_hard"])

    for st_id, sids in student_slots.items():
        slot_counts = Counter(sids)
        for sid, cnt in slot_counts.items():
            if cnt > 1:
                violations.append(
                    ValidationViolation(
                        rule="STUDENT_SLOT_CONFLICT",
                        message=f"Student {st_id} has {cnt} exams in slot {sid}.",
                        details={"student_id": st_id, "slot_id": sid},
                    )
                )
        day_counts = Counter(slots[sid].exam_day_id for sid in sids if sid in slots)
        for did, cnt in day_counts.items():
            if cnt > max_per_day:
                violations.append(
                    ValidationViolation(
                        rule="STUDENT_DAY_LIMIT",
                        message=(
                            f"Student {st_id} has {cnt} exams on day {did} (max {max_per_day})."
                        ),
                        details={"student_id": st_id, "exam_day_id": did},
                    )
                )
        if enforce_gap and min_gap > 0 and len(sids) > 1:
            orders = sorted(slot_global_order[sid] for sid in sids if sid in slot_global_order)
            for i in range(len(orders) - 1):
                if orders[i + 1] - orders[i] <= min_gap:
                    violations.append(
                        ValidationViolation(
                            rule="PREP_GAP_VIOLATION",
                            message=f"Student {st_id} preparation gap violated.",
                            details={"student_id": st_id},
                        )
                    )

    # 3. Seat uniqueness, bounds, completeness, capacity, accessibility, sick-room, & dept adjacency
    checks_run.append("SEATING_CAPACITY_ACCESSIBILITY_ADJACENCY")
    seen_seats: set[tuple[int, int, int, int]] = set()
    seen_student_course: set[tuple[int, int]] = set()
    room_slot_seats: dict[tuple[int, int], list[SeatAssignment]] = {}
    seat_counts_by_course_room: Counter[tuple[int, int, int]] = Counter()

    for sa in seat_assigns:
        key_sc = (sa.student_id, sa.course_id)
        if key_sc in seen_student_course:
            violations.append(
                ValidationViolation(
                    rule="DUPLICATE_STUDENT_SEAT",
                    message=(
                        f"Student {sa.student_id} seated multiple times for course {sa.course_id}."
                    ),
                )
            )
        seen_student_course.add(key_sc)

        key_seat = (sa.exam_slot_id, sa.room_id, sa.seat_row, sa.seat_col)
        if key_seat in seen_seats:
            violations.append(
                ValidationViolation(
                    rule="SEAT_COLLISION",
                    message=(
                        f"Seat collision at slot={sa.exam_slot_id}, room={sa.room_id}, "
                        f"({sa.seat_row},{sa.seat_col})."
                    ),
                )
            )
        seen_seats.add(key_seat)

        if sa.exam_slot_id not in slots:
            violations.append(
                ValidationViolation(
                    rule="SEAT_EXAM_SLOT_INVALID",
                    message=f"Seat assignment uses invalid exam slot {sa.exam_slot_id}.",
                )
            )
        elif sa.course_id in course_slot and sa.exam_slot_id != course_slot[sa.course_id]:
            violations.append(
                ValidationViolation(
                    rule="SEAT_SLOT_MISMATCH",
                    message=(
                        f"Student {sa.student_id} seat for course {sa.course_id} is in slot "
                        f"{sa.exam_slot_id}, not its scheduled slot {course_slot[sa.course_id]}."
                    ),
                )
            )
        if (sa.student_id, sa.course_id) not in eligible_student_courses:
            violations.append(
                ValidationViolation(
                    rule="UNREGISTERED_STUDENT_SEAT",
                    message=(
                        f"Student {sa.student_id} has a seat for unregistered course "
                        f"{sa.course_id}."
                    ),
                )
            )

        room = rooms.get(sa.room_id)
        st = students.get(sa.student_id)
        if room is None or not room.is_active or room.id in excluded_rooms:
            violations.append(
                ValidationViolation(
                    rule="INVALID_ROOM",
                    message=f"Seat assigned to missing/inactive room {sa.room_id}.",
                )
            )
            continue
        if not (0 <= sa.seat_row < room.rows and 0 <= sa.seat_col < room.cols):
            violations.append(
                ValidationViolation(
                    rule="SEAT_OUT_OF_BOUNDS",
                    message=(
                        f"Seat ({sa.seat_row},{sa.seat_col}) out of bounds for room {room.code}."
                    ),
                )
            )
        layout_snapshot = (version.room_layout_snapshot_json or {}).get(str(sa.room_id))
        layout_configured = (
            layout_snapshot is not None and layout_snapshot.get("configured") is True
        ) or (layout_snapshot is None and room.seat_layout_json is not None)
        if layout_configured:
            try:
                if layout_snapshot is not None:
                    usable_seats = {tuple(item) for item in layout_snapshot["usable_seats"]}
                    accessible_seats = {tuple(item) for item in layout_snapshot["accessible_seats"]}
                else:
                    usable_seats = {
                        (int(item["row"]) - 1, int(item["column"]) - 1)
                        for item in room.seat_layout_json
                        if item.get("usable") is True
                    }
                    accessible_seats = {
                        (int(item["row"]) - 1, int(item["column"]) - 1)
                        for item in room.seat_layout_json
                        if item.get("usable") is True and item.get("accessible") is True
                    }
            except (AttributeError, KeyError, TypeError, ValueError):
                violations.append(
                    ValidationViolation(
                        rule="INVALID_ROOM_SEAT_LAYOUT",
                        message=f"Room {room.code} has an invalid persisted seat layout.",
                    )
                )
            else:
                coordinate = (sa.seat_row, sa.seat_col)
                if coordinate not in usable_seats:
                    violations.append(
                        ValidationViolation(
                            rule="UNUSABLE_SEAT_ASSIGNED",
                            message=(
                                f"Seat assignment uses unavailable seat "
                                f"({sa.seat_row},{sa.seat_col}) in room {room.code}."
                            ),
                        )
                    )
                if (
                    st is not None
                    and st.requires_ground_floor
                    and coordinate not in accessible_seats
                ):
                    violations.append(
                        ValidationViolation(
                            rule="INACCESSIBLE_SEAT_ASSIGNED",
                            message=(
                                f"Student {st.roll_number} requires an accessible seat, "
                                f"but was assigned ({sa.seat_row},{sa.seat_col}) "
                                f"in room {room.code}."
                            ),
                        )
                    )
        if st is not None:
            if sa.department_id != st.department_id:
                violations.append(
                    ValidationViolation(
                        rule="SEAT_DEPARTMENT_MISMATCH",
                        message=(
                            f"Seat assignment department {sa.department_id} does not match "
                            f"student {st.roll_number}'s department {st.department_id}."
                        ),
                    )
                )
            if st.requires_sick_room and not room.is_sick_room:
                violations.append(
                    ValidationViolation(
                        rule="SICK_ROOM_REQUIRED",
                        message=(
                            f"Student {st.roll_number} requires a sick room "
                            f"but was placed in {room.code}."
                        ),
                    )
                )
            if not st.requires_sick_room and room.is_sick_room:
                violations.append(
                    ValidationViolation(
                        rule="SICK_ROOM_ISOLATION",
                        message=(
                            f"Regular student {st.roll_number} placed in sick room {room.code}."
                        ),
                    )
                )
            if (
                not st.requires_sick_room
                and st.requires_ground_floor
                and bool(policy_snap["pwd_require_ground_floor"])
                and not (room.is_accessible and room.is_ground_floor)
            ):
                violations.append(
                    ValidationViolation(
                        rule="PWD_ACCESSIBILITY_VIOLATION",
                        message=(
                            f"PwD student {st.roll_number} placed in non-accessible/"
                            f"non-ground-floor room {room.code}."
                        ),
                    )
                )
        room_slot_seats.setdefault((sa.exam_slot_id, sa.room_id), []).append(sa)
        seat_counts_by_course_room[(sa.course_id, sa.exam_slot_id, sa.room_id)] += 1

    for reg in registrations:
        if reg.course_id in course_slot and reg.student_id in students:
            if (reg.student_id, reg.course_id) not in seen_student_course:
                violations.append(
                    ValidationViolation(
                        rule="MISSING_SEAT_ASSIGNMENT",
                        message=(
                            f"Registered student {reg.student_id} has no seat "
                            f"for course {reg.course_id}."
                        ),
                    )
                )

    min_depts_per_room = int(policy_snap["min_departments_per_room"])
    room_assignment_counts: dict[tuple[int, int, int], int] = {}
    for assignment in room_assigns:
        key = (assignment.course_id, assignment.exam_slot_id, assignment.room_id)
        room_assignment_counts[key] = assignment.allocated_count
        room = rooms.get(assignment.room_id)
        if room is None or not room.is_active or assignment.room_id in excluded_rooms:
            violations.append(
                ValidationViolation(
                    rule="INVALID_ROOM_ASSIGNMENT",
                    message=(
                        "Room assignment uses missing, inactive, or excluded room "
                        f"{assignment.room_id}."
                    ),
                )
            )
        if assignment.exam_slot_id not in slots:
            violations.append(
                ValidationViolation(
                    rule="ROOM_ASSIGNMENT_SLOT_INVALID",
                    message=f"Room assignment uses invalid exam slot {assignment.exam_slot_id}.",
                )
            )
        elif (
            assignment.course_id in course_slot
            and course_slot[assignment.course_id] != assignment.exam_slot_id
        ):
            violations.append(
                ValidationViolation(
                    rule="ROOM_ASSIGNMENT_SLOT_MISMATCH",
                    message=(
                        f"Course {assignment.course_id} has a room in slot "
                        f"{assignment.exam_slot_id}, not its scheduled slot."
                    ),
                )
            )
    for key in seat_counts_by_course_room.keys() | room_assignment_counts.keys():
        assigned_count = room_assignment_counts.get(key)
        seated_count = seat_counts_by_course_room.get(key, 0)
        if assigned_count is None or assigned_count != seated_count:
            violations.append(
                ValidationViolation(
                    rule="ROOM_ASSIGNMENT_SEAT_COUNT_MISMATCH",
                    message=(
                        f"Room assignment for course {key[0]} in slot {key[1]} and room "
                        f"{key[2]} records {assigned_count} students; {seated_count} seats exist."
                    ),
                )
            )
    for (sid, rid), seats_in_room in room_slot_seats.items():
        room = rooms[rid]
        room_capacity = room_capacity_overrides.get(rid, room.regular_capacity)
        if len(seats_in_room) > room_capacity:
            violations.append(
                ValidationViolation(
                    rule="ROOM_CAPACITY_EXCEEDED",
                    message=(
                        f"Room {room.code} in slot {sid} has {len(seats_in_room)} "
                        f"> {room_capacity}."
                    ),
                )
            )
        if not room.is_sick_room:
            depts = {sa.department_id for sa in seats_in_room}
            if len(depts) < min_depts_per_room:
                violations.append(
                    ValidationViolation(
                        rule="MIN_DEPARTMENTS_PER_ROOM",
                        message=(
                            f"Room {room.code} in slot {sid} has {len(depts)} depts "
                            f"(< {min_depts_per_room})."
                        ),
                    )
                )
            grid = {(sa.seat_row, sa.seat_col): sa.department_id for sa in seats_in_room}
            for (r, c), dept_id in grid.items():
                if grid.get((r + 1, c)) == dept_id or grid.get((r, c + 1)) == dept_id:
                    violations.append(
                        ValidationViolation(
                            rule="DEPARTMENT_ADJACENCY_VIOLATION",
                            message=(
                                f"Adjacent same-department ({dept_id}) seats in room {room.code} "
                                f"slot {sid} near ({r},{c})."
                            ),
                        )
                    )

    # 4. Faculty coverage, reserves, availability, and quotas
    checks_run.append("FACULTY_DUTIES_QUOTAS_AVAILABILITY")
    active_slots = {ea.exam_slot_id for ea in exam_assigns if ea.exam_slot_id not in excluded_slots}
    used_rooms_by_slot: dict[int, set[int]] = {}
    for ra in room_assigns:
        used_rooms_by_slot.setdefault(ra.exam_slot_id, set()).add(ra.room_id)
    for sid, rid in room_slot_seats:
        used_rooms_by_slot.setdefault(sid, set()).add(rid)

    fac_per_slot_room: Counter[tuple[int, int]] = Counter()
    reserve_per_slot: Counter[int] = Counter()
    fac_duty_counts: Counter[int] = Counter()
    fac_seen_slot: set[tuple[int, int]] = set()

    for fa in faculty_assigns:
        if (fa.faculty_id, fa.exam_slot_id) in fac_seen_slot:
            violations.append(
                ValidationViolation(
                    rule="FACULTY_SIMULTANEOUS_DUTY",
                    message=(
                        f"Faculty {fa.faculty_id} assigned multiple duties "
                        f"in slot {fa.exam_slot_id}."
                    ),
                )
            )
        fac_seen_slot.add((fa.faculty_id, fa.exam_slot_id))
        fac_duty_counts[fa.faculty_id] += 1

        fac = all_faculty.get(fa.faculty_id)
        if fac is None or not fac.is_active or fa.faculty_id in excluded_faculty:
            violations.append(
                ValidationViolation(
                    rule="INVALID_FACULTY_ASSIGNMENT",
                    message=(
                        f"Faculty assignment uses missing, inactive, or excluded profile "
                        f"{fa.faculty_id}."
                    ),
                )
            )
        if fac is not None and fa.exam_slot_id in unavail_slots_by_user.get(fac.user_id, set()):
            violations.append(
                ValidationViolation(
                    rule="FACULTY_UNAVAILABLE",
                    message=(
                        f"Faculty {fac.employee_code} assigned in unavailable slot "
                        f"{fa.exam_slot_id}."
                    ),
                )
            )
        if fa.is_reserve:
            reserve_per_slot[fa.exam_slot_id] += 1
        elif fa.room_id is not None:
            fac_per_slot_room[(fa.exam_slot_id, fa.room_id)] += 1

    req_reserve = int(policy_snap["reserve_faculty_per_slot"])
    req_sick_fac = int(policy_snap["sick_room_faculty_required"])
    for sid in active_slots:
        if reserve_per_slot[sid] < req_reserve:
            violations.append(
                ValidationViolation(
                    rule="RESERVE_FACULTY_SHORTFALL",
                    message=f"Slot {sid} has {reserve_per_slot[sid]} reserves (< {req_reserve}).",
                )
            )
        for rid in used_rooms_by_slot.get(sid, set()):
            room = rooms[rid]
            needed = req_sick_fac if room.is_sick_room else 1
            if fac_per_slot_room[(sid, rid)] < needed:
                violations.append(
                    ValidationViolation(
                        rule="ROOM_FACULTY_COVERAGE",
                        message=(
                            f"Room {room.code} in slot {sid} has "
                            f"{fac_per_slot_room[(sid, rid)]} faculty (< {needed})."
                        ),
                    )
                )

    f_min = int(policy_snap["faculty_min_duties"])
    f_max_default = int(policy_snap["faculty_max_duties"])
    for fid, fac in faculty_map.items():
        cnt = fac_duty_counts[fid]
        f_max = fac.max_duties_override if fac.max_duties_override is not None else f_max_default
        if cnt < f_min or cnt > f_max:
            violations.append(
                ValidationViolation(
                    rule="FACULTY_QUOTA_VIOLATION",
                    message=(
                        f"Faculty {fac.employee_code} has {cnt} duties "
                        f"(allowed [{f_min}, {f_max}])."
                    ),
                )
            )

    # 5. TA ratio, availability, simultaneous exam conflict, and workload balance
    checks_run.append("TA_RATIO_AVAILABILITY_BALANCE")
    ta_per_slot_room: Counter[tuple[int, int]] = Counter()
    ta_duty_counts: Counter[int] = Counter()
    ta_seen_slot: set[tuple[int, int]] = set()

    for ta_a in ta_assigns:
        if (ta_a.ta_id, ta_a.exam_slot_id) in ta_seen_slot:
            violations.append(
                ValidationViolation(
                    rule="TA_SIMULTANEOUS_DUTY",
                    message=(
                        f"TA {ta_a.ta_id} assigned multiple duties in slot {ta_a.exam_slot_id}."
                    ),
                )
            )
        ta_seen_slot.add((ta_a.ta_id, ta_a.exam_slot_id))
        ta_duty_counts[ta_a.ta_id] += 1

        ta = all_tas.get(ta_a.ta_id)
        if ta is None or not ta.is_active or ta_a.ta_id in excluded_tas:
            violations.append(
                ValidationViolation(
                    rule="INVALID_TA_ASSIGNMENT",
                    message=(
                        f"TA assignment uses missing, inactive, or excluded profile {ta_a.ta_id}."
                    ),
                )
            )
        if ta is not None:
            if ta_a.exam_slot_id in unavail_slots_by_user.get(ta.user_id, set()):
                violations.append(
                    ValidationViolation(
                        rule="TA_UNAVAILABLE",
                        message=(
                            f"TA {ta.ta_code} assigned in unavailable slot {ta_a.exam_slot_id}."
                        ),
                    )
                )
            if ta.student_id and ta_a.exam_slot_id in student_slots.get(ta.student_id, []):
                violations.append(
                    ValidationViolation(
                        rule="TA_SIMULTANEOUS_EXAM_CONFLICT",
                        message=f"TA {ta.ta_code} has an exam in slot {ta_a.exam_slot_id}.",
                    )
                )
        ta_per_slot_room[(ta_a.exam_slot_id, ta_a.room_id)] += 1

    ta_per_stu = int(policy_snap["ta_students_per_ta"])
    ta_min_room = int(policy_snap["ta_min_per_room"])
    req_sick_ta = int(policy_snap["sick_room_ta_required"])
    for sid in active_slots:
        for rid in used_rooms_by_slot.get(sid, set()):
            room = rooms[rid]
            if room.is_sick_room:
                needed_ta = req_sick_ta
            else:
                headcount = len(room_slot_seats.get((sid, rid), []))
                needed_ta = max(ta_min_room, math.ceil(headcount / ta_per_stu)) if headcount else 0
            if ta_per_slot_room[(sid, rid)] < needed_ta:
                violations.append(
                    ValidationViolation(
                        rule="TA_RATIO_SHORTFALL",
                        message=(
                            f"Room {room.code} in slot {sid} has "
                            f"{ta_per_slot_room[(sid, rid)]} TAs (< {needed_ta})."
                        ),
                    )
                )

    ta_max_default = int(policy_snap["ta_max_duties"])
    ta_counts_list = [ta_duty_counts[tid] for tid in ta_map]
    for tid, ta in ta_map.items():
        t_max = ta.max_duties_override if ta.max_duties_override is not None else ta_max_default
        if ta_duty_counts[tid] > t_max:
            violations.append(
                ValidationViolation(
                    rule="TA_QUOTA_EXCEEDED",
                    message=f"TA {ta.ta_code} has {ta_duty_counts[tid]} duties (> {t_max}).",
                )
            )
    if ta_counts_list:
        tol = int(policy_snap["ta_workload_balance_tolerance"])
        if max(ta_counts_list) - min(ta_counts_list) > tol:
            violations.append(
                ValidationViolation(
                    rule="TA_WORKLOAD_IMBALANCE",
                    message=(
                        f"TA duty spread {max(ta_counts_list) - min(ta_counts_list)} "
                        f"exceeds tolerance {tol}."
                    ),
                )
            )

    is_valid = len(violations) == 0
    return ValidationReport(
        is_valid=is_valid,
        status=ValidationStatus.VALID.value if is_valid else ValidationStatus.INVALID.value,
        checks_run=checks_run,
        violations=violations,
    )
