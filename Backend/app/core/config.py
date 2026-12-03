from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables or .env."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )

    APP_NAME: str = "ExamSync API"
    APP_ENV: Literal["development", "test", "staging", "production"] = "development"
    DEBUG: bool = False
    API_V1_PREFIX: str = "/api/v1"

    DATABASE_URL: str = "sqlite:///./examsync.db"
    CELERY_BROKER_URL: str = "redis://localhost:6379/0"
    CELERY_RESULT_BACKEND: str = "redis://localhost:6379/1"
    CORS_ALLOWED_ORIGINS: list[str] = Field(
        default_factory=lambda: ["http://localhost:5173", "http://127.0.0.1:5173"]
    )

    JWT_SECRET_KEY: str = "dev-only-change-me-in-production-at-least-32-chars"  # noqa: S105
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    SSE_TICKET_EXPIRE_SECONDS: int = 45

    RATE_LIMIT_DEFAULT: str = "120/minute"
    RATE_LIMIT_LOGIN: str = "10/minute"
    RATE_LIMIT_PUBLIC_LOOKUP: str = "15/minute"
    LOGIN_MAX_FAILED_ATTEMPTS: int = 5
    LOGIN_LOCKOUT_BASE_SECONDS: int = 60

    MAX_UPLOAD_SIZE_BYTES: int = 5 * 1024 * 1024
    MAX_IMPORT_ROWS: int = 25000
    MAX_XLSX_UNCOMPRESSED_BYTES: int = 25 * 1024 * 1024

    LOG_LEVEL: str = "INFO"

    @field_validator("CORS_ALLOWED_ORIGINS", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: object) -> list[str]:
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                return []
            if stripped.startswith("["):
                import json

                parsed = json.loads(stripped)
                if isinstance(parsed, list):
                    return [str(item).strip() for item in parsed if str(item).strip()]
            return [origin.strip() for origin in stripped.split(",") if origin.strip()]
        if isinstance(value, list):
            return [str(item).strip() for item in value if str(item).strip()]
        raise ValueError("CORS_ALLOWED_ORIGINS must be a list or comma-separated string.")

    @field_validator("CORS_ALLOWED_ORIGINS")
    @classmethod
    def disallow_wildcard_in_production(cls, origins: list[str], info) -> list[str]:
        app_env = info.data.get("APP_ENV", "development")
        if app_env == "production" and "*" in origins:
            raise ValueError("Wildcard CORS origin '*' is forbidden in production.")
        return origins

    @field_validator("JWT_SECRET_KEY")
    @classmethod
    def validate_jwt_secret(cls, secret: str, info) -> str:
        app_env = info.data.get("APP_ENV", "development")
        if app_env == "production" and (
            len(secret) < 32 or "dev-only" in secret or "change-me" in secret
        ):
            raise ValueError(
                "Production requires a strong, non-default JWT_SECRET_KEY (>=32 chars)."
            )
        return secret


@lru_cache
def get_settings() -> Settings:
    return Settings()
