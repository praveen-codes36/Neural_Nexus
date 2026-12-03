from dataclasses import replace
from datetime import date, time

from sqlalchemy.orm import Session

from app.solvers.faculty_solver import solve_faculty_duties
from app.solvers.ingest import ingest_semester_dataset
from app.solvers.pipeline import run_solver_pipeline
from app.solvers.precheck import run_prefeasibility_check
from app.solvers.room_solver import solve_rooms
from app.solvers.seating_solver import solve_seating
from app.solvers.ta_solver import solve_ta_duties
from app.solvers.timetable_solver import solve_timetable
from app.solvers.types import (
    CourseInput,
    FacultyInput,
    PolicySnapshot,
    RoomInput,
    SlotInput,
    SolverDataset,
    StudentInput,
    TAInput,
)


def _sample_policy(**overrides) -> PolicySnapshot:
    base = PolicySnapshot(
        max_exams_per_student_per_day=1,
        min_prep_gap_slots=0,
        enforce_prep_gap_hard=False,
        min_departments_per_room=2,
        faculty_min_duties=0,
        faculty_max_duties=4,
        forbid_own_course_invigilation=True,
        reserve_faculty_per_slot=1,
        ta_students_per_ta=10,
        ta_min_per_room=1,
        ta_max_duties=4,
        ta_workload_balance_tolerance=2,
        sick_room_faculty_required=1,
        sick_room_ta_required=1,
        pwd_require_ground_floor=True,
        solver_time_limit_seconds=10.0,
    )
    return replace(base, **overrides)


def _sample_dataset(**policy_overrides) -> SolverDataset:
    policy = _sample_policy(**policy_overrides)
    courses = {
        1: CourseInput(id=1, code="CS101", department_id=1, exam_duration_minutes=180),
        2: CourseInput(id=2, code="EC101", department_id=2, exam_duration_minutes=180),
    }
    students = {
        1: StudentInput(
            id=1,
            roll_number="CS1",
            department_id=1,
            is_pwd=True,
            requires_ground_floor=True,
            requires_sick_room=False,
        ),
        2: StudentInput(
            id=2,
            roll_number="CS2",
            department_id=1,
            is_pwd=False,
            requires_ground_floor=False,
            requires_sick_room=False,
        ),
        3: StudentInput(
            id=3,
            roll_number="EC1",
            department_id=2,
            is_pwd=False,
            requires_ground_floor=False,
            requires_sick_room=False,
        ),
        4: StudentInput(
            id=4,
            roll_number="EC2",
            department_id=2,
            is_pwd=False,
            requires_ground_floor=False,
            requires_sick_room=True,
        ),
    }
    registrations = {
        1: frozenset({1, 2}),
        2: frozenset({3, 4}),
    }
    rooms = {
        1: RoomInput(
            id=1,
            code="LH-GF",
            building="Main",
            floor=0,
            rows=2,
            cols=3,
            regular_capacity=6,
            is_ground_floor=True,
            is_accessible=True,
            is_sick_room=False,
        ),
        2: RoomInput(
            id=2,
            code="SICK-1",
            building="Med",
            floor=0,
            rows=1,
            cols=2,
            regular_capacity=2,
            is_ground_floor=True,
            is_accessible=True,
            is_sick_room=True,
        ),
    }
    slots = {
        1: SlotInput(
            id=1,
            exam_day_id=1,
            exam_date=date(2026, 12, 1),
            day_index=0,
            slot_code="AM",
            start_time=time(9, 0),
            end_time=time(12, 0),
            slot_order=0,
            global_order=0,
        ),
        2: SlotInput(
            id=2,
            exam_day_id=2,
            exam_date=date(2026, 12, 2),
            day_index=1,
            slot_code="AM",
            start_time=time(9, 0),
            end_time=time(12, 0),
            slot_order=0,
            global_order=1,
        ),
    }
    faculty = {
        1: FacultyInput(
            id=1, user_id=10, employee_code="F1", department_id=1, max_duties_override=None
        ),
        2: FacultyInput(
            id=2, user_id=11, employee_code="F2", department_id=2, max_duties_override=None
        ),
        3: FacultyInput(
            id=3, user_id=12, employee_code="F3", department_id=1, max_duties_override=None
        ),
    }
    tas = {
        1: TAInput(
            id=1,
            user_id=20,
            ta_code="T1",
            department_id=1,
            student_id=None,
            max_duties_override=None,
        ),
        2: TAInput(
            id=2,
            user_id=21,
            ta_code="T2",
            department_id=2,
            student_id=None,
            max_duties_override=None,
        ),
    }
    return SolverDataset(
        semester_id=1,
        dataset_checksum="testsum",
        policy=policy,
        courses=courses,
        students=students,
        registrations=registrations,
        rooms=rooms,
        slots=slots,
        faculty=faculty,
        tas=tas,
    )


