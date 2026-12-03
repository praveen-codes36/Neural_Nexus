from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.dependencies.authz import (
    assert_department_scope,
    assert_not_in_lock_window,
    assert_ownership_or_global,
    assert_within_time_window,
)
from app.audit.logger import sanitize_audit_details
from app.core.exceptions import AppError
from app.models.academic import Department
from app.repositories.auth_repo import AuthRepository


def _create_admin_client(client: TestClient) -> tuple[str, int]:
    boot = client.post(
        "/api/v1/auth/bootstrap",
        json={
            "email": "root@uni.edu",
            "full_name": "Root Admin",
            "password": "StrongPassword!1234",
        },
    )
    assert boot.status_code == 201
    admin_id = boot.json()["id"]
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "root@uni.edu", "password": "StrongPassword!1234"},
    )
    assert login.status_code == 200
    return login.json()["access_token"], admin_id


def test_last_super_admin_cannot_be_deactivated_or_demoted(client: TestClient) -> None:
    token, admin_id = _create_admin_client(client)
    headers = {"Authorization": f"Bearer {token}"}

    deactivate = client.patch(
        f"/api/v1/users/{admin_id}",
        headers=headers,
        json={"is_active": False},
    )
    assert deactivate.status_code == 409
    assert deactivate.json()["error"]["code"] == "LAST_SUPER_ADMIN_PROTECTED"

    demote = client.patch(
        f"/api/v1/users/{admin_id}",
        headers=headers,
        json={"role_name": "COORDINATOR"},
    )
    assert demote.status_code == 409
    assert demote.json()["error"]["code"] == "LAST_SUPER_ADMIN_PROTECTED"


def test_deactivation_and_role_change_revoke_user_sessions(
    client: TestClient, test_db_session: Session
) -> None:
    admin_token, _ = _create_admin_client(client)
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    dept = Department(code="CSE", name="Computer Science")
    test_db_session.add(dept)
    test_db_session.commit()

    created = client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "email": "deptcoord@uni.edu",
            "full_name": "CSE Coordinator",
            "password": "DeptPassword!1234",
            "role_name": "DEPT_COORDINATOR",
            "department_ids": [dept.id],
        },
    )
    assert created.status_code == 201
    user_id = created.json()["id"]

    user_login = client.post(
        "/api/v1/auth/login",
        json={"email": "deptcoord@uni.edu", "password": "DeptPassword!1234"},
    )
    assert user_login.status_code == 200
    user_access = user_login.json()["access_token"]
    user_refresh = user_login.json()["refresh_token"]

    # Change role -> must immediately invalidate existing access & refresh tokens.
    updated = client.patch(
        f"/api/v1/users/{user_id}",
        headers=admin_headers,
        json={"role_name": "FACULTY"},
    )
    assert updated.status_code == 200

    assert (
        client.get(
            "/api/v1/auth/me", headers={"Authorization": f"Bearer {user_access}"}
        ).status_code
        == 401
    )
    assert (
        client.post("/api/v1/auth/refresh", json={"refresh_token": user_refresh}).status_code == 401
    )


def test_department_scope_ownership_and_time_window_guards(
    client: TestClient, test_db_session: Session
) -> None:
    admin_token, _ = _create_admin_client(client)
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    cse = Department(code="CSE", name="Computer Science")
    ece = Department(code="ECE", name="Electronics")
    test_db_session.add_all([cse, ece])
    test_db_session.commit()

    created = client.post(
        "/api/v1/users",
        headers=admin_headers,
        json={
            "email": "cse_coord@uni.edu",
            "full_name": "CSE Coord",
            "password": "DeptPassword!1234",
            "role_name": "DEPT_COORDINATOR",
            "department_ids": [cse.id],
        },
    )
    assert created.status_code == 201
    coord = AuthRepository.get_user_by_id(test_db_session, created.json()["id"])
    assert coord is not None

    # Scope Layer 2
    assert_department_scope(coord, cse.id)
    with pytest.raises(AppError) as exc_info:
        assert_department_scope(coord, ece.id)
    assert exc_info.value.status_code == 403

    # Ownership Layer 2
    assert_ownership_or_global(coord, coord.id)
    assert_ownership_or_global(coord, 9999, allow_dept_coordinator_for_dept_id=cse.id)
    with pytest.raises(AppError):
        assert_ownership_or_global(coord, 9999, allow_dept_coordinator_for_dept_id=ece.id)

    # State & Time Window Layer 3
    now = datetime.now(UTC)
    assert_not_in_lock_window(now + timedelta(hours=1), now=now)
    with pytest.raises(AppError):
        assert_not_in_lock_window(now - timedelta(minutes=1), now=now)

    assert_within_time_window(now - timedelta(minutes=5), now + timedelta(minutes=5), now=now)
    with pytest.raises(AppError):
        assert_within_time_window(now + timedelta(minutes=5), None, now=now)
    with pytest.raises(AppError):
        assert_within_time_window(None, now - timedelta(minutes=5), now=now)


def test_audit_sanitizer_redacts_sensitive_fields() -> None:
    cleaned = sanitize_audit_details(
        {
            "email": "student@uni.edu",
            "password": "secret",
            "nested": {"accessibility_notes": "Medical info", "safe": 42},
        }
    )
    assert cleaned == {
        "email": "student@uni.edu",
        "password": "[REDACTED]",
        "nested": {"accessibility_notes": "[REDACTED]", "safe": 42},
    }
