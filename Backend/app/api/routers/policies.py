from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.dependencies.authz import require_permissions
from app.core.database import get_db
from app.models.auth import User
from app.schemas.domain import (
    PolicyConfigResponse,
    PolicyConfigUpsert,
    PolicyRevisionResponse,
)
from app.services.policy_service import PolicyService

router = APIRouter(prefix="/policies", tags=["Policies"])


@router.get("/{semester_id}", response_model=PolicyConfigResponse)
def get_policy(
    semester_id: int,
    _actor: User = Depends(require_permissions("policies:read")),
    db: Session = Depends(get_db),
) -> PolicyConfigResponse:
    return PolicyService.get_policy(db, semester_id)


@router.put("/{semester_id}", response_model=PolicyConfigResponse)
def upsert_policy(
    semester_id: int,
    payload: PolicyConfigUpsert,
    actor: User = Depends(require_permissions("policies:write")),
    db: Session = Depends(get_db),
) -> PolicyConfigResponse:
    return PolicyService.upsert_policy(
        db, actor=actor, semester_id=semester_id, payload=payload
    )


@router.get("/{semester_id}/revisions", response_model=list[PolicyRevisionResponse])
def list_policy_revisions(
    semester_id: int,
    _actor: User = Depends(require_permissions("policies:read")),
    db: Session = Depends(get_db),
) -> list[PolicyRevisionResponse]:
    return PolicyService.list_revisions(db, semester_id)
