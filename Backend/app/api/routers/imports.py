from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, File, UploadFile, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.dependencies.authz import GLOBAL_SCOPE_ROLES, require_permissions
from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.exceptions import AppError
from app.imports.service import ImportService
from app.imports.validators import read_and_validate_upload
from app.models.audit import ImportJob
from app.models.auth import User

router = APIRouter(prefix="/imports", tags=["Imports"])


class ImportJobResponse(BaseModel):
    id: int
    entity_type: str
    filename: str
    status: str
    total_rows: int
    imported_rows: int
    errors_json: list[dict[str, Any]]
    created_at: datetime


@router.post(
    "/{entity_type}", response_model=ImportJobResponse, status_code=status.HTTP_201_CREATED
)
async def import_dataset(
    entity_type: str,
    file: UploadFile = File(...),
    actor: User = Depends(require_permissions("imports:write")),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ImportJobResponse:
    ext, raw = await read_and_validate_upload(file, settings)
    job = ImportService.run_import(
        db,
        actor=actor,
        entity_type=entity_type,
        filename=file.filename or f"upload{ext}",
        ext=ext,
        raw=raw,
        settings=settings,
    )
    return ImportJobResponse.model_validate(job, from_attributes=True)


@router.get("/{job_id}", response_model=ImportJobResponse)
def get_import_job(
    job_id: int,
    actor: User = Depends(require_permissions("imports:write")),
    db: Session = Depends(get_db),
) -> ImportJobResponse:
    job = db.get(ImportJob, job_id)
    if job is None:
        raise AppError(
            code="IMPORT_JOB_NOT_FOUND",
            message="Import job not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    if actor.role.name not in GLOBAL_SCOPE_ROLES and job.uploaded_by_user_id != actor.id:
        raise AppError(
            code="IMPORT_JOB_NOT_FOUND",
            message="Import job not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    return ImportJobResponse.model_validate(job, from_attributes=True)