def test_ingest_missing_policy_reports_finding(test_db_session: Session) -> None:
    ds, findings = ingest_semester_dataset(test_db_session, semester_id=999)
    assert ds is None
    assert findings[0].code == "MISSING_POLICY_CONFIG"


def test_precheck_catches_insufficient_pwd_capacity() -> None:
    ds = _sample_dataset()
    # Make regular room non-accessible
    ds = replace(
        ds,
        rooms={
            1: replace(ds.rooms[1], is_accessible=False),
            2: ds.rooms[2],
        },
    )
    findings = run_prefeasibility_check(ds)
    assert any(f.code == "INSUFFICIENT_ACCESSIBLE_CAPACITY" for f in findings)


def test_timetable_infeasible_when_student_exceeds_day_limit() -> None:
    ds = _sample_dataset()
    # Student 1 takes both courses, but only 1 exam day/slot exists -> infeasible
    ds = replace(
        ds,
        registrations={1: frozenset({1}), 2: frozenset({1})},
        slots={1: ds.slots[1]},
    )
    assignments, status, findings = solve_timetable(ds, seed=42)
    assert assignments is None
    assert status == "INFEASIBLE"
    assert findings[0].code == "TIMETABLE_INFEASIBLE"


def test_room_solver_enforces_min_departments_per_room() -> None:
    ds = _sample_dataset(min_departments_per_room=2)
    # Only course 1 (dept 1) scheduled in slot 1 -> cannot satisfy 2 depts in one room
    allocs, status, findings = solve_rooms(ds, {1: 1}, seed=42)
    assert allocs is None
    assert status == "INFEASIBLE"
    assert findings[0].code == "ROOM_ALLOCATION_INFEASIBLE"


def test_seating_solver_enforces_department_adjacency_and_infeasible_dense_grid() -> None:
    ds = _sample_dataset(min_departments_per_room=1)
    # Both courses in slot 1 -> 3 regular students (2 from dept 1, 1 from dept 2) in 2x3 room
    allocs, _, _ = solve_rooms(ds, {1: 1, 2: 1}, seed=42)
    assert allocs is not None
    seats, status, findings = solve_seating(ds, allocs, seed=42)
    assert seats is not None
    assert findings == []

    # Verify no 4-neighbor same-department adjacency in regular room
    grid = {(p.seat_row, p.seat_col): p.department_id for p in seats if not p.is_sick_room_seat}
    for (r, c), dept in grid.items():
        assert grid.get((r + 1, c)) != dept
        assert grid.get((r, c + 1)) != dept

    # Now pack 2 students of the SAME department into a 1x2 room -> impossible!
    dense_ds = replace(
        ds,
        courses={1: ds.courses[1]},
        students={1: ds.students[1], 2: ds.students[2]},
        registrations={1: frozenset({1, 2})},
        rooms={
            1: RoomInput(
                id=1,
                code="TINY",
                building="B",
                floor=0,
                rows=1,
                cols=2,
                regular_capacity=2,
                is_ground_floor=True,
                is_accessible=True,
                is_sick_room=False,
            )
        },
    )
    dense_allocs, _, _ = solve_rooms(dense_ds, {1: 1}, seed=42)
    assert dense_allocs is not None
    bad_seats, bad_status, bad_findings = solve_seating(dense_ds, dense_allocs, seed=42)
    assert bad_seats is None
    assert bad_status == "INFEASIBLE"
    assert bad_findings[0].code == "SEATING_ADJACENCY_INFEASIBLE"


