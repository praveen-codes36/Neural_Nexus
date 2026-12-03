import hashlib
import json

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.academic import Course, Registration, Student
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
from app.solvers.types import (
    CourseInput,
    FacultyInput,
    InfeasibilityFinding,
    PolicySnapshot,
    RoomInput,
    SlotInput,
    SolverDataset,
    StudentInput,
    TAInput,
)


def ingest_semester_dataset(
    db: Session,
    *,
    semester_id: int,
    pinned_course_slots: dict[int, int] | None = None,
) -> tuple[SolverDataset | None, list[InfeasibilityFinding]]:
    """Stage 0: Load immutable solver snapshot from DB and run structural sanity checks."""
    findings: list[InfeasibilityFinding] = []

    policy_row = db.scalars(
        select(PolicyConfig).where(PolicyConfig.semester_id == semester_id)
    ).first()
    if policy_row is None:
        findings.append(
            InfeasibilityFinding(
                stage="INGEST",
                code="MISSING_POLICY_CONFIG",
                message=f"No PolicyConfig exists for semester_id={semester_id}.",
            )
        )
        return None, findings

    policy = PolicySnapshot(
        max_exams_per_student_per_day=policy_row.max_exams_per_student_per_day,
        min_prep_gap_slots=policy_row.min_prep_gap_slots,
        enforce_prep_gap_hard=policy_row.enforce_prep_gap_hard,
        min_departments_per_room=policy_row.min_departments_per_room,
        faculty_min_duties=policy_row.faculty_min_duties,
        faculty_max_duties=policy_row.faculty_max_duties,
        forbid_own_course_invigilation=policy_row.forbid_own_course_invigilation,
        reserve_faculty_per_slot=policy_row.reserve_faculty_per_slot,
        ta_students_per_ta=policy_row.ta_students_per_ta,
        ta_min_per_room=policy_row.ta_min_per_room,
        ta_max_duties=policy_row.ta_max_duties,
        ta_workload_balance_tolerance=policy_row.ta_workload_balance_tolerance,
        sick_room_faculty_required=policy_row.sick_room_faculty_required,
        sick_room_ta_required=policy_row.sick_room_ta_required,
        pwd_require_ground_floor=policy_row.pwd_require_ground_floor,
        solver_time_limit_seconds=policy_row.solver_time_limit_seconds,
    )

    course_rows = list(
        db.scalars(
            select(Course)
            .where(
                Course.semester_id == semester_id,
                Course.is_active.is_(True),
                Course.is_exam_required.is_(True),
            )
            .order_by(Course.id)
        ).all()
    )
    if not course_rows:
        findings.append(
            InfeasibilityFinding(
                stage="INGEST",
                code="NO_EXAM_COURSES",
                message="No active exam-required courses found for this semester.",
            )
        )

    day_rows = {
        d.id: d
        for d in db.scalars(
            select(ExamDay).where(ExamDay.semester_id == semester_id, ExamDay.is_active.is_(True))
        ).all()
    }
    slot_rows = list(
        db.scalars(
            select(ExamSlot).where(
                ExamSlot.exam_day_id.in_(day_rows.keys()), ExamSlot.is_active.is_(True)
            )
        ).all()
    )
    slot_rows.sort(key=lambda s: (day_rows[s.exam_day_id].day_index, s.slot_order, s.id))
    slots: dict[int, SlotInput] = {}
    for g_idx, s in enumerate(slot_rows):
        d = day_rows[s.exam_day_id]
        slots[s.id] = SlotInput(
            id=s.id,
            exam_day_id=d.id,
            exam_date=d.exam_date,
            day_index=d.day_index,
            slot_code=s.slot_code,
            start_time=s.start_time,
            end_time=s.end_time,
            slot_order=s.slot_order,
            global_order=g_idx,
        )
    if not slots:
        findings.append(
            InfeasibilityFinding(
                stage="INGEST",
                code="NO_EXAM_SLOTS",
                message="No active exam slots configured for this semester.",
            )
        )

    room_rows = list(
        db.scalars(select(Room).where(Room.is_active.is_(True)).order_by(Room.id)).all()
    )
    rooms: dict[int, RoomInput] = {}
    for r in room_rows:
        if r.rows * r.cols < r.regular_capacity:
            findings.append(
                InfeasibilityFinding(
                    stage="INGEST",
                    code="INVALID_ROOM_GRID",
                    message=f"Room {r.code} has rows*cols < regular_capacity.",
                    details={"room_id": r.id, "room_code": r.code},
                )
            )
        usable_seats: tuple[tuple[int, int], ...] | None = None
        accessible_seats: tuple[tuple[int, int], ...] | None = None
        if r.seat_layout_json is not None:
            configured_usable: list[tuple[int, int]] = []
            configured_accessible: list[tuple[int, int]] = []
            configured_coordinates: set[tuple[int, int]] = set()
            layout_valid = (
                isinstance(r.seat_layout_json, list) and len(r.seat_layout_json) == r.rows * r.cols
            )
            for item in r.seat_layout_json if isinstance(r.seat_layout_json, list) else []:
                if not isinstance(item, dict):
                    layout_valid = False
                    continue
                row = item.get("row")
                column = item.get("column")
                if (
                    not isinstance(row, int)
                    or isinstance(row, bool)
                    or not isinstance(column, int)
                    or isinstance(column, bool)
                    or not 1 <= row <= r.rows
                    or not 1 <= column <= r.cols
                ):
                    layout_valid = False
                    continue
                coordinate = (row - 1, column - 1)
                if coordinate in configured_coordinates:
                    layout_valid = False
                configured_coordinates.add(coordinate)
                if item.get("usable") is True:
                    configured_usable.append(coordinate)
                    if item.get("accessible") is True:
                        configured_accessible.append(coordinate)
            if len(configured_usable) != r.regular_capacity:
                layout_valid = False
            if not layout_valid:
                findings.append(
                    InfeasibilityFinding(
                        stage="INGEST",
                        code="INVALID_ROOM_SEAT_LAYOUT",
                        message=f"Room {r.code} has an invalid or inconsistent seat layout.",
                        details={"room_id": r.id, "room_code": r.code},
                    )
                )
            usable_seats = tuple(configured_usable)
            accessible_seats = tuple(configured_accessible)
        rooms[r.id] = RoomInput(
            id=r.id,
            code=r.code,
            building=r.building,
            floor=r.floor,
            rows=r.rows,
            cols=r.cols,
            regular_capacity=r.regular_capacity,
            is_ground_floor=r.is_ground_floor,
            is_accessible=r.is_accessible,
            is_sick_room=r.is_sick_room,
            usable_seat_coordinates=usable_seats,
            accessible_seat_coordinates=accessible_seats,
        )

    student_rows = list(
        db.scalars(
            select(Student)
            .where(Student.semester_id == semester_id, Student.is_active.is_(True))
            .order_by(Student.id)
        ).all()
    )
    students = {
        s.id: StudentInput(
            id=s.id,
            roll_number=s.roll_number,
            department_id=s.department_id,
            is_pwd=s.is_pwd,
            requires_ground_floor=s.requires_ground_floor,
            requires_sick_room=s.requires_sick_room,
        )
        for s in student_rows
    }

    courses = {
        c.id: CourseInput(
            id=c.id,
            code=c.code,
            department_id=c.department_id,
            exam_duration_minutes=c.exam_duration_minutes,
        )
        for c in course_rows
    }

    reg_rows = list(
        db.scalars(
            select(Registration)
            .where(Registration.semester_id == semester_id, Registration.is_eligible.is_(True))
            .order_by(Registration.id)
        ).all()
    )
    reg_map: dict[int, set[int]] = {cid: set() for cid in courses}
    for reg in reg_rows:
        if reg.course_id in reg_map and reg.student_id in students:
            reg_map[reg.course_id].add(reg.student_id)
    registrations = {cid: frozenset(sids) for cid, sids in reg_map.items()}

    # Approved unavailability requests
    unavail_rows = list(
        db.scalars(
            select(AvailabilityRequest).where(
                AvailabilityRequest.status == AvailabilityStatus.APPROVED.value,
                AvailabilityRequest.is_available.is_(False),
                AvailabilityRequest.exam_slot_id.in_(slots.keys() or [-1]),
            )
        ).all()
    )
    unavail_by_user: dict[int, set[int]] = {}
    for req in unavail_rows:
        unavail_by_user.setdefault(req.user_id, set()).add(req.exam_slot_id)

    faculty_rows = list(
        db.scalars(
            select(FacultyProfile)
            .where(FacultyProfile.is_active.is_(True))
            .order_by(FacultyProfile.id)
        ).all()
    )
    faculty = {
        f.id: FacultyInput(
            id=f.id,
            user_id=f.user_id,
            employee_code=f.employee_code,
            department_id=f.department_id,
            max_duties_override=f.max_duties_override,
            unavailable_slot_ids=frozenset(unavail_by_user.get(f.user_id, set())),
        )
        for f in faculty_rows
    }

    ta_rows = list(
        db.scalars(
            select(TAProfile).where(TAProfile.is_active.is_(True)).order_by(TAProfile.id)
        ).all()
    )
    tas = {
        t.id: TAInput(
            id=t.id,
            user_id=t.user_id,
            ta_code=t.ta_code,
            department_id=t.department_id,
            student_id=t.student_id,
            max_duties_override=t.max_duties_override,
            unavailable_slot_ids=frozenset(unavail_by_user.get(t.user_id, set())),
        )
        for t in ta_rows
    }

    if findings:
        return None, findings

    checksum_payload = {
        "semester_id": semester_id,
        "courses": sorted(courses.keys()),
        "students": sorted(students.keys()),
        "registrations": {str(k): sorted(v) for k, v in sorted(registrations.items())},
        "rooms": {
            str(room_id): {
                "rows": room.rows,
                "cols": room.cols,
                "regular_capacity": room.regular_capacity,
                "is_ground_floor": room.is_ground_floor,
                "is_accessible": room.is_accessible,
                "is_sick_room": room.is_sick_room,
                "usable_seat_coordinates": room.usable_seat_coordinates,
                "accessible_seat_coordinates": room.accessible_seat_coordinates,
            }
            for room_id, room in sorted(rooms.items())
        },
        "slots": sorted(slots.keys()),
        "faculty": sorted(faculty.keys()),
        "tas": sorted(tas.keys()),
    }
    checksum = hashlib.sha256(
        json.dumps(checksum_payload, sort_keys=True).encode("utf-8")
    ).hexdigest()

    return (
        SolverDataset(
            semester_id=semester_id,
            dataset_checksum=checksum,
            policy=policy,
            courses=courses,
            students=students,
            registrations=registrations,
            rooms=rooms,
            slots=slots,
            faculty=faculty,
            tas=tas,
            pinned_course_slots=pinned_course_slots or {},
        ),
        [],
    )
