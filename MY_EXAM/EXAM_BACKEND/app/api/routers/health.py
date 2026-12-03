from fastapi import APIRouter, Depends, status
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.dependencies.auth import public_endpoint
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.schemas.common import HealthResponse

router = APIRouter(tags=["Health"])


@router.get(
    "/health",
    response_model=HealthResponse,
    dependencies=[Depends(public_endpoint)],
    summary="Liveness and database readiness check",
)
def health_check(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> HealthResponse | JSONResponse:
    try:
        db.execute(text("SELECT 1"))
        return HealthResponse(status="ok", database="connected", app_env=settings.APP_ENV)
    except Exception:
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content=HealthResponse(
                status="degraded", database="unavailable", app_env=settings.APP_ENV
            ).model_dump(),
        )
