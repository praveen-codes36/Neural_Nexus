from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.orm import Session

from app.api.dependencies.authz import require_permissions
from app.api.dependencies.pagination import PaginationParams, get_pagination
from app.core.database import get_db
from app.models.auth import User
from app.schemas.auth import (
    AdminResetPasswordRequest,
    RolePermissionsUpdateRequest,
    RoleResponse,
    UserCreateRequest,
    UserSummary,
    UserUpdateRequest,
)
from app.schemas.common import PaginatedResponse
from app.services.user_service import UserService

users_router = APIRouter(prefix="/users", tags=["Users"])
roles_router = APIRouter(prefix="/roles", tags=["RBAC Roles"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@users_router.get(
    "",
    response_model=PaginatedResponse[UserSummary],
    summary="List users with search and role filtering",
)
def list_users(
    search: str | None = Query(default=None),
    role_name: str | None = Query(default=None),
    is_active: bool | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    _actor: User = Depends(require_permissions("users:read")),
    db: Session = Depends(get_db),
) -> PaginatedResponse[UserSummary]:
    items, total = UserService.list_users(
        db,
        search=search,
        role_name=role_name,
        is_active=is_active,
        page=pagination.page,
        page_size=pagination.page_size,
    )
    return PaginatedResponse(
        items=items,
        total=total,
        page=pagination.page,
        page_size=pagination.page_size,
    )


@users_router.post(
    "",
    response_model=UserSummary,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new user with explicit role and department scopes",
)
def create_user(
    payload: UserCreateRequest,
    request: Request,
    actor: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
) -> UserSummary:
    return UserService.create_user(
        db, actor=actor, payload=payload, ip_address=_client_ip(request)
    )


@users_router.get(
    "/{user_id}",
    response_model=UserSummary,
    summary="Get user by ID",
)
def get_user(
    user_id: int,
    _actor: User = Depends(require_permissions("users:read")),
    db: Session = Depends(get_db),
) -> UserSummary:
    return UserService.get_user(db, user_id)


@users_router.patch(
    "/{user_id}",
    response_model=UserSummary,
    summary="Update user name, role, active status, or department scopes",
)
def update_user(
    user_id: int,
    payload: UserUpdateRequest,
    request: Request,
    actor: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
) -> UserSummary:
    return UserService.update_user(
        db,
        actor=actor,
        target_user_id=user_id,
        payload=payload,
        ip_address=_client_ip(request),
    )


@users_router.post(
    "/{user_id}/reset-password",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Admin password reset (revokes all target user sessions)",
)
def admin_reset_password(
    user_id: int,
    payload: AdminResetPasswordRequest,
    request: Request,
    actor: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
) -> None:
    UserService.admin_reset_password(
        db,
        actor=actor,
        target_user_id=user_id,
        new_password=payload.new_password,
        ip_address=_client_ip(request),
    )


@users_router.post(
    "/{user_id}/revoke-sessions",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Revoke all active sessions for a user",
)
def revoke_user_sessions(
    user_id: int,
    request: Request,
    actor: User = Depends(require_permissions("users:manage")),
    db: Session = Depends(get_db),
) -> None:
    UserService.revoke_sessions(
        db, actor=actor, target_user_id=user_id, ip_address=_client_ip(request)
    )


@roles_router.get(
    "",
    response_model=list[RoleResponse],
    summary="List all roles and their database-backed permissions",
)
def list_roles(
    _actor: User = Depends(require_permissions("rbac:manage")),
    db: Session = Depends(get_db),
) -> list[RoleResponse]:
    return UserService.list_roles(db)


@roles_router.put(
    "/{role_name}/permissions",
    response_model=RoleResponse,
    summary="Replace permissions assigned to a role",
)
def update_role_permissions(
    role_name: str,
    payload: RolePermissionsUpdateRequest,
    request: Request,
    actor: User = Depends(require_permissions("rbac:manage")),
    db: Session = Depends(get_db),
) -> RoleResponse:
    return UserService.update_role_permissions(
        db,
        actor=actor,
        role_name=role_name,
        permission_codes=payload.permission_codes,
        ip_address=_client_ip(request),
    )
