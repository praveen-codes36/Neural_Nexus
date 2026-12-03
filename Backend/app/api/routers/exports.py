from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.api.dependencies.authz import require_permissions
from app.core.database import get_db
from app.exports.service import ExportService
from app.models.auth import User

router = APIRouter(prefix="/exports", tags=["Exports"])


@router.get("/{entity_type}")
def export_dataset(
    entity_type: str,
    fmt: str = Query(default="csv", alias="format"),
    actor: User = Depends(require_permissions("exports:read")),
    db: Session = Depends(get_db),
) -> Response:
    payload, media_type, filename = ExportService.export_dataset(
        db, actor=actor, entity_type=entity_type, fmt=fmt.lower()
    )
    return Response(
        content=payload,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
