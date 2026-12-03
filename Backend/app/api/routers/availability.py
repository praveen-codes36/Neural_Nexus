from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.dependencies.auth import get_current_user
from app.api.dependencies.authz import get_user_permission_codes, require_permissions
from app.api.dependencies.pagination import PaginationParams, get_pagination
from app.core.database import get_db
from app.core.exceptions import AppError
from app.models.auth import User
from app.schemas.common import PaginatedResponse
from app.schemas.domain import (
    AvailabilityCreate,
    AvailabilityResponse,
    AvailabilityReviewRequest,
)
from app.services.domain_service import DomainService

router = APIRouter(prefix="/availability", tags=["Availability"])


@router.get("", response_model=PaginatedResponse[AvailabilityResponse])
def list_availability(
    department_id: int | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    pagination: PaginationParams = Depends(get_pagination),
    actor: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> PaginatedResponse[AvailabilityResponse]:
    perms = get_user_permission_codes(actor)
    if not ({"availability:submit", "availability:review"} & perms):
        raise AppError(
            code="PERMISSION_DENIED",
            message="You do not have permission to view availability requests.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    items, total = DomainService.list_availability(
        db,
        actor=actor,
        department_id=department_id,
        status_filter=status_filter,
        page=pagination.page,
        page_size=pagination.page_size,
    )
    return PaginatedResponse(
        items=items, total=total, page=pagination.page, page_size=pagination.page_size
    )


@router.post("", response_model=AvailabilityResponse, status_code=status.HTTP_201_CREATED)
def submit_availability(
    payload: AvailabilityCreate,
    actor: User = Depends(require_permissions("availability:submit")),
    db: Session = Depends(get_db),
) -> AvailabilityResponse:
    return DomainService.submit_availability(db, actor=actor, payload=payload)


@router.patch("/{request_id}/review", response_model=AvailabilityResponse)
def review_availability(
    request_id: int,
    payload: AvailabilityReviewRequest,
    actor: User = Depends(require_permissions("availability:review")),
    db: Session = Depends(get_db),
) -> AvailabilityResponse:
    return DomainService.review_availability(
        db, actor=actor, request_id=request_id, payload=payload
    )
