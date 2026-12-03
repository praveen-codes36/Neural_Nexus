from collections.abc import Callable
from datetime import UTC, datetime

from fastapi import Depends, status

from app.api.dependencies.auth import get_current_user
from app.core.exceptions import AppError
from app.models.auth import RoleName, User

GLOBAL_SCOPE_ROLES = {
    RoleName.SUPER_ADMIN.value,
    RoleName.COORDINATOR.value,
    RoleName.AUDITOR.value,
}


def get_user_permission_codes(user: User) -> set[str]:
    return {rp.permission.code for rp in user.role.permissions}


def get_user_department_ids(user: User) -> set[int]:
    return {scope.department_id for scope in user.department_scopes}


def require_permissions(*required_codes: str) -> Callable[[User], User]:
    """Layer 1 AuthZ: verify the user's DB role has all required permissions."""

    def _dependency(current_user: User = Depends(get_current_user)) -> User:
        user_perms = get_user_permission_codes(current_user)
        missing = [code for code in required_codes if code not in user_perms]
        if missing:
            raise AppError(
                code="PERMISSION_DENIED",
                message="You do not have permission to perform this action.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        return current_user

    return _dependency


def require_roles(*allowed_roles: RoleName) -> Callable[[User], User]:
    """Explicit role-membership guard."""
    allowed_names = {r.value for r in allowed_roles}

    def _dependency(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role.name not in allowed_names:
            raise AppError(
                code="ROLE_FORBIDDEN",
                message="Your role is not authorized for this resource.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        return current_user

    return _dependency


def assert_department_scope(user: User, department_id: int) -> None:
    """Layer 2 AuthZ: enforce department-level scope for DEPT_COORDINATOR."""
    if user.role.name in GLOBAL_SCOPE_ROLES:
        return
    if user.role.name == RoleName.DEPT_COORDINATOR.value:
        if department_id in get_user_department_ids(user):
            return
    raise AppError(
        code="DEPARTMENT_SCOPE_DENIED",
        message="You do not have scope access to this department.",
        status_code=status.HTTP_403_FORBIDDEN,
    )


def assert_ownership_or_global(
    user: User,
    owner_user_id: int,
    *,
    allow_dept_coordinator_for_dept_id: int | None = None,
) -> None:
    """Layer 2 AuthZ: enforce object ownership or authorized coordinator scope."""
    if user.role.name in {RoleName.SUPER_ADMIN.value, RoleName.COORDINATOR.value}:
        return
    if user.id == owner_user_id:
        return
    if (
        allow_dept_coordinator_for_dept_id is not None
        and user.role.name == RoleName.DEPT_COORDINATOR.value
        and allow_dept_coordinator_for_dept_id in get_user_department_ids(user)
    ):
        return
    raise AppError(
        code="OWNERSHIP_DENIED",
        message="You are not authorized to access this record.",
        status_code=status.HTTP_403_FORBIDDEN,
    )


def assert_not_in_lock_window(
    lock_window_start: datetime | None, now: datetime | None = None
) -> None:
    """Layer 3 AuthZ: prevent mutations once an institutional lock window has started."""
    if lock_window_start is None:
        return
    current = now or datetime.now(UTC)
    start = (
        lock_window_start.replace(tzinfo=UTC)
        if lock_window_start.tzinfo is None
        else lock_window_start
    )
    if current >= start:
        raise AppError(
            code="LOCK_WINDOW_ACTIVE",
            message="Modifications are blocked because the lock window is active.",
            status_code=status.HTTP_409_CONFLICT,
        )


def assert_within_time_window(
    window_start: datetime | None,
    window_end: datetime | None,
    now: datetime | None = None,
) -> None:
    """Layer 3 AuthZ: enforce policy-configured visibility/access time windows."""
    current = now or datetime.now(UTC)
    if window_start is not None:
        start = window_start.replace(tzinfo=UTC) if window_start.tzinfo is None else window_start
        if current < start:
            raise AppError(
                code="ACCESS_WINDOW_NOT_OPEN",
                message="This resource is not yet available in the current access window.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
    if window_end is not None:
        end = window_end.replace(tzinfo=UTC) if window_end.tzinfo is None else window_end
        if current > end:
            raise AppError(
                code="ACCESS_WINDOW_CLOSED",
                message="The access window for this resource has closed.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
