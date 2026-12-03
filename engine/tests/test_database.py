"""Comprehensive lifecycle tests for ExamSync Phase 3 SQLAlchemy database layer."""

from __future__ import annotations

import datetime as dt
import hashlib
from pathlib import Path

from pydantic import BaseModel, ConfigDict
import pytest
from sqlalchemy import inspect
from sqlalchemy.exc import IntegrityError

from engine.data.loader import DEFAULT_DATASET_DIR
from engine.data.preprocessing import preprocess_dataset
from engine.db import (
    Cohort,
    Department,
    Personnel,
    PersonnelAvailability,
    PersonnelUnavailability,
    Registration,
    Room,
    RoomAvailability,
    Seat,
    Slot,
    Student,
    Subject,
    create_db_engine,
    create_get_db,
    create_session_factory,
    get_database_url,
    import_dataset_from_dir,
    import_processed_dataset,
    init_db,
    session_scope,
)
from engine.db.importer import DatasetImportError, ImportConflictError
from engine.db.repositories import InstitutionalRepository


def _write_fixture_dataset(root: Path, *, student_count_override: int | None = None) -> Path:
    """Create a complete valid 14-CSV institutional dataset in ``root``."""
    root.mkdir(parents=True, exist_ok=True)
    (root / "departments.csv").write_text(
        "department,student_count\nCSE,2\nME,1\n",
        encoding="utf-8",
    )
    (root / "cohorts.csv").write_text(
        "department,semester,student_count\nCSE,1,2\nME,3,1\n",
        encoding="utf-8",
    )
    (root / "students.csv").write_text(
        "student_id,department,semester,requires_ground_floor\n"
        "001,CSE,1,1\n"
        "002,CSE,1,0\n"
        "003,ME,3,0\n",
        encoding="utf-8",
    )
    (root / "subjects.csv").write_text(
        "exam_id,department,semester,subject_name,duration_minutes\n"
        "CS101,CSE,1,Algorithms,180\n"
        "ME301,ME,3,Mechanics,180\n",
        encoding="utf-8",
    )
    (root / "registrations.csv").write_text(
        "student_id,exam_id\n001,CS101\n002,CS101\n003,ME301\n",
        encoding="utf-8",
    )
    (root / "personnel.csv").write_text(
        "person_id,designation,department,requires_ground_floor,regular_quota,reserve_quota\n"
        "F001,Professor,CSE,0,1,0\n"
        "TA01,Teaching Assistant,ME,1,,0\n",
        encoding="utf-8",
    )
    (root / "exam_days.csv").write_text(
        "date,is_exam_day\n2027-01-11,1\n2027-01-16,0\n",
        encoding="utf-8",
    )
    (root / "slots.csv").write_text(
        "slot_id,date,start_time,end_time\n"
        "T01,2027-01-11,09:00,12:00\n"
        "T02,2027-01-11,14:00,17:00\n",
        encoding="utf-8",
    )
    (root / "personnel_availability.csv").write_text(
        "person_id,slot_id,available\n"
        "F001,T01,0\nF001,T02,1\nTA01,T01,1\nTA01,T02,1\n",
        encoding="utf-8",
    )
    (root / "personnel_unavailability.csv").write_text(
        "person_id,start_date,end_date,scope\n"
        "F001,2027-01-11,2027-01-11,morning\n",
        encoding="utf-8",
    )
    cap_str = str(student_count_override if student_count_override is not None else 4)
    (root / "rooms.csv").write_text(
        "room_id,building,floor,exam_capacity,rows,columns,accessible,room_type,required_tas\n"
        f"R101,Academic A,0,{cap_str},2,2,1,regular,1\n"
        "SICK,Academic A,0,2,1,2,1,sick,0\n",
        encoding="utf-8",
    )
    (root / "seats.csv").write_text(
        "room_id,seat_id,row,column\n"
        "R101,1-1,1,1\nR101,1-2,1,2\nR101,2-1,2,1\nR101,2-2,2,2\n"
        "SICK,1-1,1,1\nSICK,1-2,1,2\n",
        encoding="utf-8",
    )
    (root / "room_availability.csv").write_text(
        "room_id,slot_id,available\n"
        "R101,T01,1\nR101,T02,1\nSICK,T01,1\nSICK,T02,1\n",
        encoding="utf-8",
    )
    (root / "policy.csv").write_text(
        "parameter,value\n"
        "exam_start_date,2027-01-11\n"
        "exam_calendar_days,2\n"
        "allowed_weekdays,Monday-Friday\n"
        "slots_per_day,2\n"
        "faculty_per_regular_room,1\n"
        "ta_students_per_assistant,20\n"
        "min_departments_per_regular_room,2\n"
        "adjacency,horizontal_and_vertical\n"
        "ta_max_workload_difference,1\n"
        "min_reserve_faculty_per_active_slot,1\n"
        "max_reserve_faculty_per_active_slot,3\n"
        "faculty_per_sick_room,1\n"
        "ta_per_sick_room,0\n"
        "sick_room_duty_counts_as_regular,1\n"
        "reserve_base,SICK\n"
        "ground_floor_number,0\n",
        encoding="utf-8",
    )
    return root


