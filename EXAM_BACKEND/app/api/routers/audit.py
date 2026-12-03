from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.dependencies.authz import require_permissions
from app.api.dependencies.pagination import PaginationParams, get_pagination
from app.core.database import get_db
from app.models.audit import AuditLog
from app.models.auth import User
from app.schemas.common import PaginatedResponse

router = APIRouter(prefix="/audit", tags=["Audit"])


class AuditLogResponse(BaseModel):
    id: int
    created_at: datetime
    actor_user_id: int | None = None
    actor_role: str
    action: str
    resource_type: str
    resource_id: str | None = None
    department_id: int | None = None
    outcome: str
    ip_address: str | None = None
    details_json: dict[str, Any]


@router.get("/logs", response_model=PaginatedResponse[AuditLogResponse])
def list_audit_logs(
    action: str | None = Query(default=None),
    resource_type: str | None = Query(default=None),
    department_id: int | None = Query(default=None),
    outcome: str | None = Query(default=None),
    actor_user_id: int | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    _actor: User = Depends(require_permissions("audit:read")),
    db: Session = Depends(get_db),
) -> PaginatedResponse[AuditLogResponse]:
    stmt = select(AuditLog)
    cnt = select(func.count(AuditLog.id))
    if action:
        stmt = stmt.where(AuditLog.action == action)
        cnt = cnt.where(AuditLog.action == action)
    if resource_type:
        stmt = stmt.where(AuditLog.resource_type == resource_type)
        cnt = cnt.where(AuditLog.resource_type == resource_type)
    if department_id is not None:
        stmt = stmt.where(AuditLog.department_id == department_id)
        cnt = cnt.where(AuditLog.department_id == department_id)
    if outcome:
        stmt = stmt.where(AuditLog.outcome == outcome)
        cnt = cnt.where(AuditLog.outcome == outcome)
    if actor_user_id is not None:
        stmt = stmt.where(AuditLog.actor_user_id == actor_user_id)
        cnt = cnt.where(AuditLog.actor_user_id == actor_user_id)

    total = int(db.scalar(cnt) or 0)
    rows = list(
        db.scalars(
            stmt.order_by(AuditLog.id.desc())
            .offset((pagination.page - 1) * pagination.page_size)
            .limit(pagination.page_size)
        ).all()
    )
    items = [AuditLogResponse.model_validate(r, from_attributes=True) for r in rows]
    return PaginatedResponse(
        items=items, total=total, page=pagination.page, page_size=pagination.page_size
    )
