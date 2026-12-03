from datetime import datetime

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, joinedload

from app.models.auth import (
    LoginAttempt,
    Permission,
    RefreshSession,
    Role,
    RoleName,
    RolePermission,
    User,
    UserDepartmentScope,
)
from app.models.base import utcnow


class AuthRepository:
    """Repository for users, roles, permissions, scopes, refresh sessions, and lockouts."""

    @staticmethod
    def get_user_by_id(db: Session, user_id: int) -> User | None:
        stmt = (
            select(User)
            .options(
                joinedload(User.role).joinedload(Role.permissions).joinedload(RolePermission.permission),
                joinedload(User.department_scopes),
            )
            .where(User.id == user_id)
        )
        return db.scalars(stmt).unique().first()

    @staticmethod
    def get_user_by_email(db: Session, email: str) -> User | None:
        normalized = email.strip().lower()
        stmt = (
            select(User)
            .options(
                joinedload(User.role).joinedload(Role.permissions).joinedload(RolePermission.permission),
                joinedload(User.department_scopes),
            )
            .where(User.email == normalized)
        )
        return db.scalars(stmt).unique().first()

    @staticmethod
    def count_active_super_admins(db: Session) -> int:
        stmt = (
            select(func.count(User.id))
            .join(Role, User.role_id == Role.id)
            .where(Role.name == RoleName.SUPER_ADMIN.value, User.is_active.is_(True))
        )
        return int(db.scalar(stmt) or 0)

    @staticmethod
    def count_all_super_admins(db: Session) -> int:
        stmt = (
            select(func.count(User.id))
            .join(Role, User.role_id == Role.id)
            .where(Role.name == RoleName.SUPER_ADMIN.value)
        )
        return int(db.scalar(stmt) or 0)

    @staticmethod
    def get_role_by_name(db: Session, role_name: str) -> Role | None:
        stmt = (
            select(Role)
            .options(joinedload(Role.permissions).joinedload(RolePermission.permission))
            .where(Role.name == role_name)
        )
        return db.scalars(stmt).unique().first()

    @staticmethod
    def list_roles(db: Session) -> list[Role]:
        stmt = select(Role).options(
            joinedload(Role.permissions).joinedload(RolePermission.permission)
        ).order_by(Role.id)
        return list(db.scalars(stmt).unique().all())

    @staticmethod
    def get_permissions_by_codes(db: Session, codes: list[str]) -> list[Permission]:
        if not codes:
            return []
        stmt = select(Permission).where(Permission.code.in_(codes))
        return list(db.scalars(stmt).all())

    @staticmethod
    def get_refresh_session_by_hash(db: Session, token_hash: str) -> RefreshSession | None:
        stmt = select(RefreshSession).where(RefreshSession.token_hash == token_hash)
        return db.scalars(stmt).first()

    @staticmethod
    def revoke_session_family(
        db: Session,
        token_family_id: str,
        reason: str,
        now: datetime | None = None,
    ) -> None:
        ts = now or utcnow()
        db.execute(
            update(RefreshSession)
            .where(
                RefreshSession.token_family_id == token_family_id,
                RefreshSession.revoked_at.is_(None),
            )
            .values(revoked_at=ts, revocation_reason=reason)
        )

    @staticmethod
    def revoke_all_user_sessions(
        db: Session,
        user_id: int,
        reason: str,
        now: datetime | None = None,
    ) -> None:
        ts = now or utcnow()
        db.execute(
            update(RefreshSession)
            .where(
                RefreshSession.user_id == user_id,
                RefreshSession.revoked_at.is_(None),
            )
            .values(revoked_at=ts, revocation_reason=reason)
        )

    @staticmethod
    def get_login_attempt(db: Session, identifier: str) -> LoginAttempt | None:
        stmt = select(LoginAttempt).where(LoginAttempt.identifier == identifier)
        return db.scalars(stmt).first()

    @staticmethod
    def list_users(
        db: Session,
        *,
        search: str | None = None,
        role_name: str | None = None,
        is_active: bool | None = None,
        page: int = 1,
        page_size: int = 20,
    ) -> tuple[list[User], int]:
        stmt = select(User).options(
            joinedload(User.role).joinedload(Role.permissions).joinedload(RolePermission.permission),
            joinedload(User.department_scopes),
        )
        count_stmt = select(func.count(User.id))

        if role_name:
            stmt = stmt.join(Role, User.role_id == Role.id).where(Role.name == role_name)
            count_stmt = count_stmt.join(Role, User.role_id == Role.id).where(
                Role.name == role_name
            )
        if is_active is not None:
            stmt = stmt.where(User.is_active.is_(is_active))
            count_stmt = count_stmt.where(User.is_active.is_(is_active))
        if search:
            pattern = f"%{search.strip()}%"
            cond = User.email.ilike(pattern) | User.full_name.ilike(pattern)
            stmt = stmt.where(cond)
            count_stmt = count_stmt.where(cond)

        total = int(db.scalar(count_stmt) or 0)
        stmt = stmt.order_by(User.id).offset((page - 1) * page_size).limit(page_size)
        items = list(db.scalars(stmt).unique().all())
        return items, total

    @staticmethod
    def replace_user_scopes(db: Session, user_id: int, department_ids: list[int]) -> None:
        db.query(UserDepartmentScope).filter(UserDepartmentScope.user_id == user_id).delete()
        for dept_id in sorted(set(department_ids)):
            db.add(UserDepartmentScope(user_id=user_id, department_id=dept_id))