def _make_temp_db(tmp_path: Path, name: str = "test.db"):
    db_url = f"sqlite:///{(tmp_path / name).as_posix()}"
    engine = create_db_engine(db_url)
    init_info = init_db(engine=engine)
    factory = create_session_factory(engine)
    return db_url, engine, factory, init_info


def test_database_url_configuration(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    custom_url = f"sqlite:///{(tmp_path / 'env.db').as_posix()}"
    monkeypatch.setenv("DATABASE_URL", custom_url)
    assert get_database_url() == custom_url
    assert get_database_url("sqlite:///:memory:") == "sqlite:///:memory:"


def test_schema_initialization_keys_nullability_and_indexes(tmp_path: Path) -> None:
    _, engine, _, init_info = _make_temp_db(tmp_path)
    assert init_info["table_count"] == 14
    assert init_info["foreign_keys_enforced"] is True

    insp = inspect(engine)
    assert set(insp.get_table_names()) == {
        "departments",
        "cohorts",
        "students",
        "subjects",
        "registrations",
        "personnel",
        "exam_days",
        "slots",
        "personnel_availability",
        "personnel_unavailability",
        "rooms",
        "seats",
        "room_availability",
        "policy",
    }

    assert insp.get_pk_constraint("cohorts")["constrained_columns"] == ["department", "semester"]
    assert insp.get_pk_constraint("registrations")["constrained_columns"] == ["student_id", "exam_id"]
    assert insp.get_pk_constraint("seats")["constrained_columns"] == ["room_id", "seat_id"]
    assert insp.get_pk_constraint("personnel_unavailability")["constrained_columns"] == [
        "person_id",
        "start_date",
        "end_date",
        "scope",
    ]

    personnel_cols = {c["name"]: c for c in insp.get_columns("personnel")}
    assert personnel_cols["regular_quota"]["nullable"] is True
    assert personnel_cols["reserve_quota"]["nullable"] is False

    student_fk_tables = {fk["referred_table"] for fk in insp.get_foreign_keys("students")}
    assert student_fk_tables == {"departments", "cohorts"}

    student_indexes = {idx["name"] for idx in insp.get_indexes("students")}
    assert {"ix_students_department", "ix_students_semester"}.issubset(student_indexes)

    # Repeated initialization must be idempotent and non-destructive
    init_again = init_db(engine=engine)
    assert init_again["newly_created_tables"] == []


def test_import_fixture_preserves_types_ids_and_nulls(tmp_path: Path) -> None:
    ds_dir = _write_fixture_dataset(tmp_path / "ds")
    _, engine, factory, _ = _make_temp_db(tmp_path)
    _, result = import_dataset_from_dir(ds_dir, engine=engine)
    assert result.status == "imported"
    assert result.total_rows == 51

    with session_scope(factory) as session:
        repo = InstitutionalRepository(session)
        student = repo.get_student("001")
        assert student is not None
        assert student.student_id == "001"
        assert student.requires_ground_floor is True

        ta = repo.get_personnel("TA01")
        assert ta is not None
        assert ta.regular_quota is None

        slot = repo.get_slot("T01")
        assert slot is not None
        assert slot.date == dt.date(2027, 1, 11)
        assert slot.start_time == dt.time(9, 0)
        assert slot.end_time == dt.time(12, 0)

        # Cross-room seat_id '1-1' preserved distinctly by (room_id, seat_id)
        assert repo.get_seat("R101", "1-1") is not None
        assert repo.get_seat("SICK", "1-1") is not None


def test_integrity_constraints_reject_invalid_records(tmp_path: Path) -> None:
    ds_dir = _write_fixture_dataset(tmp_path / "ds")
    _, engine, factory, _ = _make_temp_db(tmp_path)
    import_dataset_from_dir(ds_dir, engine=engine)

    # 1. Duplicate primary key (student_id)
    with pytest.raises(IntegrityError):
        with session_scope(factory) as session:
            session.add(Student(student_id="001", department="CSE", semester=1, requires_ground_floor=False))

    # 2. Duplicate composite primary key (registrations & seats)
    with pytest.raises(IntegrityError):
        with session_scope(factory) as session:
            session.add(Registration(student_id="001", exam_id="CS101"))

    with pytest.raises(IntegrityError):
        with session_scope(factory) as session:
            session.add(Seat(room_id="R101", seat_id="1-1", row=2, column=1))

    # 3. Invalid foreign keys & composite cohort FK
    with pytest.raises(IntegrityError):
        with session_scope(factory) as session:
            session.add(Student(student_id="999", department="CSE", semester=7, requires_ground_floor=False))

    with pytest.raises(IntegrityError):
        with session_scope(factory) as session:
            session.add(Subject(exam_id="BAD", department="NOPE", semester=1, subject_name="X", duration_minutes=180))

    with pytest.raises(IntegrityError):
        with session_scope(factory) as session:
            session.add(Registration(student_id="999", exam_id="CS101"))

    with pytest.raises(IntegrityError):
        with session_scope(factory) as session:
            session.add(PersonnelAvailability(person_id="NOPE", slot_id="T01", available=True))

    with pytest.raises(IntegrityError):
        with session_scope(factory) as session:
            session.add(Seat(room_id="NOPE", seat_id="1-1", row=1, column=1))

    with pytest.raises(IntegrityError):
        with session_scope(factory) as session:
            session.add(RoomAvailability(room_id="R101", slot_id="NOPE", available=True))

    # 4. Check constraint on personnel_unavailability date order and scope
    with pytest.raises(IntegrityError):
        with session_scope(factory) as session:
            session.add(
                PersonnelUnavailability(
                    person_id="F001",
                    start_date=dt.date(2027, 1, 15),
                    end_date=dt.date(2027, 1, 11),
                    scope="full_day",
                )
            )


def test_transaction_rollback_and_idempotency_modes(tmp_path: Path) -> None:
    ds_dir = _write_fixture_dataset(tmp_path / "ds")
    processed = preprocess_dataset(ds_dir)
    _, engine, factory, _ = _make_temp_db(tmp_path)

    # Failed import midway (corrupt FK inside seats table after earlier tables inserted)
    corrupted_seats = processed.tables["seats"].copy()
    corrupted_seats.loc[0, "room_id"] = "NONEXISTENT"
    broken_processed = type(processed)(
        tables={**processed.tables, "seats": corrupted_seats},
        policy=processed.policy,
        validation=processed.validation,
        mappings=processed.mappings,
        metadata=processed.metadata,
    )
    with pytest.raises(DatasetImportError):
        import_processed_dataset(broken_processed, engine=engine)

    # Database must remain completely empty after rollback
    with session_scope(factory) as session:
        repo = InstitutionalRepository(session)
        assert repo.list_departments() == []
        assert repo.list_students() == []

    # Clean initial import succeeds
    res1 = import_processed_dataset(processed, engine=engine)
    assert res1.status == "imported"

    # Default fail_if_exists rejects silent overwrite
    with pytest.raises(ImportConflictError):
        import_processed_dataset(processed, engine=engine, mode="fail_if_exists")

    # skip_if_unchanged skips cleanly on identical dataset
    res_skip = import_processed_dataset(processed, engine=engine, mode="skip_if_unchanged")
    assert res_skip.status == "skipped_unchanged"

    # skip_if_unchanged raises conflict when dataset changes
    changed_policy = processed.tables["policy"].copy()
    changed_policy.loc[changed_policy["parameter"] == "slots_per_day", "value"] = "3"
    changed_processed = type(processed)(
        tables={**processed.tables, "policy": changed_policy},
        policy=processed.policy,
        validation=processed.validation,
        mappings=processed.mappings,
        metadata=processed.metadata,
    )
    with pytest.raises(ImportConflictError):
        import_processed_dataset(changed_processed, engine=engine, mode="skip_if_unchanged")

    # Failed replace preserves previous valid committed state
    with pytest.raises(DatasetImportError):
        import_processed_dataset(broken_processed, engine=engine, mode="replace")
    with session_scope(factory) as session:
        assert len(InstitutionalRepository(session).list_students()) == 3

    # Explicit replace refreshes cleanly
    res_rep = import_processed_dataset(changed_processed, engine=engine, mode="replace")
    assert res_rep.status == "replaced"
    with session_scope(factory) as session:
        entry = InstitutionalRepository(session).get_policy_entry("slots_per_day")
        assert entry is not None and entry.value == "3"


def test_repository_queries_crud_and_fastapi_compatibility(tmp_path: Path) -> None:
    ds_dir = _write_fixture_dataset(tmp_path / "ds")
    _, engine, factory, _ = _make_temp_db(tmp_path)
    import_dataset_from_dir(ds_dir, engine=engine)

    class StudentSchema(BaseModel):
        model_config = ConfigDict(from_attributes=True)
        student_id: str
        department: str
        semester: int
        requires_ground_floor: bool

    class SlotSchema(BaseModel):
        model_config = ConfigDict(from_attributes=True)
        slot_id: str
        date: dt.date
        start_time: dt.time
        end_time: dt.time

    # Simulate FastAPI Depends(get_db) lifecycle
    get_db_dep = create_get_db(factory)
    gen = get_db_dep()
    session = next(gen)
    try:
        repo = InstitutionalRepository(session)
        assert len(repo.list_departments()) == 2
        assert len(repo.list_cohorts(department="CSE")) == 1
        assert len(repo.list_students(department="CSE", semester=1)) == 2
        assert [s.exam_id for s in repo.get_subjects_for_student("001")] == ["CS101"]
        assert [s.student_id for s in repo.get_students_for_exam("CS101")] == ["001", "002"]
        assert [p.person_id for p in repo.list_personnel_by_designation("Professor")] == ["F001"]
        assert [p.person_id for p in repo.list_available_personnel_for_slot("T01")] == ["TA01"]
        assert len(repo.list_personnel_unavailability(person_id="F001")) == 1
        assert len(repo.list_seats_for_room("R101")) == 4
        assert len(repo.list_available_rooms_for_slot("T01", accessible=True)) == 2
        assert len(repo.list_exam_days(active_only=True)) == 1
        assert len(repo.list_slots(date=dt.date(2027, 1, 11))) == 2
        assert repo.get_policy_config().value("ta_students_per_assistant") == 20

        # Pydantic + to_dict compatibility
        s_model = StudentSchema.model_validate(repo.get_student("001"))
        assert s_model.student_id == "001"
        slot_model = SlotSchema.model_validate(repo.get_slot("T01"))
        assert slot_model.date == dt.date(2027, 1, 11)
        assert repo.get_personnel("TA01").to_dict()["regular_quota"] is None

        # CRUD helpers
        assert repo.exists(Department, "CSE") is True
        new_dept = repo.add(Department(department="IT", student_count=0))
        repo.update(new_dept, student_count=5)
        assert repo.get_department("IT").student_count == 5
        repo.delete(new_dept)
        assert repo.exists(Department, "IT") is False
        session.commit()
    finally:
        with pytest.raises(StopIteration):
            next(gen)


def test_v4_full_database_import_and_raw_immutability(tmp_path: Path) -> None:
    if not DEFAULT_DATASET_DIR.exists():
        pytest.skip("V4 raw dataset directory is not present locally.")

    before_hashes = {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(DEFAULT_DATASET_DIR.iterdir())
        if p.is_file()
    }

    _, engine, factory, _ = _make_temp_db(tmp_path, name="v4.db")
    _, result = import_dataset_from_dir(DEFAULT_DATASET_DIR, engine=engine)

    expected_counts = {
        "departments": 8,
        "cohorts": 32,
        "students": 600,
        "subjects": 161,
        "registrations": 3016,
        "personnel": 63,
        "personnel_availability": 1260,
        "personnel_unavailability": 46,
        "rooms": 7,
        "seats": 250,
        "room_availability": 140,
        "exam_days": 14,
        "slots": 20,
        "policy": 16,
    }
    assert result.table_row_counts == expected_counts
    assert result.total_rows == 5633

    with session_scope(factory) as session:
        repo = InstitutionalRepository(session)
        tas = repo.list_personnel_by_designation("Teaching Assistant")
        assert len(tas) == 23
        assert all(ta.regular_quota is None for ta in tas)

        faculty = [p for p in repo.list_personnel() if p.designation != "Teaching Assistant"]
        assert len(faculty) == 40
        assert all(f.regular_quota is not None for f in faculty)

        policy_cfg = repo.get_policy_config()
        assert len(policy_cfg.parameters) == 16
        assert policy_cfg.value("exam_start_date") == dt.date(2027, 1, 11)

    after_hashes = {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(DEFAULT_DATASET_DIR.iterdir())
        if p.is_file()
    }
    assert before_hashes == after_hashes
