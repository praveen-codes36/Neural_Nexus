from fastapi import status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit.logger import record_audit_event
from app.core.exceptions import AppError
from app.core.security import hash_password
from app.models.academic import Department
from app.models.auth import RoleName, RolePermission, User
from app.repositories.auth_repo import AuthRepository
from app.schemas.auth import (
    RoleResponse,
    UserCreateRequest,
    UserSummary,
    UserUpdateRequest,
)
from app.services.auth_service import build_user_summary


class UserService:
    """User administration, scope assignment, RBAC management, and session revocation."""

    @staticmethod
    def _validate_departments_exist(db: Session, department_ids: list[int]) -> None:
        if not department_ids:
            return
        unique_ids = sorted(set(department_ids))
        found = set(
            db.scalars(select(Department.id).where(Department.id.in_(unique_ids))).all()
        )
        missing = sorted(set(unique_ids) - found)
        if missing:
            raise AppError(
                code="DEPARTMENT_NOT_FOUND",
                message=f"Unknown department IDs: {missing}",
                status_code=status.HTTP_404_NOT_FOUND,
            )

    @staticmethod
    def list_users(
        db: Session,
        *,
        search: str | None = None,
        role_name: str | None = None,
        is_active: bool | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[UserSummary], int]:
        users, total = AuthRepository.list_users(
            db,
            search=search,
            role_name=role_name,
            is_active=is_active,
            page=page,
            page_size=page_size,
        )
        return [build_user_summary(u) for u in users], total

    @staticmethod
    def get_user(db: Session, user_id: int) -> UserSummary:
        user = AuthRepository.get_user_by_id(db, user_id)
        if user is None:
            raise AppError(
                code="USER_NOT_FOUND",
                message="User not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        return build_user_summary(user)

    @staticmethod
    def create_user(
        db: Session,
        *,
        actor: User,
        payload: UserCreateRequest,
        ip_address: str | None = None,
    ) -> UserSummary:
        if payload.role_name == RoleName.PUBLIC.value:
            raise AppError(
                code="INVALID_ROLE",
                message="PUBLIC is an unauthenticated role and cannot be assigned to a user.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        role = AuthRepository.get_role_by_name(db, payload.role_name)
        if role is None:
            raise AppError(
                code="ROLE_NOT_FOUND",
                message=f"Role '{payload.role_name}' does not exist.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        normalized_email = payload.email.strip().lower()
        if AuthRepository.get_user_by_email(db, normalized_email) is not None:
            raise AppError(
                code="EMAIL_ALREADY_EXISTS",
                message="A user with this email already exists.",
                status_code=status.HTTP_409_CONFLICT,
            )

        UserService._validate_departments_exist(db, payload.department_ids)

        user = User(
            email=normalized_email,
            full_name=payload.full_name.strip(),
            password_hash=hash_password(payload.password),
            role_id=role.id,
            is_active=payload.is_active,
            token_version=1,
        )
        db.add(user)
        db.flush()

        if payload.department_ids:
            AuthRepository.replace_user_scopes(db, user.id, payload.department_ids)

        record_audit_event(
            db,
            actor_user_id=actor.id,
            actor_role=actor.role.name,
            action="USER_CREATED",
            resource_type="user",
            resource_id=user.id,
            ip_address=ip_address,
            details={
                "email": normalized_email,
                "role": payload.role_name,
                "department_ids": sorted(set(payload.department_ids)),
            },
        )
        db.commit()
        loaded = AuthRepository.get_user_by_id(db, user.id)
        if loaded is None:
            raise AppError(
                code="USER_NOT_FOUND",
                message="Created user could not be reloaded.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return build_user_summary(loaded)

    @staticmethod
    def update_user(
        db: Session,
        *,
        actor: User,
        target_user_id: int,
        payload: UserUpdateRequest,
        ip_address: str | None = None,
    ) -> UserSummary:
        target = AuthRepository.get_user_by_id(db, target_user_id)
        if target is None:
            raise AppError(
                code="USER_NOT_FOUND",
                message="User not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        privilege_changed = False
        was_super_admin = target.role.name == RoleName.SUPER_ADMIN.value and target.is_active
        new_role = None

        if payload.role_name is not None and payload.role_name != target.role.name:
            if payload.role_name == RoleName.PUBLIC.value:
                raise AppError(
                    code="INVALID_ROLE",
                    message="PUBLIC role cannot be assigned to a user.",
                    status_code=status.HTTP_400_BAD_REQUEST,
                )
            new_role = AuthRepository.get_role_by_name(db, payload.role_name)
            if new_role is None:
                raise AppError(
                    code="ROLE_NOT_FOUND",
                    message=f"Role '{payload.role_name}' does not exist.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )

        will_be_super_admin = (
            (payload.role_name or target.role.name) == RoleName.SUPER_ADMIN.value
            and (target.is_active if payload.is_active is None else payload.is_active)
        )
        if was_super_admin and not will_be_super_admin:
            if AuthRepository.count_active_super_admins(db) <= 1:
                raise AppError(
                    code="LAST_SUPER_ADMIN_PROTECTED",
                    message="Cannot deactivate or demote the last active SUPER_ADMIN.",
                    status_code=status.HTTP_409_CONFLICT,
                )

        if payload.department_ids is not None:
            UserService._validate_departments_exist(db, payload.department_ids)

        if payload.full_name is not None:
            target.full_name = payload.full_name.strip()

        if new_role is not None:
            target.role_id = new_role.id
            privilege_changed = True

        if payload.is_active is not None and payload.is_active != target.is_active:
            target.is_active = payload.is_active
            privilege_changed = True

        if payload.department_ids is not None:
            AuthRepository.replace_user_scopes(db, target.id, payload.department_ids)
            privilege_changed = True

        if privilege_changed:
            target.token_version += 1
            AuthRepository.revoke_all_user_sessions(
                db, target.id, "PRIVILEGE_OR_STATUS_CHANGE"
            )

        record_audit_event(
            db,
            actor_user_id=actor.id,
            actor_role=actor.role.name,
            action="USER_UPDATED",
            resource_type="user",
            resource_id=target.id,
            ip_address=ip_address,
            details={"privilege_changed": privilege_changed},
        )
        db.commit()
        loaded = AuthRepository.get_user_by_id(db, target.id)
        if loaded is None:
            raise AppError(
                code="USER_NOT_FOUND",
                message="Updated user could not be reloaded.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return build_user_summary(loaded)

    @staticmethod
    def admin_reset_password(
        db: Session,
        *,
        actor: User,
        target_user_id: int,
        new_password: str,
        ip_address: str | None = None,
    ) -> None:
        target = AuthRepository.get_user_by_id(db, target_user_id)
        if target is None:
            raise AppError(
                code="USER_NOT_FOUND",
                message="User not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        target.password_hash = hash_password(new_password)
        target.token_version += 1
        AuthRepository.revoke_all_user_sessions(db, target.id, "ADMIN_PASSWORD_RESET")
        record_audit_event(
            db,
            actor_user_id=actor.id,
            actor_role=actor.role.name,
            action="USER_PASSWORD_RESET",
            resource_type="user",
            resource_id=target.id,
            ip_address=ip_address,
        )
        db.commit()

    @staticmethod
    def revoke_sessions(
        db: Session,
        *,
        actor: User,
        target_user_id: int,
        ip_address: str | None = None,
    ) -> None:
        target = AuthRepository.get_user_by_id(db, target_user_id)
        if target is None:
            raise AppError(
                code="USER_NOT_FOUND",
                message="User not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        target.token_version += 1
        AuthRepository.revoke_all_user_sessions(db, target.id, "ADMIN_REVOKED")
        record_audit_event(
            db,
            actor_user_id=actor.id,
            actor_role=actor.role.name,
            action="USER_SESSIONS_REVOKED",
            resource_type="user",
            resource_id=target.id,
            ip_address=ip_address,
        )
        db.commit()

    @staticmethod
    def list_roles(db: Session) -> list[RoleResponse]:
        roles = AuthRepository.list_roles(db)
        return [
            RoleResponse(
                name=r.name,
                description=r.description,
                permissions=sorted(rp.permission.code for rp in r.permissions),
            )
            for r in roles
        ]

    @staticmethod
    def update_role_permissions(
        db: Session,
        *,
        actor: User,
        role_name: str,
        permission_codes: list[str],
        ip_address: str | None = None,
    ) -> RoleResponse:
        if role_name == RoleName.SUPER_ADMIN.value:
            raise AppError(
                code="SUPER_ADMIN_IMMUTABLE",
                message="SUPER_ADMIN permissions cannot be restricted.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        if role_name == RoleName.PUBLIC.value:
            raise AppError(
                code="PUBLIC_ROLE_IMMUTABLE",
                message="PUBLIC role cannot be granted authenticated permissions.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        role = AuthRepository.get_role_by_name(db, role_name)
        if role is None:
            raise AppError(
                code="ROLE_NOT_FOUND",
                message=f"Role '{role_name}' does not exist.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        unique_codes = sorted(set(permission_codes))
        perms = AuthRepository.get_permissions_by_codes(db, unique_codes)
        found_codes = {p.code for p in perms}
        unknown = sorted(set(unique_codes) - found_codes)
        if unknown:
            raise AppError(
                code="UNKNOWN_PERMISSIONS",
                message=f"Unknown permission codes: {unknown}",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        db.query(RolePermission).filter(RolePermission.role_id == role.id).delete()
        for perm in perms:
            db.add(RolePermission(role_id=role.id, permission_id=perm.id))

        record_audit_event(
            db,
            actor_user_id=actor.id,
            actor_role=actor.role.name,
            action="ROLE_PERMISSIONS_UPDATED",
            resource_type="role",
            resource_id=role.name,
            ip_address=ip_address,
            details={"permissions": unique_codes},
        )
        db.commit()
        refreshed = AuthRepository.get_role_by_name(db, role_name)
        if refreshed is None:
            raise AppError(
                code="ROLE_NOT_FOUND",
                message="Updated role could not be reloaded.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return RoleResponse(
            name=refreshed.name,
            description=refreshed.description,
            permissions=sorted(rp.permission.code for rp in refreshed.permissions),
        )
