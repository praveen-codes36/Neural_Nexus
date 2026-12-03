from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.audit import AuditLog
from app.models.auth import RefreshSession


def _bootstrap_and_login(client: TestClient, email: str = "admin@uni.edu") -> dict[str, str]:
    boot = client.post(
        "/api/v1/auth/bootstrap",
        json={
            "email": email,
            "full_name": "Super Admin",
            "password": "StrongPassword!1234",
        },
    )
    assert boot.status_code == 201

    login = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "StrongPassword!1234"},
    )
    assert login.status_code == 200
    return login.json()


def test_bootstrap_only_allowed_once(client: TestClient) -> None:
    _bootstrap_and_login(client)
    second = client.post(
        "/api/v1/auth/bootstrap",
        json={
            "email": "attacker@uni.edu",
            "full_name": "Attacker",
            "password": "StrongPassword!1234",
        },
    )
    assert second.status_code == 409
    assert second.json()["error"]["code"] == "BOOTSTRAP_DISABLED"


def test_refresh_rotation_and_reuse_detection(
    client: TestClient, test_db_session: Session
) -> None:
    tokens = _bootstrap_and_login(client)
    old_refresh = tokens["refresh_token"]

    rotated = client.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh})
    assert rotated.status_code == 200
    new_refresh = rotated.json()["refresh_token"]
    new_access = rotated.json()["access_token"]
    assert new_refresh != old_refresh

    # Replay the already-rotated refresh token -> triggers family revocation.
    reused = client.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh})
    assert reused.status_code == 401
    assert reused.json()["error"]["code"] == "REFRESH_TOKEN_REUSED"

    # The newer refresh token in the same family must also now be revoked.
    followup = client.post("/api/v1/auth/refresh", json={"refresh_token": new_refresh})
    assert followup.status_code == 401

    # Access token issued before reuse detection is also invalidated via token_version bump.
    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {new_access}"})
    assert me.status_code == 401

    audit_actions = set(test_db_session.scalars(select(AuditLog.action)).all())
    assert "AUTH_REFRESH_REUSE_DETECTED" in audit_actions

    active_sessions = test_db_session.scalars(
        select(RefreshSession).where(RefreshSession.revoked_at.is_(None))
    ).all()
    assert active_sessions == []


def test_change_password_revokes_existing_tokens(client: TestClient) -> None:
    tokens = _bootstrap_and_login(client)
    access = tokens["access_token"]
    refresh = tokens["refresh_token"]

    res = client.post(
        "/api/v1/auth/change-password",
        headers={"Authorization": f"Bearer {access}"},
        json={
            "current_password": "StrongPassword!1234",
            "new_password": "NewStrongPassword!5678",
        },
    )
    assert res.status_code == 204

    assert (
        client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {access}"}).status_code
        == 401
    )
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": refresh}).status_code == 401

    new_login = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@uni.edu", "password": "NewStrongPassword!5678"},
    )
    assert new_login.status_code == 200


def test_progressive_login_lockout(client: TestClient) -> None:
    _bootstrap_and_login(client)
    for _ in range(5):
        resp = client.post(
            "/api/v1/auth/login",
            json={"email": "admin@uni.edu", "password": "WrongPassword!"},
        )
        assert resp.status_code == 401

    locked = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@uni.edu", "password": "StrongPassword!1234"},
    )
    assert locked.status_code == 423
    assert locked.json()["error"]["code"] == "ACCOUNT_LOCKED"


def test_login_rate_limiting_returns_429(client: TestClient) -> None:
    _bootstrap_and_login(client)
    # Default test RATE_LIMIT_LOGIN is 10/minute; 10 more requests from same IP should hit 429.
    statuses = []
    for _ in range(12):
        resp = client.post(
            "/api/v1/auth/login",
            json={"email": "other@uni.edu", "password": "WrongPassword!"},
        )
        statuses.append(resp.status_code)
    assert 429 in statuses
