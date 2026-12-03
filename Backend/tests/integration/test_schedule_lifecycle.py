from datetime import date, time

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.academic import Course, Department, Registration, Student
from app.models.auth import User
from app.models.policy import PolicyConfig
from app.models.resource import ExamDay, ExamSlot, FacultyProfile, Room, TAProfile
from app.models.schedule import ScheduleRun, ScheduleVersion, SeatAssignment, VersionStatus


def _admin_headers(client: TestClient) -> dict[str, str]:
    bootstrap = client.post(
        "/api/v1/auth/bootstrap",
        json={
            "email": "scheduler@uni.edu",
            "full_name": "Schedule Admin",
            "password": "StrongPassword!1234",
        },
    )
    assert bootstrap.status_code == 201
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "scheduler@uni.edu", "password": "StrongPassword!1234"},
    )
    assert login.status_code == 200
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


def _semester(client: TestClient, headers: dict[str, str]) -> int:
    response = client.post(
        "/api/v1/semesters",
        headers=headers,
        json={
            "code": "FALL26",
            "name": "Fall 2026",
            "start_date": "2026-12-01",
            "end_date": "2026-12-20",
        },
    )
    assert response.status_code == 201
    return response.json()["id"]


def test_schedule_run_persists_infeasibility_and_one_time_sse_ticket(
    client: TestClient,
) -> None:
    headers = _admin_headers(client)
    semester_id = _semester(client, headers)

    created = client.post(
        "/api/v1/scheduling/jobs",
        headers=headers,
        json={"semesterId": semester_id, "randomSeed": 7},
    )
    assert created.status_code == 202
    job_id = created.json()["jobId"]
    assert created.json()["initialStatus"]["state"] == "QUEUED"

    current = client.get(f"/api/v1/scheduling/jobs/{job_id}", headers=headers)
    assert current.status_code == 200
    assert current.json()["state"] == "INFEASIBLE"

    no_result = client.get(f"/api/v1/scheduling/jobs/{job_id}/result", headers=headers)
    assert no_result.status_code == 409
    assert no_result.json()["error"]["code"] == "SCHEDULE_RESULT_NOT_READY"

    ticket_response = client.post(
        f"/api/v1/scheduling/jobs/{job_id}/events-ticket", headers=headers
    )
    assert ticket_response.status_code == 200
    ticket = ticket_response.json()["ticket"]
    events = client.get(
        f"/api/v1/scheduling/jobs/{job_id}/events",
        params={"ticket": ticket},
    )
    assert events.status_code == 200
    assert "INFEASIBLE" in events.text

    replay = client.get(
        f"/api/v1/scheduling/jobs/{job_id}/events",
        params={"ticket": ticket},
    )
    assert replay.status_code == 401


