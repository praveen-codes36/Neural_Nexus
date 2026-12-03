import ast
from datetime import date, time
from pathlib import Path

from sqlalchemy.orm import Session

from app.models.academic import Course, Department, Registration, Semester, Student
from app.models.auth import RoleName, User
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
    ScheduleRun,
    ScheduleVersion,
    SeatAssignment,
    TAAssignment,
)
from app.permissions.seed import ensure_rbac_seeded
from app.solvers.ingest import ingest_semester_dataset
from app.solvers.pipeline import run_solver_pipeline
from app.validators.independent_validator import validate_schedule_version


def _build_persisted_valid_version(db: Session) -> tuple[int, dict[str, int]]:
    ensure_rbac_seeded(db)
    from app.repositories.auth_repo import AuthRepository

    fac_role = AuthRepository.get_role_by_name(db, RoleName.FACULTY.value)
    ta_role = AuthRepository.get_role_by_name(db, RoleName.TEACHING_ASSISTANT.value)
    stu_role = AuthRepository.get_role_by_name(db, RoleName.STUDENT.value)
    assert fac_role and ta_role and stu_role

    d1 = Department(code="CSE", name="CS")
    d2 = Department(code="ECE", name="EC")
    sem = Semester(
        code="FALL26", name="Fall 26", start_date=date(2026, 12, 1), end_date=date(2026, 12, 10)
    )
    db.add_all([d1, d2, sem])
    db.flush()

    pol = PolicyConfig(
        semester_id=sem.id,
        max_exams_per_student_per_day=1,
        min_prep_gap_slots=0,
        enforce_prep_gap_hard=False,
        min_departments_per_room=2,
        faculty_min_duties=0,
        faculty_max_duties=4,
        reserve_faculty_per_slot=1,
        ta_students_per_ta=10,
        ta_min_per_room=1,
        ta_max_duties=4,
        ta_workload_balance_tolerance=2,
        sick_room_faculty_required=1,
        sick_room_ta_required=1,
        pwd_require_ground_floor=True,
    )
    db.add(pol)

    c1 = Course(code="CS101", title="Algo", department_id=d1.id, semester_id=sem.id)
    c2 = Course(code="EC101", title="Circ", department_id=d2.id, semester_id=sem.id)
    db.add_all([c1, c2])
    db.flush()

    u_ta_stu = User(
        email="tastu@uni.edu", full_name="TA Stu", password_hash="x", role_id=stu_role.id
    )
    db.add(u_ta_stu)
    db.flush()

    s1 = Student(
        roll_number="CS1",
        full_name="S1",
        department_id=d1.id,
        semester_id=sem.id,
        is_pwd=True,
        requires_ground_floor=True,
    )
    s2 = Student(roll_number="CS2", full_name="S2", department_id=d1.id, semester_id=sem.id)
    s3 = Student(roll_number="EC1", full_name="S3", department_id=d2.id, semester_id=sem.id)
    s4 = Student(
        roll_number="EC2",
        full_name="S4",
        department_id=d2.id,
        semester_id=sem.id,
        requires_sick_room=True,
    )
    db.add_all([s1, s2, s3, s4])
    db.flush()

    db.add_all(
        [
            Registration(student_id=s1.id, course_id=c1.id, semester_id=sem.id),
            Registration(student_id=s2.id, course_id=c1.id, semester_id=sem.id),
            Registration(student_id=s3.id, course_id=c2.id, semester_id=sem.id),
            Registration(student_id=s4.id, course_id=c2.id, semester_id=sem.id),
        ]
    )

    r_gf = Room(
        code="GF-1",
        building="Main",
        floor=0,
        rows=2,
        cols=3,
        regular_capacity=6,
        is_ground_floor=True,
        is_accessible=True,
        is_sick_room=False,
    )
    r_up = Room(
        code="UP-2",
        building="Main",
        floor=2,
        rows=2,
        cols=3,
        regular_capacity=6,
        is_ground_floor=False,
        is_accessible=False,
        is_sick_room=False,
    )
    r_sick = Room(
        code="SICK-1",
        building="Med",
        floor=0,
        rows=1,
        cols=2,
        regular_capacity=2,
        is_ground_floor=True,
        is_accessible=True,
        is_sick_room=True,
    )
    db.add_all([r_gf, r_up, r_sick])

    day = ExamDay(semester_id=sem.id, exam_date=date(2026, 12, 2), day_index=0)
    db.add(day)
    db.flush()
    slot = ExamSlot(
        exam_day_id=day.id,
        slot_code="AM",
        start_time=time(9, 0),
        end_time=time(12, 0),
        slot_order=0,
    )
    db.add(slot)
    db.flush()

    f_users = [
        User(email=f"f{i}@uni.edu", full_name=f"F{i}", password_hash="x", role_id=fac_role.id)
        for i in range(4)
    ]
    t_users = [
        User(email=f"t{i}@uni.edu", full_name=f"T{i}", password_hash="x", role_id=ta_role.id)
        for i in range(2)
    ]
    db.add_all(f_users + t_users)
    db.flush()

    facs = [
        FacultyProfile(user_id=u.id, employee_code=f"FAC{i}", department_id=d1.id)
        for i, u in enumerate(f_users)
    ]
    tas = [
        TAProfile(
            user_id=u.id,
            ta_code=f"TA{i}",
            department_id=d1.id,
            student_id=s3.id if i == 1 else None,
        )
        for i, u in enumerate(t_users)
    ]
    db.add_all(facs + tas)
    db.flush()

    # Add an extra TA so TA0 and TA2 can cover the rooms while TA1 (linked to s3) is blocked
    u_t2 = User(email="t2@uni.edu", full_name="T2", password_hash="x", role_id=ta_role.id)
    db.add(u_t2)
    db.flush()
    ta2 = TAProfile(user_id=u_t2.id, ta_code="TA2", department_id=d2.id)
    db.add(ta2)
    db.commit()

    ds, findings = ingest_semester_dataset(
        db, semester_id=sem.id, pinned_course_slots={c1.id: slot.id, c2.id: slot.id}
    )
    assert ds is not None and findings == []
    res = run_solver_pipeline(ds, seed=42)
    assert res.status == "SUCCEEDED"

    run = ScheduleRun(
        semester_id=sem.id,
        random_seed=42,
        status="SUCCEEDED",
        dataset_checksum=ds.dataset_checksum,
    )
    db.add(run)
    db.flush()
    ver = ScheduleVersion(
        semester_id=sem.id,
        run_id=run.id,
        version_number=1,
        dataset_checksum=ds.dataset_checksum,
    )
    db.add(ver)
    db.flush()

    for cid, sid in res.exam_assignments.items():
        db.add(ExamAssignment(version_id=ver.id, course_id=cid, exam_slot_id=sid))
    for ra in res.room_assignments:
        db.add(
            RoomAssignment(
                version_id=ver.id,
                course_id=ra.course_id,
                exam_slot_id=ra.exam_slot_id,
                room_id=ra.room_id,
                allocated_count=ra.allocated_count,
            )
        )
    for sa in res.seat_assignments:
        db.add(
            SeatAssignment(
                version_id=ver.id,
                student_id=sa.student_id,
                course_id=sa.course_id,
                department_id=sa.department_id,
                exam_slot_id=sa.exam_slot_id,
                room_id=sa.room_id,
                seat_row=sa.seat_row,
                seat_col=sa.seat_col,
                is_sick_room_seat=sa.is_sick_room_seat,
            )
        )
    for fa in res.faculty_assignments:
        db.add(
            FacultyAssignment(
                version_id=ver.id,
                faculty_id=fa.faculty_id,
                exam_slot_id=fa.exam_slot_id,
                room_id=fa.room_id,
                is_reserve=fa.is_reserve,
            )
        )
    for ta_d in res.ta_assignments:
        db.add(
            TAAssignment(
                version_id=ver.id,
                ta_id=ta_d.ta_id,
                exam_slot_id=ta_d.exam_slot_id,
                room_id=ta_d.room_id,
            )
        )
    db.commit()

    return ver.id, {
        "slot_id": slot.id,
        "r_gf_id": r_gf.id,
        "r_up_id": r_up.id,
        "s1_id": s1.id,
        "s4_id": s4.id,
        "c2_id": c2.id,
        "ta1_id": tas[1].id,
        "fac0_user_id": f_users[0].id,
        "d1_id": d1.id,
    }