def test_seating_solver_respects_usable_and_accessible_layout_cells() -> None:
    ds = _sample_dataset(min_departments_per_room=1)
    regular_room = replace(
        ds.rooms[1],
        regular_capacity=5,
        usable_seat_coordinates=((0, 1), (0, 2), (1, 0), (1, 1), (1, 2)),
        accessible_seat_coordinates=((1, 2),),
    )
    ds = replace(ds, rooms={1: regular_room, 2: ds.rooms[2]})
    allocations, _, findings = solve_rooms(ds, {1: 1, 2: 1}, seed=42)
    assert allocations is not None
    assert findings == []

    placements, _, findings = solve_seating(ds, allocations, seed=42)

    assert placements is not None
    assert findings == []
    assert (1, 2) in {
        (placement.seat_row, placement.seat_col)
        for placement in placements
        if placement.student_id == 1
    }
    assert all(
        (placement.seat_row, placement.seat_col) != (0, 0)
        for placement in placements
        if placement.room_id == 1
    )


def test_faculty_and_ta_solvers_respect_availability_and_simultaneous_duty() -> None:
    ds = _sample_dataset(min_departments_per_room=2)
    # Schedule both courses in slot 1 so room 1 has 2 depts and sick room 2 has 1 sick student
    allocs, _, _ = solve_rooms(ds, {1: 1, 2: 1}, seed=42)
    assert allocs is not None

    # Faculty: 1 regular room (1) + 1 sick room (1) + 1 reserve = 3 faculty needed
    fac_duties, _, fac_findings = solve_faculty_duties(ds, allocs, seed=42)
    assert fac_duties is not None
    assert fac_findings == []
    assert len(fac_duties) == 3

    # Make faculty 1 unavailable in slot 1 -> infeasible!
    ds_unavail = replace(
        ds,
        faculty={
            **ds.faculty,
            1: replace(ds.faculty[1], unavailable_slot_ids=frozenset({1})),
        },
    )
    bad_fac, _, bad_fac_findings = solve_faculty_duties(ds_unavail, allocs, seed=42)
    assert bad_fac is None
    assert bad_fac_findings[0].code == "FACULTY_ALLOCATION_INFEASIBLE"

    # TA: link TA 1 to student 1 (has exam in slot 1) -> TA 1 cannot work in slot 1 -> infeasible
    ds_ta_conflict = replace(
        ds,
        tas={
            **ds.tas,
            1: replace(ds.tas[1], student_id=1),
        },
    )
    bad_ta, _, bad_ta_findings = solve_ta_duties(ds_ta_conflict, allocs, {1: 1, 2: 1}, seed=42)
    assert bad_ta is None
    assert bad_ta_findings[0].code == "TA_ALLOCATION_INFEASIBLE"


def test_full_pipeline_is_deterministic() -> None:
    ds = _sample_dataset(min_departments_per_room=2)
    # Pin both courses to slot 1 so min_departments_per_room=2 is satisfied
    ds = replace(ds, pinned_course_slots={1: 1, 2: 1})

    res1 = run_solver_pipeline(ds, seed=123)
    res2 = run_solver_pipeline(ds, seed=123)
    assert res1.status == "SUCCEEDED"
    assert res1.exam_assignments == res2.exam_assignments
    assert res1.room_assignments == res2.room_assignments
    assert res1.seat_assignments == res2.seat_assignments
    assert res1.faculty_assignments == res2.faculty_assignments
    assert res1.ta_assignments == res2.ta_assignments
