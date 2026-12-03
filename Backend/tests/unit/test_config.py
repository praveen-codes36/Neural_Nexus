import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_cors_parses_comma_separated_string() -> None:
    settings = Settings(CORS_ALLOWED_ORIGINS="http://localhost:5173, https://exam.uni.edu")
    assert settings.CORS_ALLOWED_ORIGINS == ["http://localhost:5173", "https://exam.uni.edu"]


def test_wildcard_cors_rejected_in_production() -> None:
    with pytest.raises(ValidationError):
        Settings(
            APP_ENV="production",
            CORS_ALLOWED_ORIGINS=["*"],
            JWT_SECRET_KEY="a_very_strong_random_production_secret_key_123456",
        )


def test_default_jwt_secret_rejected_in_production() -> None:
    with pytest.raises(ValidationError):
        Settings(
            APP_ENV="production",
            CORS_ALLOWED_ORIGINS=["https://exam.uni.edu"],
            JWT_SECRET_KEY="dev-only-change-me-in-production-at-least-32-chars",
        )