def test_independent_validator_has_zero_solver_imports() -> None:
    path = Path("app/validators/independent_validator.py")
    tree = ast.parse(path.read_text(encoding="utf-8"))
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module:
            assert "solvers" not in node.module
        if isinstance(node, ast.Import):
            for alias in node.names:
                assert "solvers" not in alias.name


def test_valid_schedule_passes_independent_validator(test_db_session: Session) -> None:
    ver_id, _ = _build_persisted_valid_version(test_db_session)
    report = validate_schedule_version(test_db_session, ver_id)
    assert report.is_valid is True
    assert report.status == "VALID"
    assert report.violations == []


def test_validator_rejects_seat_assignments_outside_course_slot(
    test_db_session: Session,
) -> None:
    ver_id, _ = _build_persisted_valid_version(test_db_session)
    version = test_db_session.get(ScheduleVersion, ver_id)
    assert version is not None
    seat = test_db_session.query(SeatAssignment).filter(SeatAssignment.version_id == ver_id).first()
    assert seat is not None
    day = ExamDay(
        semester_id=version.semester_id,
        exam_date=date(2026, 12, 3),
        day_index=1,
    )
    test_db_session.add(day)
    test_db_session.flush()
    alternate_slot = ExamSlot(
        exam_day_id=day.id,
        slot_code="PM",
        start_time=time(13, 0),
        end_time=time(16, 0),
        slot_order=1,
    )
    test_db_session.add(alternate_slot)
    test_db_session.flush()
    seat.exam_slot_id = alternate_slot.id
    test_db_session.commit()

    report = validate_schedule_version(test_db_session, ver_id)
    assert report.is_valid is False
    assert any(v.rule == "SEAT_SLOT_MISMATCH" for v in report.violations)
    assert any(v.rule == "ROOM_ASSIGNMENT_SEAT_COUNT_MISMATCH" for v in report.violations)


