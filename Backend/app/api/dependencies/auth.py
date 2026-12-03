import jwt
from fastapi import Depends, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.exceptions import AppError
from app.core.security import decode_access_token
from app.models.auth import User
from app.repositories.auth_repo import AuthRepository

_bearer_scheme = HTTPBearer(auto_error=False)


def public_endpoint() -> None:
    """Explicit access policy marker for unauthenticated public endpoints."""
    return None


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> User:
    """Authenticate Bearer JWT and load trusted user, role, permissions, and scopes from DB."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise AppError(
            code="AUTHENTICATION_REQUIRED",
            message="Authentication credentials were not provided.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    try:
        payload = decode_access_token(credentials.credentials, settings)
        user_id = int(payload["sub"])
        token_version = int(payload["tv"])
    except (jwt.PyJWTError, KeyError, ValueError) as exc:
        raise AppError(
            code="INVALID_ACCESS_TOKEN",
            message="Access token is invalid or expired.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        ) from exc

    user = AuthRepository.get_user_by_id(db, user_id)
    if user is None or not user.is_active:
        raise AppError(
            code="USER_INACTIVE_OR_MISSING",
            message="User account is missing or inactive.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    if token_version != user.token_version:
        raise AppError(
            code="TOKEN_REVOKED",
            message="Session has been revoked. Please log in again.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    return user