def test_publish_rechecks_schedule_independently_and_rejects_invalid(
    client: TestClient, test_db_session: Session
) -> None:
    headers = _admin_headers(client)
    semester_id = _semester(client, headers)
    run = ScheduleRun(
        semester_id=semester_id,
        random_seed=42,
        status="SUCCEEDED",
        current_stage="COMPLETED",
    )
    test_db_session.add(run)
    test_db_session.flush()
    version = ScheduleVersion(
        semester_id=semester_id,
        run_id=run.id,
        version_number=1,
        status=VersionStatus.DRAFT.value,
        dataset_checksum="test-checksum",
    )
    test_db_session.add(version)
    test_db_session.commit()

    response = client.post(
        f"/api/v1/schedule-versions/{version.id}/publish",
        headers=headers,
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "SCHEDULE_VALIDATION_FAILED"
    test_db_session.refresh(version)
    assert version.status == VersionStatus.DRAFT.value
    assert version.validation_status == "INVALID"
    history = client.get(
        f"/api/v1/schedule-versions/{version.id}/validations",
        headers=headers,
    )
    assert history.status_code == 200
    assert history.json()["total"] == 1
    assert history.json()["items"][0]["status"] == "INVALID"


def test_successful_solver_run_persists_assignments_and_passes_publish_gate(
    client: TestClient, test_db_session: Session
) -> None:
    headers = _admin_headers(client)
    semester_id = _semester(client, headers)
    actor = test_db_session.scalars(select(User).where(User.email == "scheduler@uni.edu")).one()
    ta_user_response = client.post(
        "/api/v1/users",
        headers=headers,
        json={
            "email": "ta@uni.edu",
            "full_name": "Test TA",
            "password": "TeachingAssistant!123",
            "role_name": "TEACHING_ASSISTANT",
        },
    )
    assert ta_user_response.status_code == 201
    ta_user = test_db_session.scalars(select(User).where(User.email == "ta@uni.edu")).one()
    department = Department(code="CSE", name="Computer Science")
    test_db_session.add(department)
    test_db_session.flush()
    course = Course(
        code="CS101",
        title="Algorithms",
        department_id=department.id,
        semester_id=semester_id,
        exam_duration_minutes=120,
    )
    student = Student(
        roll_number="CSE001",
        full_name="Test Student",
        department_id=department.id,
        semester_id=semester_id,
    )
    room = Room(
        code="HALL-1",
        building="Main",
        floor=0,
        rows=2,
        cols=2,
        regular_capacity=3,
        is_accessible=True,
    )
    day = ExamDay(
        semester_id=semester_id,
        exam_date=date(2026, 12, 5),
        day_index=0,
    )
    test_db_session.add_all([course, student, room, day])
    test_db_session.flush()
    room.seat_layout_json = [
        {
            "id": f"{room.id}-r1c1",
            "row": 1,
            "column": 1,
            "label": "A1",
            "accessible": True,
            "usable": True,
        },
        {
            "id": f"{room.id}-r1c2",
            "row": 1,
            "column": 2,
            "label": "A2",
            "accessible": False,
            "usable": True,
        },
        {
            "id": f"{room.id}-r2c1",
            "row": 2,
            "column": 1,
            "label": "B1",
            "accessible": False,
            "usable": True,
        },
        {
            "id": f"{room.id}-r2c2",
            "row": 2,
            "column": 2,
            "label": "B2",
            "accessible": False,
            "usable": False,
        },
    ]
    test_db_session.add_all(
        [
            Registration(
                student_id=student.id,
                course_id=course.id,
                semester_id=semester_id,
            ),
            ExamSlot(
                exam_day_id=day.id,
                slot_code="FN",
                start_time=time(9, 0),
                end_time=time(11, 0),
                slot_order=0,
            ),
            FacultyProfile(
                user_id=actor.id,
                employee_code="F001",
                department_id=department.id,
                designation="Faculty",
            ),
            TAProfile(
                user_id=ta_user.id,
                ta_code="TA001",
                department_id=department.id,
            ),
            PolicyConfig(
                semester_id=semester_id,
                max_exams_per_student_per_day=1,
                min_prep_gap_slots=0,
                min_departments_per_room=1,
                faculty_min_duties=0,
                faculty_max_duties=4,
                reserve_faculty_per_slot=0,
                ta_min_per_room=0,
                ta_students_per_ta=100,
                solver_time_limit_seconds=5,
            ),
        ]
    )
    test_db_session.commit()

    created = client.post(
        "/api/v1/scheduling/jobs",
        headers=headers,
        json={"semesterId": semester_id, "randomSeed": 7},
    )
    assert created.status_code == 202
    job_id = created.json()["jobId"]
    status_response = client.get(f"/api/v1/scheduling/jobs/{job_id}", headers=headers)
    assert status_response.status_code == 200
    assert status_response.json()["state"] == "COMPLETED", status_response.json()

    result = client.get(f"/api/v1/scheduling/jobs/{job_id}/result", headers=headers)
    assert result.status_code == 200
    assert result.json()["scheduleVersionId"] > 0
    assert result.json()["scheduleVersionStatus"] == "VALIDATED"
    assert result.json()["timetable"]["entries"][0]["courseId"] == str(course.id)
    assert result.json()["validationReport"]["status"] == "passed"

    version_id = int(result.json()["timetable"]["id"].removeprefix("tt-"))
    original_room_layout = [dict(seat) for seat in room.seat_layout_json]
    assigned_seat = test_db_session.scalars(
        select(SeatAssignment).where(SeatAssignment.version_id == version_id)
    ).one()
    room.seat_layout_json = [
        {**seat, "usable": False}
        if (seat["row"] - 1, seat["column"] - 1) == (assigned_seat.seat_row, assigned_seat.seat_col)
        else seat
        for seat in room.seat_layout_json
    ]
    test_db_session.commit()
    revalidation = client.post(
        f"/api/v1/schedule-versions/{version_id}/validate",
        headers=headers,
    )
    assert revalidation.status_code == 200
    assert revalidation.json()["is_valid"] is True
    room.seat_layout_json = original_room_layout
    test_db_session.commit()

    student_created = client.post(
        "/api/v1/users",
        headers=headers,
        json={
            "email": "portal-student@uni.edu",
            "full_name": "Portal Student",
            "password": "PortalStudent!123",
            "role_name": "STUDENT",
        },
    )
    assert student_created.status_code == 201
    student_token = client.post(
        "/api/v1/auth/login",
        json={"email": "portal-student@uni.edu", "password": "PortalStudent!123"},
    ).json()["access_token"]
    student_headers = {"Authorization": "Bearer " + student_token}
    assert (
        client.get(
            f"/api/v1/schedule-versions/{version_id}",
            headers=student_headers,
        ).status_code
        == 403
    )
    assert (
        client.get(
            f"/api/v1/scheduling/jobs/{job_id}/result",
            headers=student_headers,
        ).status_code
        == 403
    )

    published = client.post(
        f"/api/v1/schedule-versions/{version_id}/publish",
        headers=headers,
    )
    assert published.status_code == 200
    assert published.json()["status"] == VersionStatus.PUBLISHED.value
    assert published.json()["is_locked"] is True
    history = client.get(
        f"/api/v1/schedule-versions/{version_id}/validations",
        headers=headers,
    )
    assert history.status_code == 200
    assert history.json()["total"] >= 2
    assert history.json()["items"][0]["status"] == "VALID"
    latest = client.get(
        f"/api/v1/schedule-versions/{version_id}/validation",
        headers=headers,
    )
    assert latest.status_code == 200
    assert latest.json() == history.json()["items"][0]["report"]

    what_if = client.post(
        f"/api/v1/schedule-versions/{version_id}/what-if",
        headers=headers,
        json={
            "type": "room-capacity-change",
            "targetId": room.id,
            "newRoomCapacity": 3,
        },
    )
    assert what_if.status_code == 202
    scenario_job_id = what_if.json()["jobId"]
    scenario_status = client.get(
        f"/api/v1/scheduling/jobs/{scenario_job_id}",
        headers=headers,
    )
    assert scenario_status.status_code == 200
    assert scenario_status.json()["state"] == "COMPLETED", scenario_status.json()

    scenario_result = client.get(
        f"/api/v1/scheduling/jobs/{scenario_job_id}/result",
        headers=headers,
    )
    assert scenario_result.status_code == 200
    scenario_version_id = int(scenario_result.json()["timetable"]["id"].removeprefix("tt-"))
    diff = client.get(
        f"/api/v1/schedule-versions/{scenario_version_id}/diff",
        headers=headers,
    )
    assert diff.status_code == 200
    assert diff.json()["baseVersionId"] == version_id
    assert diff.json()["diff"]["seat_assignments"] == {"added": [], "removed": []}
