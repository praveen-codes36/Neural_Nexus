"""Independent verification suite for Phase 6 complete resource allocation."""

from __future__ import annotations

from collections import Counter, defaultdict

from engine.allocation.demand import usable_room_capacity
from engine.allocation.models import (
    AllocationConfig,
    AllocationValidationReport,
    ExamRoomAllocation,
    FacultyDutyAssignment,
    ReserveDutyAssignment,
    SickRoomAssignment,
    StudentSeatAssignment,
    TADutyAssignment,
)
from engine.constraints.domain import OptimizationProblem, SeatKey
from engine.scheduling.models import TimetableResult


def validate_allocation(
    problem: OptimizationProblem,
    timetable: TimetableResult,
    *,
    exam_room_allocations: tuple[ExamRoomAllocation, ...],
    student_seat_assignments: tuple[StudentSeatAssignment, ...],
    regular_faculty_roster: tuple[FacultyDutyAssignment, ...],
    reserve_faculty_roster: tuple[ReserveDutyAssignment, ...],
    sick_room_roster: tuple[SickRoomAssignment, ...],
    ta_roster: tuple[TADutyAssignment, ...],
    config: AllocationConfig,
) -> AllocationValidationReport:
    """Independently verify every room, seating, faculty, reserve, sick-room, and TA rule."""
    violations: dict[str, list[str]] = defaultdict(list)
    warnings: list[str] = []

    scheduled_exams = {s.exam_id: s for s in timetable.exam_schedule}
    active_slots = sorted({s.slot_id for s in timetable.exam_schedule})
    active_slot_set = set(active_slots)
    accessible_rooms = set(problem.seating.accessible_room_ids)

    # ------------------------------------------------------------------
    # A & B. Room Allocation & Physical Seating Checks
    # ------------------------------------------------------------------
    seats_by_room_slot: dict[tuple[str, str], list[StudentSeatAssignment]] = defaultdict(list)
    seat_occupant_by_slot_key: dict[tuple[str, SeatKey], StudentSeatAssignment] = {}
    seated_exam_students: dict[str, set[str]] = defaultdict(set)
    room_exam_student_counts: dict[tuple[str, str, str], int] = Counter()

    for s_assign in student_seat_assignments:
        key: SeatKey = (s_assign.room_id, s_assign.seat_id)
        if s_assign.exam_id not in scheduled_exams:
            violations["seating"].append(
                f"Seated student {s_assign.student_id} for unscheduled exam {s_assign.exam_id}."
            )
            continue

        sched = scheduled_exams[s_assign.exam_id]
        if s_assign.slot_id != sched.slot_id or s_assign.date != sched.date:
            violations["seating"].append(
                f"Seat assignment for {s_assign.student_id}/{s_assign.exam_id} has slot "
                f"{s_assign.slot_id}/{s_assign.date}, expected {sched.slot_id}/{sched.date}."
            )

        if s_assign.student_id in seated_exam_students[s_assign.exam_id]:
            violations["seating"].append(
                f"Duplicate seat assignment for student {s_assign.student_id} in exam {s_assign.exam_id}."
            )
        seated_exam_students[s_assign.exam_id].add(s_assign.student_id)

        enrolled = problem.conflicts.exam_to_students.get(s_assign.exam_id, set())
        if s_assign.student_id not in enrolled:
            violations["seating"].append(
                f"Student {s_assign.student_id} is not registered for exam {s_assign.exam_id}."
            )

        if s_assign.room_id not in problem.seating.regular_room_ids:
            violations["rooms"].append(
                f"Student {s_assign.student_id} seated in non-regular room {s_assign.room_id}."
            )

        seat_spec = problem.seating.seats_by_key.get(key)
        if seat_spec is None:
            violations["seating"].append(
                f"Unknown composite seat ({s_assign.room_id}, {s_assign.seat_id})."
            )
        elif seat_spec.row != s_assign.row or seat_spec.column != s_assign.column:
            violations["seating"].append(
                f"Seat coordinate mismatch for {key}: got ({s_assign.row}, {s_assign.column}), "
                f"expected ({seat_spec.row}, {seat_spec.column})."
            )

        slot_seat_key = (s_assign.slot_id, key)
        if slot_seat_key in seat_occupant_by_slot_key:
            other = seat_occupant_by_slot_key[slot_seat_key]
            violations["seating"].append(
                f"Seat {key} in slot {s_assign.slot_id} double-booked to "
                f"{other.student_id} and {s_assign.student_id}."
            )
        seat_occupant_by_slot_key[slot_seat_key] = s_assign

        student_spec = problem.students.get(s_assign.student_id)
        if student_spec is None:
            violations["seating"].append(f"Unknown student_id {s_assign.student_id}.")
        else:
            if student_spec.department != s_assign.department:
                violations["seating"].append(
                    f"Department mismatch for {s_assign.student_id}: got {s_assign.department}, "
                    f"expected {student_spec.department}."
                )
            if (
                student_spec.requires_ground_floor
                and s_assign.room_id not in accessible_rooms
            ):
                violations["accessibility"].append(
                    f"Ground-floor student {s_assign.student_id} assigned to upper-floor room "
                    f"{s_assign.room_id}."
                )

        seats_by_room_slot[(s_assign.slot_id, s_assign.room_id)].append(s_assign)
        room_exam_student_counts[(s_assign.slot_id, s_assign.room_id, s_assign.exam_id)] += 1

    # Verify every registered student of every scheduled exam is seated.
    total_registrations_expected = 0
    for exam_id in sorted(scheduled_exams):
        enrolled = problem.conflicts.exam_to_students.get(exam_id, set())
        total_registrations_expected += len(enrolled)
        missing = enrolled - seated_exam_students.get(exam_id, set())
        if missing:
            violations["seating"].append(
                f"Exam {exam_id} has {len(missing)} unseated registered students (sample: {sorted(missing)[:3]})."
            )

    # Verify ExamRoomAllocation summaries match seatings and room rules.
    alloc_by_key: dict[tuple[str, str, str], ExamRoomAllocation] = {}
    room_slot_exams: dict[tuple[str, str], set[str]] = defaultdict(set)
    for er in exam_room_allocations:
        k = (er.slot_id, er.room_id, er.exam_id)
        if k in alloc_by_key:
            violations["rooms"].append(f"Duplicate ExamRoomAllocation for {k}.")
        alloc_by_key[k] = er
        room_slot_exams[(er.slot_id, er.room_id)].add(er.exam_id)

        if er.room_id not in problem.seating.regular_room_ids:
            violations["rooms"].append(f"Non-regular room {er.room_id} in ExamRoomAllocation.")
        if er.slot_id not in problem.seating.room_to_available_slots.get(er.room_id, ()):
            violations["rooms"].append(
                f"Room {er.room_id} allocated in unavailable slot {er.slot_id}."
            )
        actual_seated = room_exam_student_counts.get(k, 0)
        actual_room_occ = len(seats_by_room_slot.get((er.slot_id, er.room_id), ()))
        if er.student_count != actual_seated or er.occupied_seat_count != actual_room_occ:
            violations["rooms"].append(
                f"ExamRoomAllocation count mismatch for {k}: er.student_count={er.student_count} "
                f"(actual {actual_seated}), er.occupied_seat_count={er.occupied_seat_count} (actual room {actual_room_occ})."
            )

    for k, cnt in room_exam_student_counts.items():
        if k not in alloc_by_key:
            violations["rooms"].append(
                f"Missing ExamRoomAllocation entry for seated group {k} ({cnt} students)."
            )

    active_room_slots = sorted(seats_by_room_slot.keys())
    for slot_id, room_id in active_room_slots:
        assigned = seats_by_room_slot[(slot_id, room_id)]
        room_spec = problem.seating.rooms_by_id.get(room_id)
        if room_spec is not None:
            usable_cap = usable_room_capacity(problem, room_id)
            if len(assigned) > usable_cap:
                violations["rooms"].append(
                    f"Room {room_id} in slot {slot_id} exceeds capacity: {len(assigned)} > {usable_cap}."
                )
        if slot_id not in problem.seating.room_to_available_slots.get(room_id, ()):
            violations["rooms"].append(
                f"Active room {room_id} in slot {slot_id} is unavailable in room_availability."
            )

        exams_here = {a.exam_id for a in assigned}
        if not config.allow_multi_exam_per_room and len(exams_here) > 1:
            violations["rooms"].append(
                f"Room {room_id} in slot {slot_id} hosts multiple exams {sorted(exams_here)} "
                f"with allow_multi_exam_per_room=False."
            )

        depts_here = {a.department for a in assigned}
        if len(depts_here) < problem.seating.min_departments_per_regular_room:
            violations["rooms"].append(
                f"Room {room_id} in slot {slot_id} has {len(depts_here)} department(s) "
                f"({sorted(depts_here)}), below required {problem.seating.min_departments_per_regular_room}."
            )

        # Check horizontal and vertical adjacency explicitly (same room, same slot).
        for a in assigned:
            sk: SeatKey = (a.room_id, a.seat_id)
            neighbors = (
                problem.seating.horizontal_neighbors.get(sk, ())
                + problem.seating.vertical_neighbors.get(sk, ())
            )
            for nb_key in neighbors:
                other = seat_occupant_by_slot_key.get((slot_id, nb_key))
                if other is not None and other.department == a.department:
                    if sk < nb_key:
                        violations["seating"].append(
                            f"Same-department adjacency violation in ({slot_id}, {room_id}): "
                            f"{sk} ({a.student_id}, {a.department}) adjacent to "
                            f"{nb_key} ({other.student_id}, {other.department})."
                        )

    # ------------------------------------------------------------------
    # C. Regular Faculty Validation
    # ------------------------------------------------------------------
    active_room_slot_set = set(active_room_slots)
    faculty_duty_slots: dict[str, list[tuple[str, str]]] = defaultdict(list)
    reg_duties_by_person: dict[str, int] = Counter()
    reg_duties_by_room_slot: dict[tuple[str, str], list[FacultyDutyAssignment]] = defaultdict(list)

    for f_assign in regular_faculty_roster:
        pid = f_assign.person_id
        person = problem.staffing.personnel_by_id.get(pid)
        if person is None or pid not in problem.staffing.faculty_ids:
            violations["faculty"].append(f"Regular faculty duty assigned to non-faculty {pid}.")
            continue
        if (f_assign.slot_id, f_assign.room_id) not in active_room_slot_set:
            violations["faculty"].append(
                f"Faculty {pid} assigned to inactive room ({f_assign.slot_id}, {f_assign.room_id})."
            )
        if f_assign.slot_id not in problem.eligibility.personnel_eligible_regular_slots.get(pid, ()):
            violations["faculty"].append(
                f"Faculty {pid} unavailable/ineligible for regular duty in slot {f_assign.slot_id}."
            )
        if person.requires_ground_floor and f_assign.room_id not in accessible_rooms:
            violations["accessibility"].append(
                f"Ground-floor faculty {pid} assigned to upper-floor room {f_assign.room_id}."
            )
        reg_duties_by_room_slot[(f_assign.slot_id, f_assign.room_id)].append(f_assign)
        reg_duties_by_person[pid] += 1
        faculty_duty_slots[pid].append((f_assign.slot_id, f"regular:{f_assign.room_id}"))

    for rs in active_room_slots:
        assigned_f = reg_duties_by_room_slot.get(rs, [])
        if len(assigned_f) != problem.staffing.faculty_per_regular_room:
            violations["faculty"].append(
                f"Active room {rs} has {len(assigned_f)} regular faculty, expected "
                f"{problem.staffing.faculty_per_regular_room}."
            )

    # ------------------------------------------------------------------
    # D. Reserve Faculty Validation
    # ------------------------------------------------------------------
    reserve_by_slot: dict[str, list[ReserveDutyAssignment]] = defaultdict(list)
    res_duties_by_person: dict[str, int] = Counter()
    for r_assign in reserve_faculty_roster:
        pid = r_assign.person_id
        if pid not in problem.staffing.faculty_ids:
            violations["reserve"].append(f"Reserve duty assigned to non-faculty {pid}.")
            continue
        if r_assign.slot_id not in active_slot_set:
            violations["reserve"].append(
                f"Reserve duty for {pid} in non-active slot {r_assign.slot_id}."
            )
        if r_assign.slot_id not in problem.eligibility.personnel_eligible_reserve_slots.get(pid, ()):
            violations["reserve"].append(
                f"Faculty {pid} ineligible for reserve duty in slot {r_assign.slot_id}."
            )
        if r_assign.reserve_base_room_id != problem.staffing.reserve_base_room_id:
            violations["reserve"].append(
                f"Reserve base room mismatch for {pid}: got {r_assign.reserve_base_room_id}, "
                f"expected {problem.staffing.reserve_base_room_id}."
            )
        reserve_by_slot[r_assign.slot_id].append(r_assign)
        res_duties_by_person[pid] += 1
        faculty_duty_slots[pid].append((r_assign.slot_id, "reserve"))

    for slot_id in active_slots:
        cnt = len(reserve_by_slot.get(slot_id, []))
        if cnt < problem.staffing.min_reserve_faculty_per_active_slot:
            violations["reserve"].append(
                f"Active slot {slot_id} has {cnt} reserve faculty, below minimum "
                f"{problem.staffing.min_reserve_faculty_per_active_slot}."
            )
        if cnt > problem.staffing.max_reserve_faculty_per_active_slot:
            violations["reserve"].append(
                f"Active slot {slot_id} has {cnt} reserve faculty, above maximum "
                f"{problem.staffing.max_reserve_faculty_per_active_slot}."
            )

    # ------------------------------------------------------------------
    # E. Sick-Room Validation
    # ------------------------------------------------------------------
    sick_by_slot: dict[str, list[SickRoomAssignment]] = defaultdict(list)
    sick_duties_by_person: dict[str, int] = Counter()
    for sr_assign in sick_room_roster:
        pid = sr_assign.person_id
        person = problem.staffing.personnel_by_id.get(pid)
        if person is None or pid not in problem.staffing.faculty_ids:
            violations["sick_room"].append(f"Sick-room duty assigned to non-faculty {pid}.")
            continue
        if sr_assign.slot_id not in active_slot_set:
            violations["sick_room"].append(
                f"Sick-room duty for {pid} in non-active slot {sr_assign.slot_id}."
            )
        if sr_assign.sick_room_id not in problem.seating.sick_room_ids:
            violations["sick_room"].append(
                f"Sick-room duty references non-sick room {sr_assign.sick_room_id}."
            )
        if sr_assign.slot_id not in problem.seating.room_to_available_slots.get(sr_assign.sick_room_id, ()):
            violations["sick_room"].append(
                f"Sick room {sr_assign.sick_room_id} unavailable in slot {sr_assign.slot_id}."
            )
        if sr_assign.slot_id not in problem.eligibility.personnel_eligible_sick_slots.get(pid, ()):
            violations["sick_room"].append(
                f"Faculty {pid} ineligible/unavailable for sick room in slot {sr_assign.slot_id}."
            )
        if person.requires_ground_floor and sr_assign.sick_room_id not in accessible_rooms:
            violations["accessibility"].append(
                f"Ground-floor faculty {pid} assigned to non-ground-floor sick room {sr_assign.sick_room_id}."
            )
        sick_by_slot[sr_assign.slot_id].append(sr_assign)
        sick_duties_by_person[pid] += 1
        faculty_duty_slots[pid].append((sr_assign.slot_id, f"sick:{sr_assign.sick_room_id}"))

    for slot_id in active_slots:
        cnt = len(sick_by_slot.get(slot_id, []))
        if cnt != problem.staffing.faculty_per_sick_room:
            violations["sick_room"].append(
                f"Active slot {slot_id} has {cnt} sick-room faculty, expected "
                f"{problem.staffing.faculty_per_sick_room}."
            )

    # Simultaneous faculty duty check + exact/bounded quota checks.
    for pid in problem.staffing.faculty_ids:
        slot_counts = Counter(slot_id for slot_id, _ in faculty_duty_slots.get(pid, []))
        for slot_id, cnt in slot_counts.items():
            if cnt > 1:
                labels = [lbl for s, lbl in faculty_duty_slots[pid] if s == slot_id]
                violations["faculty"].append(
                    f"Faculty {pid} double-booked in slot {slot_id}: {labels}."
                )

        spec = problem.staffing.personnel_by_id[pid]
        effective_reg = reg_duties_by_person.get(pid, 0) + (
            sick_duties_by_person.get(pid, 0)
            if problem.staffing.sick_room_duty_counts_as_regular
            else 0
        )
        if spec.regular_quota is not None:
            if config.exact_faculty_quotas and effective_reg != spec.regular_quota:
                violations["faculty"].append(
                    f"Faculty {pid} regular+sick duty count={effective_reg}, expected exact quota {spec.regular_quota}."
                )
            elif not config.exact_faculty_quotas and effective_reg > spec.regular_quota:
                violations["faculty"].append(
                    f"Faculty {pid} regular+sick duty count={effective_reg}, exceeds quota {spec.regular_quota}."
                )

        res_cnt = res_duties_by_person.get(pid, 0)
        if config.exact_faculty_quotas and res_cnt != spec.reserve_quota:
            violations["reserve"].append(
                f"Faculty {pid} reserve duty count={res_cnt}, expected exact quota {spec.reserve_quota}."
            )
        elif not config.exact_faculty_quotas and res_cnt > spec.reserve_quota:
            violations["reserve"].append(
                f"Faculty {pid} reserve duty count={res_cnt}, exceeds quota {spec.reserve_quota}."
            )

    # ------------------------------------------------------------------
    # F. Teaching Assistant Validation
    # ------------------------------------------------------------------
    ta_duties_by_room_slot: dict[tuple[str, str], list[TADutyAssignment]] = defaultdict(list)
    ta_duty_slots: dict[str, list[str]] = defaultdict(list)
    ta_count_by_person: dict[str, int] = {tid: 0 for tid in problem.staffing.teaching_assistant_ids}

    for ta_assign in ta_roster:
        tid = ta_assign.person_id
        person = problem.staffing.personnel_by_id.get(tid)
        if person is None or tid not in problem.staffing.teaching_assistant_ids:
            violations["ta"].append(f"TA duty assigned to non-TA {tid}.")
            continue
        is_sick_ta = ta_assign.room_id in problem.seating.sick_room_ids
        if not is_sick_ta and (ta_assign.slot_id, ta_assign.room_id) not in active_room_slot_set:
            violations["ta"].append(
                f"TA {tid} assigned to inactive room ({ta_assign.slot_id}, {ta_assign.room_id})."
            )
        elig_slots = (
            problem.eligibility.personnel_eligible_sick_slots.get(tid, ())
            if is_sick_ta
            else problem.eligibility.personnel_eligible_regular_slots.get(tid, ())
        )
        if ta_assign.slot_id not in elig_slots:
            violations["ta"].append(
                f"TA {tid} unavailable/ineligible in slot {ta_assign.slot_id}."
            )
        if person.requires_ground_floor and ta_assign.room_id not in accessible_rooms:
            violations["accessibility"].append(
                f"Ground-floor TA {tid} assigned to upper-floor room {ta_assign.room_id}."
            )
        ta_duties_by_room_slot[(ta_assign.slot_id, ta_assign.room_id)].append(ta_assign)
        ta_duty_slots[tid].append(ta_assign.slot_id)
        ta_count_by_person[tid] += 1

    for slot_id, room_id in active_room_slots:
        req = problem.seating.room_required_tas[room_id]
        got = len(ta_duties_by_room_slot.get((slot_id, room_id), []))
        if got != req:
            violations["ta"].append(
                f"Room ({slot_id}, {room_id}) has {got} TAs, expected ceiling(cap/25)={req}."
            )

    for tid in problem.staffing.teaching_assistant_ids:
        sc = Counter(ta_duty_slots.get(tid, []))
        for slot_id, cnt in sc.items():
            if cnt > 1:
                violations["ta"].append(f"TA {tid} assigned multiple rooms ({cnt}) in slot {slot_id}.")

    for ta_assign in ta_roster:
        tid = ta_assign.person_id
        if tid in ta_count_by_person and ta_assign.workload_total != ta_count_by_person[tid]:
            violations["ta"].append(
                f"TA {tid} workload_total={ta_assign.workload_total} != actual duty count {ta_count_by_person[tid]}."
            )

    if ta_count_by_person:
        min_ta_w = min(ta_count_by_person.values())
        max_ta_w = max(ta_count_by_person.values())
        if max_ta_w - min_ta_w > problem.staffing.ta_max_workload_difference:
            violations["ta"].append(
                f"TA workload fairness violated: max={max_ta_w}, min={min_ta_w}, "
                f"diff={max_ta_w - min_ta_w} > {problem.staffing.ta_max_workload_difference}."
            )

    clean_violations = {k: v for k, v in sorted(violations.items()) if v}
    return AllocationValidationReport(
        is_valid=len(clean_violations) == 0,
        total_scheduled_exams=len(scheduled_exams),
        total_registrations_seated=len(student_seat_assignments),
        total_active_regular_rooms=len(active_room_slots),
        total_seat_assignments=len(student_seat_assignments),
        total_regular_faculty_assignments=len(regular_faculty_roster),
        total_reserve_assignments=len(reserve_faculty_roster),
        total_sick_room_assignments=len(sick_room_roster),
        total_ta_assignments=len(ta_roster),
        violations_by_category=clean_violations,
        warnings=warnings,
    )
