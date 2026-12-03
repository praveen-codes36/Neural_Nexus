from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.dependencies.authz import require_permissions
from app.api.dependencies.pagination import PaginationParams, get_pagination
from app.core.database import get_db
from app.models.auth import User
from app.schemas.common import PaginatedResponse
from app.schemas.domain import (
    CourseCreate,
    CourseResponse,
    CourseUpdate,
    RegistrationCreate,
    RegistrationResponse,
    SemesterCreate,
    SemesterResponse,
    SemesterUpdate,
    StudentCreate,
    StudentResponse,
    StudentUpdate,
)
from app.services.domain_service import DomainService

router = APIRouter(tags=["Academics"])


# --- Semesters ---
@router.get("/semesters", response_model=PaginatedResponse[SemesterResponse])
def list_semesters(
    search: str | None = Query(default=None),
    is_active: bool | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    _actor: User = Depends(require_permissions("academics:read")),
    db: Session = Depends(get_db),
) -> PaginatedResponse[SemesterResponse]:
    items, total = DomainService.list_semesters(
        db, search=search, is_active=is_active, page=pagination.page, page_size=pagination.page_size
    )
    return PaginatedResponse(
        items=items, total=total, page=pagination.page, page_size=pagination.page_size
    )


@router.post("/semesters", response_model=SemesterResponse, status_code=status.HTTP_201_CREATED)
def create_semester(
    payload: SemesterCreate,
    actor: User = Depends(require_permissions("academics:manage")),
    db: Session = Depends(get_db),
) -> SemesterResponse:
    return DomainService.create_semester(db, actor=actor, payload=payload)


@router.patch("/semesters/{semester_id}", response_model=SemesterResponse)
def update_semester(
    semester_id: int,
    payload: SemesterUpdate,
    actor: User = Depends(require_permissions("academics:manage")),
    db: Session = Depends(get_db),
) -> SemesterResponse:
    return DomainService.update_semester(db, actor=actor, semester_id=semester_id, payload=payload)


# --- Courses ---
@router.get("/courses", response_model=PaginatedResponse[CourseResponse])
def list_courses(
    semester_id: int | None = Query(default=None),
    department_id: int | None = Query(default=None),
    search: str | None = Query(default=None),
    is_active: bool | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    actor: User = Depends(require_permissions("academics:read")),
    db: Session = Depends(get_db),
) -> PaginatedResponse[CourseResponse]:
    items, total = DomainService.list_courses(
        db,
        actor=actor,
        semester_id=semester_id,
        department_id=department_id,
        search=search,
        is_active=is_active,
        page=pagination.page,
        page_size=pagination.page_size,
    )
    return PaginatedResponse(
        items=items, total=total, page=pagination.page, page_size=pagination.page_size
    )


@router.post("/courses", response_model=CourseResponse, status_code=status.HTTP_201_CREATED)
def create_course(
    payload: CourseCreate,
    actor: User = Depends(require_permissions("academics:manage")),
    db: Session = Depends(get_db),
) -> CourseResponse:
    return DomainService.create_course(db, actor=actor, payload=payload)


@router.patch("/courses/{course_id}", response_model=CourseResponse)
def update_course(
    course_id: int,
    payload: CourseUpdate,
    actor: User = Depends(require_permissions("academics:manage")),
    db: Session = Depends(get_db),
) -> CourseResponse:
    return DomainService.update_course(db, actor=actor, course_id=course_id, payload=payload)


@router.delete("/courses/{course_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_course(
    course_id: int,
    actor: User = Depends(require_permissions("academics:manage")),
    db: Session = Depends(get_db),
) -> None:
    DomainService.delete_course(db, actor=actor, course_id=course_id)


# --- Students ---
@router.get("/students", response_model=PaginatedResponse[StudentResponse])
def list_students(
    semester_id: int | None = Query(default=None),
    department_id: int | None = Query(default=None),
    search: str | None = Query(default=None),
    is_active: bool | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    actor: User = Depends(require_permissions("academics:read")),
    db: Session = Depends(get_db),
) -> PaginatedResponse[StudentResponse]:
    items, total = DomainService.list_students(
        db,
        actor=actor,
        semester_id=semester_id,
        department_id=department_id,
        search=search,
        is_active=is_active,
        page=pagination.page,
        page_size=pagination.page_size,
    )
    return PaginatedResponse(
        items=items, total=total, page=pagination.page, page_size=pagination.page_size
    )


@router.post("/students", response_model=StudentResponse, status_code=status.HTTP_201_CREATED)
def create_student(
    payload: StudentCreate,
    actor: User = Depends(require_permissions("academics:manage")),
    db: Session = Depends(get_db),
) -> StudentResponse:
    return DomainService.create_student(db, actor=actor, payload=payload)


@router.patch("/students/{student_id}", response_model=StudentResponse)
def update_student(
    student_id: int,
    payload: StudentUpdate,
    actor: User = Depends(require_permissions("academics:manage")),
    db: Session = Depends(get_db),
) -> StudentResponse:
    return DomainService.update_student(db, actor=actor, student_id=student_id, payload=payload)


@router.delete("/students/{student_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_student(
    student_id: int,
    actor: User = Depends(require_permissions("academics:manage")),
    db: Session = Depends(get_db),
) -> None:
    DomainService.delete_student(db, actor=actor, student_id=student_id)


# --- Registrations ---
@router.get("/registrations", response_model=PaginatedResponse[RegistrationResponse])
def list_registrations(
    semester_id: int | None = Query(default=None),
    course_id: int | None = Query(default=None),
    student_id: int | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    actor: User = Depends(require_permissions("academics:read")),
    db: Session = Depends(get_db),
) -> PaginatedResponse[RegistrationResponse]:
    items, total = DomainService.list_registrations(
        db,
        actor=actor,
        semester_id=semester_id,
        course_id=course_id,
        student_id=student_id,
        page=pagination.page,
        page_size=pagination.page_size,
    )
    return PaginatedResponse(
        items=items, total=total, page=pagination.page, page_size=pagination.page_size
    )


@router.post(
    "/registrations", response_model=RegistrationResponse, status_code=status.HTTP_201_CREATED
)
def create_registration(
    payload: RegistrationCreate,
    actor: User = Depends(require_permissions("academics:manage")),
    db: Session = Depends(get_db),
) -> RegistrationResponse:
    return DomainService.create_registration(db, actor=actor, payload=payload)
