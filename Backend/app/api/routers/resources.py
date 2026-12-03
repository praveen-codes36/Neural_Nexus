from typing import Any

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.dependencies.authz import require_permissions
from app.api.dependencies.pagination import PaginationParams, get_pagination
from app.core.database import get_db
from app.models.auth import User
from app.schemas.common import PaginatedResponse
from app.schemas.domain import (
    ExamDayCreate,
    ExamDayResponse,
    ExamDayUpdate,
    ExamSlotCreate,
    ExamSlotResponse,
    ExamSlotUpdate,
    FacultyCreate,
    FacultyResponse,
    FacultyUpdate,
    RoomCreate,
    RoomLayoutUpdate,
    RoomResponse,
    RoomUpdate,
    TACreate,
    TAResponse,
    TAUpdate,
)
from app.services.domain_service import DomainService

router = APIRouter(tags=["Resources"])


# --- Rooms ---
@router.get("/rooms", response_model=PaginatedResponse[RoomResponse])
def list_rooms(
    search: str | None = Query(default=None),
    is_sick_room: bool | None = Query(default=None),
    is_accessible: bool | None = Query(default=None),
    is_active: bool | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    _actor: User = Depends(require_permissions("resources:read")),
    db: Session = Depends(get_db),
) -> PaginatedResponse[RoomResponse]:
    items, total = DomainService.list_rooms(
        db,
        search=search,
        is_sick_room=is_sick_room,
        is_accessible=is_accessible,
        is_active=is_active,
        page=pagination.page,
        page_size=pagination.page_size,
    )
    return PaginatedResponse(
        items=items, total=total, page=pagination.page, page_size=pagination.page_size
    )


@router.post("/rooms", response_model=RoomResponse, status_code=status.HTTP_201_CREATED)
def create_room(
    payload: RoomCreate,
    actor: User = Depends(require_permissions("resources:manage")),
    db: Session = Depends(get_db),
) -> RoomResponse:
    return DomainService.create_room(db, actor=actor, payload=payload)


