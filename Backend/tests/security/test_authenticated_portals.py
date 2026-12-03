from datetime import date

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.academic import Department, Semester, Student
from app.models.auth import User


def _admin_headers(client: TestClient) -> dict[str, str]:
    bootstrap = client.post(
        "/api/v1/auth/bootstrap",
        json={
            "email": "portal-admin@uni.edu",
            "full_name": "Portal Admin",
            "password": "PortalAdmin!1234",
        },
    )
    assert bootstrap.status_code == 201
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "portal-admin@uni.edu", "password": "PortalAdmin!1234"},
    )
    assert login.status_code == 200
    return {"Authorization": "Bearer " + login.json()["access_token"]}


def test_student_portal_uses_authenticated_profile_and_returns_empty_published_state(
    client: TestClient,
    test_db_session: Session,
) -> None:
    admin_headers = _admin_headers(client)
    student_response = client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "email": "portal-owner@uni.edu",
            "full_name": "Portal Owner",
            "password": "PortalOwner!1234",
            "role_name": "STUDENT",
        },
    )
    assert student_response.status_code == 201
    student_user = test_db_session.scalars(
        select(User).where(User.email == "portal-owner@uni.edu")
    ).one()
    department = Department(code="PORTAL", name="Portal Department")
    semester = Semester(
        code="PORTAL26",
        name="Portal Semester",
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 20),
    )
    test_db_session.add_all([department, semester])
    test_db_session.flush()
    student = Student(
        user_id=student_user.id,
        roll_number="PORTAL001",
        full_name="Portal Owner",
        department_id=department.id,
        semester_id=semester.id,
        is_pwd=True,
        requires_ground_floor=True,
    )
    test_db_session.add(student)
    test_db_session.commit()

    login = client.post(
        "/api/v1/auth/login",
        json={"email": "portal-owner@uni.edu", "password": "PortalOwner!1234"},
    )
    assert login.status_code == 200
    student_headers = {"Authorization": "Bearer " + login.json()["access_token"]}

    profile = client.get("/api/v1/portal/student/profile", headers=student_headers)
    assert profile.status_code == 200
    assert profile.json()["id"] == student.id
    assert profile.json()["roll_number"] == "PORTAL001"

    timetable = client.get(
        f"/api/v1/portal/student/timetable?student_id={student.id + 1}",
        headers=student_headers,
    )
    assert timetable.status_code == 200
    assert timetable.json()["student"]["id"] == student.id
    assert timetable.json()["schedule_version_id"] is None
    assert timetable.json()["exams"] == []

    forbidden = client.get("/api/v1/portal/faculty/profile", headers=student_headers)
    assert forbidden.status_code == 403
