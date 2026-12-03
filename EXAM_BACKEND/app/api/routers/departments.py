from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.dependencies.authz import require_permissions
from app.api.dependencies.pagination import PaginationParams, get_pagination
from app.core.database import get_db
from app.models.auth import User
from app.schemas.common import PaginatedResponse
from app.schemas.domain import DepartmentCreate, DepartmentResponse, DepartmentUpdate
from app.services.domain_service import DomainService

router = APIRouter(prefix="/departments", tags=["Departments"])


@router.get("", response_model=PaginatedResponse[DepartmentResponse])
def list_departments(
    search: str | None = Query(default=None),
    is_active: bool | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    actor: User = Depends(require_permissions("departments:read")),
    db: Session = Depends(get_db),
) -> PaginatedResponse[DepartmentResponse]:
    items, total = DomainService.list_departments(
        db,
        actor=actor,
        search=search,
        is_active=is_active,
        page=pagination.page,
        page_size=pagination.page_size,
    )
    return PaginatedResponse(
        items=items, total=total, page=pagination.page, page_size=pagination.page_size
    )


@router.post("", response_model=DepartmentResponse, status_code=status.HTTP_201_CREATED)
def create_department(
    payload: DepartmentCreate,
    actor: User = Depends(require_permissions("departments:manage")),
    db: Session = Depends(get_db),
) -> DepartmentResponse:
    return DomainService.create_department(db, actor=actor, payload=payload)


@router.patch("/{department_id}", response_model=DepartmentResponse)
def update_department(
    department_id: int,
    payload: DepartmentUpdate,
    actor: User = Depends(require_permissions("departments:manage")),
    db: Session = Depends(get_db),
) -> DepartmentResponse:
    return DomainService.update_department(
        db, actor=actor, department_id=department_id, payload=payload
    )