@router.get("/rooms/{room_id}/layout")
def get_room_layout(
    room_id: int,
    _actor: User = Depends(require_permissions("resources:read")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return DomainService.get_room_layout(db, room_id=room_id)


@router.put("/rooms/{room_id}/layout")
def update_room_layout(
    room_id: int,
    payload: RoomLayoutUpdate,
    actor: User = Depends(require_permissions("resources:manage")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return DomainService.save_room_layout(
        db,
        actor=actor,
        room_id=room_id,
        payload=payload,
    )


@router.patch("/rooms/{room_id}", response_model=RoomResponse)
def update_room(
    room_id: int,
    payload: RoomUpdate,
    actor: User = Depends(require_permissions("resources:manage")),
    db: Session = Depends(get_db),
) -> RoomResponse:
    return DomainService.update_room(db, actor=actor, room_id=room_id, payload=payload)


@router.delete("/rooms/{room_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_room(
    room_id: int,
    _actor: User = Depends(require_permissions("resources:manage")),
    db: Session = Depends(get_db),
) -> None:
    DomainService.delete_room(db, room_id=room_id)


# --- Faculty ---
@router.get("/faculty", response_model=PaginatedResponse[FacultyResponse])
def list_faculty(
    department_id: int | None = Query(default=None),
    search: str | None = Query(default=None),
    is_active: bool | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    actor: User = Depends(require_permissions("resources:read")),
    db: Session = Depends(get_db),
) -> PaginatedResponse[FacultyResponse]:
    items, total = DomainService.list_faculty(
        db,
        actor=actor,
        department_id=department_id,
        search=search,
        is_active=is_active,
        page=pagination.page,
        page_size=pagination.page_size,
    )
    return PaginatedResponse(
        items=items, total=total, page=pagination.page, page_size=pagination.page_size
    )


@router.post("/faculty", response_model=FacultyResponse, status_code=status.HTTP_201_CREATED)
def create_faculty(
    payload: FacultyCreate,
    actor: User = Depends(require_permissions("resources:manage")),
    db: Session = Depends(get_db),
) -> FacultyResponse:
    return DomainService.create_faculty(db, actor=actor, payload=payload)


@router.patch("/faculty/{faculty_id}", response_model=FacultyResponse)
def update_faculty(
    faculty_id: int,
    payload: FacultyUpdate,
    actor: User = Depends(require_permissions("resources:manage")),
    db: Session = Depends(get_db),
) -> FacultyResponse:
    return DomainService.update_faculty(db, actor=actor, faculty_id=faculty_id, payload=payload)


# --- TAs ---
@router.get("/tas", response_model=PaginatedResponse[TAResponse])
def list_tas(
    department_id: int | None = Query(default=None),
    search: str | None = Query(default=None),
    is_active: bool | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    actor: User = Depends(require_permissions("resources:read")),
    db: Session = Depends(get_db),
) -> PaginatedResponse[TAResponse]:
    items, total = DomainService.list_tas(
        db,
        actor=actor,
        department_id=department_id,
        search=search,
        is_active=is_active,
        page=pagination.page,
        page_size=pagination.page_size,
    )
    return PaginatedResponse(
        items=items, total=total, page=pagination.page, page_size=pagination.page_size
    )


@router.post("/tas", response_model=TAResponse, status_code=status.HTTP_201_CREATED)
def create_ta(
    payload: TACreate,
    actor: User = Depends(require_permissions("resources:manage")),
    db: Session = Depends(get_db),
) -> TAResponse:
    return DomainService.create_ta(db, actor=actor, payload=payload)


@router.patch("/tas/{ta_id}", response_model=TAResponse)
def update_ta(
    ta_id: int,
    payload: TAUpdate,
    actor: User = Depends(require_permissions("resources:manage")),
    db: Session = Depends(get_db),
) -> TAResponse:
    return DomainService.update_ta(db, actor=actor, ta_id=ta_id, payload=payload)


# --- Exam Days & Slots ---
@router.get("/exam-days", response_model=PaginatedResponse[ExamDayResponse])
def list_exam_days(
    semester_id: int | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    _actor: User = Depends(require_permissions("resources:read")),
    db: Session = Depends(get_db),
) -> PaginatedResponse[ExamDayResponse]:
    items, total = DomainService.list_exam_days(
        db, semester_id=semester_id, page=pagination.page, page_size=pagination.page_size
    )
    return PaginatedResponse(
        items=items, total=total, page=pagination.page, page_size=pagination.page_size
    )


@router.post("/exam-days", response_model=ExamDayResponse, status_code=status.HTTP_201_CREATED)
def create_exam_day(
    payload: ExamDayCreate,
    _actor: User = Depends(require_permissions("resources:manage")),
    db: Session = Depends(get_db),
) -> ExamDayResponse:
    return DomainService.create_exam_day(db, payload=payload)


@router.patch("/exam-days/{exam_day_id}", response_model=ExamDayResponse)
def update_exam_day(
    exam_day_id: int,
    payload: ExamDayUpdate,
    _actor: User = Depends(require_permissions("resources:manage")),
    db: Session = Depends(get_db),
) -> ExamDayResponse:
    return DomainService.update_exam_day(db, exam_day_id=exam_day_id, payload=payload)


@router.get("/exam-slots", response_model=PaginatedResponse[ExamSlotResponse])
def list_exam_slots(
    exam_day_id: int | None = Query(default=None),
    semester_id: int | None = Query(default=None),
    pagination: PaginationParams = Depends(get_pagination),
    _actor: User = Depends(require_permissions("resources:read")),
    db: Session = Depends(get_db),
) -> PaginatedResponse[ExamSlotResponse]:
    items, total = DomainService.list_exam_slots(
        db,
        exam_day_id=exam_day_id,
        semester_id=semester_id,
        page=pagination.page,
        page_size=pagination.page_size,
    )
    return PaginatedResponse(
        items=items, total=total, page=pagination.page, page_size=pagination.page_size
    )


@router.post("/exam-slots", response_model=ExamSlotResponse, status_code=status.HTTP_201_CREATED)
def create_exam_slot(
    payload: ExamSlotCreate,
    _actor: User = Depends(require_permissions("resources:manage")),
    db: Session = Depends(get_db),
) -> ExamSlotResponse:
    return DomainService.create_exam_slot(db, payload=payload)


@router.patch("/exam-slots/{slot_id}", response_model=ExamSlotResponse)
def update_exam_slot(
    slot_id: int,
    payload: ExamSlotUpdate,
    _actor: User = Depends(require_permissions("resources:manage")),
    db: Session = Depends(get_db),
) -> ExamSlotResponse:
    return DomainService.update_exam_slot(db, slot_id=slot_id, payload=payload)
