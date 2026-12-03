from datetime import UTC, date, datetime

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_token
from app.models.academic import Course, Department, Semester, Student
from app.models.audit import AuditLog
from app.models.policy import PolicyConfig
from app.models.resource import ExamDay, ExamSlot, Room
from app.models.schedule import (
    ScheduleRun,
    ScheduleVersion,
    SeatAssignment,
    ValidationStatus,
    VersionStatus,
)


def _published_student_schedule(db: Session) -> Student:
    department = Department(code="BIO", name="Biology")
    semester = Semester(
        code="SPR27",
        name="Spring 2027",
        start_date=date(2027, 1, 1),
        end_date=date(2027, 6, 30),
    )
    db.add_all([department, semester])
    db.flush()
    student = Student(
        roll_number="BIO27A001",
        full_name="Verified Student",
        department_id=department.id,
        semester_id=semester.id,
        date_of_birth=date(2005, 3, 18),
        verification_code_hash=hash_token("ABCD-1234"),
    )
    course = Course(
        code="BIO101",
        title="Biology",
        department_id=department.id,
        semester_id=semester.id,
        exam_duration_minutes=120,
    )
    room = Room(
        code="HALL-1",
        building="Main",
        floor=0,
        rows=5,
        cols=5,
        regular_capacity=25,
        is_accessible=True,
    )
    day = ExamDay(semester_id=semester.id, exam_date=date(2027, 2, 1), day_index=0)
    db.add_all([student, course, room, day])
    db.flush()
    slot = ExamSlot(
        exam_day_id=day.id,
        slot_code="FN",
        start_time=datetime.strptime("09:00", "%H:%M").time(),
        end_time=datetime.strptime("11:00", "%H:%M").time(),
        slot_order=0,
    )
    policy = PolicyConfig(
        semester_id=semester.id,
        public_lookup_enabled=True,
        student_verification_mode="ROLL_AND_CODE",
        extra_policies={"institution_name": "Example University", "institution_code": "EXU"},
    )
    db.add_all([slot, policy])
    db.flush()
    run = ScheduleRun(semester_id=semester.id, random_seed=42, status="SUCCEEDED")
    db.add(run)
    db.flush()
    version = ScheduleVersion(
        semester_id=semester.id,
        run_id=run.id,
        version_number=1,
        status=VersionStatus.PUBLISHED.value,
        validation_status=ValidationStatus.VALID.value,
        validation_report_json={"is_valid": True, "violations": []},
        policy_snapshot_json={},
        dataset_checksum="published-checksum",
        published_at=datetime.now(UTC),
    )
    db.add(version)
    db.flush()
    db.add(
        SeatAssignment(
            version_id=version.id,
            student_id=student.id,
            course_id=course.id,
            department_id=department.id,
            exam_slot_id=slot.id,
            room_id=room.id,
            seat_row=1,
            seat_col=2,
            is_sick_room_seat=False,
        )
    )
    db.commit()
    return student


def test_public_seat_lookup_requires_verification_and_returns_published_seat(
    client: TestClient, test_db_session: Session
) -> None:
    student = _published_student_schedule(test_db_session)
    endpoint = "/api/v1/public/seat-lookup"

    denied = client.post(
        endpoint,
        json={"rollNumber": student.roll_number, "verificationCode": "WRONG-CODE"},
    )
    assert denied.status_code == 404
    assert denied.json()["error"]["code"] == "STUDENT_LOOKUP_NOT_FOUND"

    response = client.post(
        endpoint,
        json={
            "rollNumber": student.roll_number,
            "institutionCode": "EXU",
            "verificationCode": "ABCD-1234",
        },
    )
    assert response.status_code == 200
    result = response.json()
    assert result["status"] == "FOUND"
    assert result["student"]["rollNumber"] == student.roll_number
    assert result["exams"][0]["courseCode"] == "BIO101"
    assert result["exams"][0]["seatLabel"] == "2-3"
    assert "email" not in result["student"]

    audit = test_db_session.scalars(
        select(AuditLog).where(AuditLog.action == "PUBLIC_SEAT_LOOKUP")
    ).one()
    assert student.roll_number not in str(audit.details_json)
    assert student.roll_number not in str(audit.resource_id)


def test_public_seat_lookup_supports_configured_date_of_birth_verification(
    client: TestClient, test_db_session: Session
) -> None:
    student = _published_student_schedule(test_db_session)
    policy = test_db_session.scalars(
        select(PolicyConfig).where(PolicyConfig.semester_id == student.semester_id)
    ).one()
    policy.student_verification_mode = "ROLL_AND_DOB"
    test_db_session.commit()

    response = client.post(
        "/api/v1/public/seat-lookup",
        json={"rollNumber": student.roll_number, "dateOfBirth": "2005-03-18"},
    )
    assert response.status_code == 200
    assert response.json()["status"] == "FOUND"
