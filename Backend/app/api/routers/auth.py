from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.orm import Session

from app.api.dependencies.auth import get_current_user, public_endpoint
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.exceptions import AppError
from app.core.rate_limit import limiter
from app.models.auth import User
from app.schemas.auth import (
    BootstrapSuperAdminRequest,
    ChangePasswordRequest,
    LoginRequest,
    LogoutRequest,
    RefreshRequest,
    TokenResponse,
    UserSummary,
)
from app.services.auth_service import AuthService, build_user_summary

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _client_ip(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.post(
    "/bootstrap",
    response_model=UserSummary,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(public_endpoint)],
    summary="One-time bootstrap of initial SUPER_ADMIN account",
)
def bootstrap_super_admin(
    payload: BootstrapSuperAdminRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> UserSummary:
    return AuthService.bootstrap_super_admin(
        db,
        email=payload.email,
        full_name=payload.full_name,
        password=payload.password,
        ip_address=_client_ip(request),
    )


@router.post(
    "/login",
    response_model=TokenResponse,
    dependencies=[Depends(public_endpoint)],
    summary="Authenticate user and issue access + rotating refresh token",
)
@limiter.limit(lambda: get_settings().RATE_LIMIT_LOGIN)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> TokenResponse:
    result = AuthService.login(
        db,
        email=payload.email,
        password=payload.password,
        settings=settings,
        ip_address=_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )
    response.set_cookie(
        "examsync_refresh",
        result.refresh_token,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
        httponly=True,
        secure=settings.APP_ENV == "production",
        samesite="lax",
        path=f"{settings.API_V1_PREFIX}/auth",
    )
    return result


@router.post(
    "/refresh",
    response_model=TokenResponse,
    dependencies=[Depends(public_endpoint)],
    summary="Rotate refresh token and issue new access token",
)
@limiter.limit(lambda: get_settings().RATE_LIMIT_DEFAULT)
def refresh_token(
    payload: RefreshRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> TokenResponse:
    raw_refresh_token = payload.refresh_token or request.cookies.get("examsync_refresh")
    if not raw_refresh_token:
        raise AppError(
            code="REFRESH_TOKEN_REQUIRED",
            message="A refresh token is required.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    result = AuthService.refresh(
        db,
        raw_refresh_token=raw_refresh_token,
        settings=settings,
        ip_address=_client_ip(request),
        user_agent=request.headers.get("User-Agent"),
    )
    response.set_cookie(
        "examsync_refresh",
        result.refresh_token,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
        httponly=True,
        secure=settings.APP_ENV == "production",
        samesite="lax",
        path=f"{settings.API_V1_PREFIX}/auth",
    )
    return result


@router.post(
    "/logout",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Revoke current refresh session family or all user sessions",
)
def logout(
    response: Response,
    request: Request,
    payload: LogoutRequest = LogoutRequest(),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> None:
    raw_refresh_token = payload.refresh_token or request.cookies.get("examsync_refresh")
    AuthService.logout(
        db,
        user=current_user,
        raw_refresh_token=raw_refresh_token,
        revoke_all_sessions=payload.revoke_all_sessions,
        ip_address=_client_ip(request),
    )
    response.delete_cookie("examsync_refresh", path=f"{settings.API_V1_PREFIX}/auth")


@router.post(
    "/change-password",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Change own password and revoke all active sessions",
)
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    AuthService.change_password(
        db,
        user=current_user,
        current_password=payload.current_password,
        new_password=payload.new_password,
        ip_address=_client_ip(request),
    )


@router.get(
    "/me",
    response_model=UserSummary,
    summary="Get current authenticated user profile, role, permissions, and scopes",
)
def get_me(current_user: User = Depends(get_current_user)) -> UserSummary:
    return build_user_summary(current_user)
