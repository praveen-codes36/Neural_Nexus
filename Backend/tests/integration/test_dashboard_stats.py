from datetime import date

from fastapi.testclient import TestClient

from app.models.academic import Course, Department, Semester, Student
from app.models.resource import Room


def _login(client: TestClient, email: str, password: str) -> dict[str, str]:
    result = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
    )
    assert result.status_code == 200
    return {"Authorization": "Bearer " + result.json()["access_token"]}


def test_dashboard_stats_use_database_records_and_department_scope(
    client: TestClient,
    test_db_session,
) -> None:
    bootstrap = client.post(
        "/api/v1/auth/bootstrap",
        json={
            "email": "stats-admin@uni.edu",
            "full_name": "Stats Admin",
            "password": "StatsAdmin!1234",
        },
    )
    assert bootstrap.status_code == 201
    admin_headers = _login(client, "stats-admin@uni.edu", "StatsAdmin!1234")

    cse = Department(code="CSE", name="Computer Science")
    ece = Department(code="ECE", name="Electrical Engineering")
    semester = Semester(
        code="STATS26",
        name="Statistics Semester",
        start_date=date(2026, 12, 1),
        end_date=date(2026, 12, 20),
    )
    test_db_session.add_all([cse, ece, semester])
    test_db_session.flush()
    test_db_session.add_all(
        [
            Course(
                code="CS101",
                title="Algorithms",
                department_id=cse.id,
                semester_id=semester.id,
            ),
            Course(
                code="EE101",
                title="Circuits",
                department_id=ece.id,
                semester_id=semester.id,
            ),
            Student(
                roll_number="CSE100",
                full_name="Computer Science Student",
                department_id=cse.id,
                semester_id=semester.id,
            ),
            Student(
                roll_number="ECE100",
                full_name="Electrical Engineering Student",
                department_id=ece.id,
                semester_id=semester.id,
            ),
            Room(
                code="STATS-HALL",
                building="Main",
                floor=0,
                rows=2,
                cols=3,
                regular_capacity=6,
            ),
        ]
    )
    test_db_session.commit()

    department_coordinator = client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "email": "cse-stats@uni.edu",
            "full_name": "CSE Coordinator",
            "password": "CseCoordinator!1234",
            "role_name": "DEPT_COORDINATOR",
            "department_ids": [cse.id],
        },
    )
    assert department_coordinator.status_code == 201
    cse_headers = _login(client, "cse-stats@uni.edu", "CseCoordinator!1234")

    stats_response = client.get(
        f"/api/v1/dashboard/stats?semester_id={semester.id}",
        headers=cse_headers,
    )
    assert stats_response.status_code == 200
    stats = stats_response.json()
    assert stats["department_scope"] == [cse.id]
    assert stats["counts"]["departments"] == 1
    assert stats["counts"]["courses"] == 1
    assert stats["counts"]["students"] == 1
    assert stats["counts"]["rooms"] == 1
    assert stats["counts"]["registrations"] == 0
    assert stats["schedule"]["latest_run_id"] is None

    admin_stats = client.get(
        f"/api/v1/dashboard/stats?semester_id={semester.id}",
        headers=admin_headers,
    )
    assert admin_stats.status_code == 200
    assert admin_stats.json()["counts"]["departments"] == 2
    assert admin_stats.json()["counts"]["courses"] == 2
    assert admin_stats.json()["counts"]["students"] == 2
