import uuid
from datetime import UTC, datetime, timedelta

from fastapi import status
from sqlalchemy.orm import Session

from app.audit.logger import record_audit_event
from app.core.config import Settings
from app.core.exceptions import AppError
from app.core.security import (
    create_access_token,
    generate_opaque_token,
    hash_password,
    hash_token,
    verify_password,
)
from app.models.auth import LoginAttempt, RefreshSession, RoleName, User
from app.models.base import utcnow
from app.permissions.seed import ensure_rbac_seeded
from app.repositories.auth_repo import AuthRepository
from app.schemas.auth import TokenResponse, UserSummary


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt


def build_user_summary(user: User) -> UserSummary:
    permissions = sorted({rp.permission.code for rp in user.role.permissions})
    department_ids = sorted({scope.department_id for scope in user.department_scopes})
    return UserSummary(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role.name,
        is_active=user.is_active,
        department_ids=department_ids,
        permissions=permissions,
        last_login_at=user.last_login_at,
    )


class AuthService:
    """Authentication, token rotation, reuse detection, lockout, and bootstrap service."""

    @staticmethod
    def bootstrap_super_admin(
        db: Session,
        *,
        email: str,
        full_name: str,
        password: str,
        ip_address: str | None = None,
    ) -> UserSummary:
        ensure_rbac_seeded(db)
        if AuthRepository.count_all_super_admins(db) > 0:
            raise AppError(
                code="BOOTSTRAP_DISABLED",
                message="Initial SUPER_ADMIN has already been bootstrapped.",
                status_code=status.HTTP_409_CONFLICT,
            )

        role = AuthRepository.get_role_by_name(db, RoleName.SUPER_ADMIN.value)
        if role is None:
            raise AppError(
                code="ROLE_NOT_FOUND",
                message="SUPER_ADMIN role is missing.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        normalized_email = email.strip().lower()
        if AuthRepository.get_user_by_email(db, normalized_email) is not None:
            raise AppError(
                code="EMAIL_ALREADY_EXISTS",
                message="A user with this email already exists.",
                status_code=status.HTTP_409_CONFLICT,
            )

        user = User(
            email=normalized_email,
            full_name=full_name.strip(),
            password_hash=hash_password(password),
            role_id=role.id,
            is_active=True,
            token_version=1,
        )
        db.add(user)
        db.flush()
        record_audit_event(
            db,
            actor_user_id=user.id,
            actor_role=RoleName.SUPER_ADMIN.value,
            action="SUPER_ADMIN_BOOTSTRAPPED",
            resource_type="user",
            resource_id=user.id,
            ip_address=ip_address,
            details={"email": normalized_email},
        )
        db.commit()
        loaded = AuthRepository.get_user_by_id(db, user.id)
        if loaded is None:
            raise AppError(
                code="USER_NOT_FOUND",
                message="Bootstrapped user could not be reloaded.",
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )
        return build_user_summary(loaded)

    @staticmethod
    def login(
        db: Session,
        *,
        email: str,
        password: str,
        settings: Settings,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> TokenResponse:
        normalized_email = email.strip().lower()
        now = utcnow()

        attempt = AuthRepository.get_login_attempt(db, normalized_email)
        locked_until = _as_utc(attempt.locked_until) if attempt else None
        if attempt and locked_until and locked_until > now:
            retry_after = max(1, int((locked_until - now).total_seconds()))
            record_audit_event(
                db,
                actor_user_id=None,
                actor_role=RoleName.PUBLIC.value,
                action="AUTH_LOGIN_BLOCKED_LOCKOUT",
                resource_type="auth",
                outcome="DENIED",
                ip_address=ip_address,
                details={"email": normalized_email, "retry_after_seconds": retry_after},
                commit=True,
            )
            raise AppError(
                code="ACCOUNT_LOCKED",
                message="Too many failed login attempts. Account is temporarily locked.",
                status_code=status.HTTP_423_LOCKED,
                details={"retry_after_seconds": retry_after},
            )

        user = AuthRepository.get_user_by_email(db, normalized_email)
        if user is None or not verify_password(password, user.password_hash):
            AuthService._record_failed_login(
                db,
                identifier=normalized_email,
                settings=settings,
                now=now,
                ip_address=ip_address,
            )
            raise AppError(
                code="INVALID_CREDENTIALS",
                message="Invalid email or password.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        if not user.is_active:
            record_audit_event(
                db,
                actor_user_id=user.id,
                actor_role=user.role.name,
                action="AUTH_LOGIN_INACTIVE_USER",
                resource_type="auth",
                resource_id=user.id,
                outcome="DENIED",
                ip_address=ip_address,
                commit=True,
            )
            raise AppError(
                code="USER_INACTIVE",
                message="User account is inactive.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        # Reset failed attempts on successful login.
        if attempt is not None:
            attempt.failed_count = 0
            attempt.locked_until = None

        user.last_login_at = now
        raw_refresh = generate_opaque_token()
        family_id = str(uuid.uuid4())
        session = RefreshSession(
            user_id=user.id,
            token_family_id=family_id,
            token_hash=hash_token(raw_refresh),
            expires_at=now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
            ip_address=ip_address,
            user_agent=user_agent[:255] if user_agent else None,
        )
        db.add(session)
        record_audit_event(
            db,
            actor_user_id=user.id,
            actor_role=user.role.name,
            action="AUTH_LOGIN_SUCCESS",
            resource_type="session",
            resource_id=family_id,
            ip_address=ip_address,
        )
        db.commit()

        access_token = create_access_token(
            user_id=user.id,
            token_version=user.token_version,
            settings=settings,
        )
        return TokenResponse(
            access_token=access_token,
            refresh_token=raw_refresh,
            expires_in_seconds=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        )

    @staticmethod
    def _record_failed_login(
        db: Session,
        *,
        identifier: str,
        settings: Settings,
        now: datetime,
        ip_address: str | None,
    ) -> None:
        attempt = AuthRepository.get_login_attempt(db, identifier)
        if attempt is None:
            attempt = LoginAttempt(identifier=identifier, failed_count=1, last_failed_at=now)
            db.add(attempt)
        else:
            attempt.failed_count += 1
            attempt.last_failed_at = now

        if attempt.failed_count >= settings.LOGIN_MAX_FAILED_ATTEMPTS:
            overflow = attempt.failed_count - settings.LOGIN_MAX_FAILED_ATTEMPTS
            lock_seconds = min(3600, settings.LOGIN_LOCKOUT_BASE_SECONDS * (2**overflow))
            attempt.locked_until = now + timedelta(seconds=lock_seconds)

        record_audit_event(
            db,
            actor_user_id=None,
            actor_role=RoleName.PUBLIC.value,
            action="AUTH_LOGIN_FAILED",
            resource_type="auth",
            outcome="DENIED",
            ip_address=ip_address,
            details={"email": identifier, "failed_count": attempt.failed_count},
        )
        db.commit()

    @staticmethod
    def refresh(
        db: Session,
        *,
        raw_refresh_token: str,
        settings: Settings,
        ip_address: str | None = None,
        user_agent: str | None = None,
    ) -> TokenResponse:
        now = utcnow()
        token_hash = hash_token(raw_refresh_token)
        session = AuthRepository.get_refresh_session_by_hash(db, token_hash)

        if session is None:
            raise AppError(
                code="INVALID_REFRESH_TOKEN",
                message="Refresh token is invalid.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        user = AuthRepository.get_user_by_id(db, session.user_id)
        if user is None or not user.is_active:
            AuthRepository.revoke_session_family(
                db, session.token_family_id, "USER_INACTIVE", now=now
            )
            db.commit()
            raise AppError(
                code="INVALID_REFRESH_TOKEN",
                message="User account is inactive.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        # Reuse detection: if token was already rotated or revoked, revoke entire family!
        if session.revoked_at is not None or session.replaced_by_session_id is not None:
            AuthRepository.revoke_session_family(
                db, session.token_family_id, "REFRESH_REUSE_DETECTED", now=now
            )
            user.token_version += 1
            record_audit_event(
                db,
                actor_user_id=user.id,
                actor_role=user.role.name,
                action="AUTH_REFRESH_REUSE_DETECTED",
                resource_type="session",
                resource_id=session.token_family_id,
                outcome="DENIED",
                ip_address=ip_address,
                details={"session_id": session.id},
            )
            db.commit()
            raise AppError(
                code="REFRESH_TOKEN_REUSED",
                message="Refresh token reuse detected. All sessions in this family were revoked.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        expires_at = _as_utc(session.expires_at)
        if expires_at is None or expires_at <= now:
            session.revoked_at = now
            session.revocation_reason = "EXPIRED"
            db.commit()
            raise AppError(
                code="REFRESH_TOKEN_EXPIRED",
                message="Refresh token has expired.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        new_raw_refresh = generate_opaque_token()
        new_session = RefreshSession(
            user_id=user.id,
            token_family_id=session.token_family_id,
            token_hash=hash_token(new_raw_refresh),
            expires_at=now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
            ip_address=ip_address,
            user_agent=user_agent[:255] if user_agent else None,
        )
        db.add(new_session)
        db.flush()

        session.revoked_at = now
        session.revocation_reason = "ROTATED"
        session.replaced_by_session_id = new_session.id

        record_audit_event(
            db,
            actor_user_id=user.id,
            actor_role=user.role.name,
            action="AUTH_TOKEN_REFRESHED",
            resource_type="session",
            resource_id=session.token_family_id,
            ip_address=ip_address,
        )
        db.commit()

        access_token = create_access_token(
            user_id=user.id,
            token_version=user.token_version,
            settings=settings,
        )
        return TokenResponse(
            access_token=access_token,
            refresh_token=new_raw_refresh,
            expires_in_seconds=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        )

    @staticmethod
    def logout(
        db: Session,
        *,
        user: User,
        raw_refresh_token: str | None = None,
        revoke_all_sessions: bool = False,
        ip_address: str | None = None,
    ) -> None:
        now = utcnow()
        if revoke_all_sessions or not raw_refresh_token:
            AuthRepository.revoke_all_user_sessions(db, user.id, "LOGOUT_ALL", now=now)
            user.token_version += 1
        else:
            session = AuthRepository.get_refresh_session_by_hash(
                db, hash_token(raw_refresh_token)
            )
            if session is not None and session.user_id == user.id:
                AuthRepository.revoke_session_family(
                    db, session.token_family_id, "LOGOUT", now=now
                )

        record_audit_event(
            db,
            actor_user_id=user.id,
            actor_role=user.role.name,
            action="AUTH_LOGOUT",
            resource_type="session",
            resource_id=user.id,
            ip_address=ip_address,
            details={"revoke_all_sessions": revoke_all_sessions},
        )
        db.commit()

    @staticmethod
    def change_password(
        db: Session,
        *,
        user: User,
        current_password: str,
        new_password: str,
        ip_address: str | None = None,
    ) -> None:
        if not verify_password(current_password, user.password_hash):
            raise AppError(
                code="INVALID_CURRENT_PASSWORD",
                message="Current password is incorrect.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        user.password_hash = hash_password(new_password)
        user.token_version += 1
        AuthRepository.revoke_all_user_sessions(db, user.id, "PASSWORD_CHANGED")
        record_audit_event(
            db,
            actor_user_id=user.id,
            actor_role=user.role.name,
            action="AUTH_PASSWORD_CHANGED",
            resource_type="user",
            resource_id=user.id,
            ip_address=ip_address,
        )
        db.commit()
