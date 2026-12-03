from fastapi.routing import APIRoute
from fastapi.testclient import TestClient

from app.api.dependencies.auth import get_current_user, public_endpoint
from app.main import app

EXPLICIT_POLICY_MARKERS = {public_endpoint, get_current_user}


def _collect_dependency_calls(dependant) -> set:
    calls = set()
    if dependant.call is not None:
        calls.add(dependant.call)
    for sub in dependant.dependencies:
        calls.update(_collect_dependency_calls(sub))
    return calls


def test_every_api_v1_route_has_explicit_access_policy() -> None:
    missing_policy: list[str] = []
    for route in app.routes:
        if not isinstance(route, APIRoute):
            continue
        if not route.path.startswith("/api/v1"):
            continue
        calls = _collect_dependency_calls(route.dependant)
        has_policy = bool(calls & EXPLICIT_POLICY_MARKERS) or any(
            getattr(call, "__qualname__", "").startswith("require_") for call in calls
        )
        if not has_policy:
            missing_policy.append(f"{','.join(route.methods)} {route.path}")

    assert missing_policy == [], f"Routes missing explicit access policy: {missing_policy}"


def test_role_by_endpoint_matrix(client: TestClient) -> None:
    boot = client.post(
        "/api/v1/auth/bootstrap",
        json={
            "email": "matrix_admin@uni.edu",
            "full_name": "Matrix Admin",
            "password": "StrongPassword!1234",
        },
    )
    assert boot.status_code == 201
    admin_login = client.post(
        "/api/v1/auth/login",
        json={"email": "matrix_admin@uni.edu", "password": "StrongPassword!1234"},
    )
    admin_token = admin_login.json()["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    role_tokens: dict[str, str] = {"SUPER_ADMIN": admin_token}
    for role_name in [
        "COORDINATOR",
        "DEPT_COORDINATOR",
        "FACULTY",
        "TEACHING_ASSISTANT",
        "STUDENT",
        "AUDITOR",
    ]:
        email = f"{role_name.lower()}@uni.edu"
        res = client.post(
            "/api/v1/users",
            headers=admin_headers,
            json={
                "email": email,
                "full_name": role_name,
                "password": "RolePassword!1234",
                "role_name": role_name,
            },
        )
        assert res.status_code == 201
        login = client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "RolePassword!1234"},
        )
        assert login.status_code == 200
        role_tokens[role_name] = login.json()["access_token"]

    # Unauthenticated (PUBLIC) checks
    assert client.get("/api/v1/health").status_code == 200
    assert client.get("/api/v1/auth/me").status_code == 401
    assert client.get("/api/v1/users").status_code == 401
    assert client.get("/api/v1/roles").status_code == 401

    # Role matrix against /auth/me, /users, /roles
    for role_name, token in role_tokens.items():
        headers = {"Authorization": f"Bearer {token}"}
        assert client.get("/api/v1/auth/me", headers=headers).status_code == 200

        users_expected = 200 if role_name == "SUPER_ADMIN" else 403
        roles_expected = 200 if role_name == "SUPER_ADMIN" else 403
        assert client.get("/api/v1/users", headers=headers).status_code == users_expected
        assert client.get("/api/v1/roles", headers=headers).status_code == roles_expected
