from datetime import datetime

from pydantic import BaseModel, Field


class BootstrapSuperAdminRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)
    full_name: str = Field(min_length=2, max_length=150)
    password: str = Field(min_length=12, max_length=128)


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=255)
    password: str = Field(min_length=1, max_length=128)


class RefreshRequest(BaseModel):
    refresh_token: str | None = Field(default=None, min_length=20, max_length=512)


class LogoutRequest(BaseModel):
    refresh_token: str | None = Field(default=None, max_length=512)
    revoke_all_sessions: bool = False


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=12, max_length=128)


class AdminResetPasswordRequest(BaseModel):
    new_password: str = Field(min_length=12, max_length=128)


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"  # noqa: S105
    expires_in_seconds: int


class UserSummary(BaseModel):
    id: int
    email: str
    full_name: str
    role: str
    is_active: bool
    department_ids: list[int]
    permissions: list[str]
    last_login_at: datetime | None = None


class UserCreateRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)
    full_name: str = Field(min_length=2, max_length=150)
    password: str = Field(min_length=12, max_length=128)
    role_name: str = Field(min_length=2, max_length=40)
    department_ids: list[int] = Field(default_factory=list)
    is_active: bool = True


class UserUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    role_name: str | None = Field(default=None, min_length=2, max_length=40)
    department_ids: list[int] | None = None
    is_active: bool | None = None


class RoleResponse(BaseModel):
    name: str
    description: str
    permissions: list[str]


class RolePermissionsUpdateRequest(BaseModel):
    permission_codes: list[str]