def test_corrupted_schedules_caught_by_independent_validator(test_db_session: Session) -> None:
    ver_id, ids = _build_persisted_valid_version(test_db_session)

    # 1. Corrupt seat adjacency: place s1 (dept 1) and s2 (dept 1) horizontally adjacent
    seats = (
        test_db_session.query(SeatAssignment)
        .filter(SeatAssignment.version_id == ver_id, SeatAssignment.is_sick_room_seat.is_(False))
        .all()
    )
    dept1_seats = [s for s in seats if s.department_id == ids["d1_id"]]
    # Move second dept1 student to a cell adjacent to first dept1 student
    other_seat = [s for s in seats if s.department_id != ids["d1_id"]][0]
    target_row, target_col = dept1_seats[0].seat_row, (dept1_seats[0].seat_col + 1) % 3
    if other_seat.seat_row == target_row and other_seat.seat_col == target_col:
        # Move other_seat out of the way to a free cell first to satisfy unique constraint
        occupied = {(s.seat_row, s.seat_col) for s in seats}
        free_cell = next((r, c) for r in range(2) for c in range(3) if (r, c) not in occupied)
        other_seat.seat_row, other_seat.seat_col = free_cell
        test_db_session.flush()
    dept1_seats[1].seat_row = target_row
    dept1_seats[1].seat_col = target_col
    test_db_session.commit()

    rep_adj = validate_schedule_version(test_db_session, ver_id)
    assert rep_adj.is_valid is False
    assert any(v.rule == "DEPARTMENT_ADJACENCY_VIOLATION" for v in rep_adj.violations)

    # 2. Corrupt PwD ground-floor assignment: move s1 to upstairs non-accessible room r_up
    s1_seat = [s for s in seats if s.student_id == ids["s1_id"]][0]
    s1_seat.room_id = ids["r_up_id"]
    test_db_session.commit()
    rep_pwd = validate_schedule_version(test_db_session, ver_id)
    assert any(v.rule == "PWD_ACCESSIBILITY_VIOLATION" for v in rep_pwd.violations)

    # 3. Corrupt faculty availability: mark an assigned faculty unavailable in slot_id
    assigned_fac = (
        test_db_session.query(FacultyAssignment)
        .filter(FacultyAssignment.version_id == ver_id)
        .first()
    )
    assert assigned_fac is not None
    fac_profile = test_db_session.get(FacultyProfile, assigned_fac.faculty_id)
    assert fac_profile is not None
    test_db_session.add(
        AvailabilityRequest(
            user_id=fac_profile.user_id,
            department_id=ids["d1_id"],
            exam_slot_id=ids["slot_id"],
            is_available=False,
            status=AvailabilityStatus.APPROVED.value,
        )
    )
    test_db_session.commit()
    rep_fac = validate_schedule_version(test_db_session, ver_id)
    assert any(v.rule == "FACULTY_UNAVAILABLE" for v in rep_fac.violations)

    # 4. Corrupt TA simultaneous exam conflict: assign ta1 (who is student s3) to slot_id
    test_db_session.add(
        TAAssignment(
            version_id=ver_id,
            ta_id=ids["ta1_id"],
            exam_slot_id=ids["slot_id"],
            room_id=ids["r_gf_id"],
        )
    )
    test_db_session.commit()
    rep_ta = validate_schedule_version(test_db_session, ver_id)
    assert any(v.rule == "TA_SIMULTANEOUS_EXAM_CONFLICT" for v in rep_ta.violations)

    # 5. Corrupt reserve faculty shortfall: delete reserve faculty assignment
    test_db_session.query(FacultyAssignment).filter(
        FacultyAssignment.version_id == ver_id, FacultyAssignment.is_reserve.is_(True)
    ).delete()
    test_db_session.commit()
    rep_res = validate_schedule_version(test_db_session, ver_id)
    assert any(v.rule == "RESERVE_FACULTY_SHORTFALL" for v in rep_res.violations)
