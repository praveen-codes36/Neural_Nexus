from typing import Any

from fastapi import status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.dependencies.authz import GLOBAL_SCOPE_ROLES, get_user_department_ids
from app.audit.logger import record_audit_event
from app.core.exceptions import AppError
from app.exports.pdf import export_table_to_pdf_bytes
from app.exports.tabular import export_to_csv_bytes, export_to_xlsx_bytes
from app.models.academic import Course, Department, Student
from app.models.auth import RoleName, User
from app.models.resource import Room

SUPPORTED_EXPORT_ENTITIES = {"students", "courses", "rooms"}
SUPPORTED_EXPORT_FORMATS = {"csv", "xlsx", "pdf"}


class ExportService:
    """Authorized, scope-filtered, formula-safe dataset and report exporter."""

    @staticmethod
    def export_dataset(
        db: Session,
        *,
        actor: User,
        entity_type: str,
        fmt: str,
    ) -> tuple[bytes, str, str]:
        if entity_type not in SUPPORTED_EXPORT_ENTITIES:
            raise AppError(
                code="UNSUPPORTED_EXPORT_ENTITY",
                message=f"Unsupported export entity: {entity_type}",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        if fmt not in SUPPORTED_EXPORT_FORMATS:
            raise AppError(
                code="UNSUPPORTED_EXPORT_FORMAT",
                message=f"Unsupported export format: {fmt}",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        # Restrict exports to global coordinators, auditors, or scoped dept coordinators.
        if actor.role.name in GLOBAL_SCOPE_ROLES:
            allowed_depts: set[int] | None = None
        elif actor.role.name == RoleName.DEPT_COORDINATOR.value:
            allowed_depts = get_user_department_ids(actor)
        else:
            raise AppError(
                code="EXPORT_FORBIDDEN",
                message="Your role is not authorized to export institutional datasets.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        depts = {d.id: d.code for d in db.scalars(select(Department)).all()}
        headers: list[str]
        rows: list[list[Any]]

        if entity_type == "students":
            stmt = select(Student).order_by(Student.id)
            if allowed_depts is not None:
                stmt = stmt.where(Student.department_id.in_(allowed_depts))
            students = list(db.scalars(stmt).all())
            # Never export raw accessibility notes in bulk tabular exports; mask for auditor.
            headers = ["roll_number", "full_name", "department_code", "is_active"]
            rows = [
                [s.roll_number, s.full_name, depts.get(s.department_id, ""), s.is_active]
                for s in students
            ]
        elif entity_type == "courses":
            stmt = select(Course).order_by(Course.id)
            if allowed_depts is not None:
                stmt = stmt.where(Course.department_id.in_(allowed_depts))
            courses = list(db.scalars(stmt).all())
            headers = ["code", "title", "department_code", "exam_duration_minutes", "is_active"]
            rows = [
                [
                    c.code,
                    c.title,
                    depts.get(c.department_id, ""),
                    c.exam_duration_minutes,
                    c.is_active,
                ]
                for c in courses
            ]
        else:
            rooms = list(db.scalars(select(Room).order_by(Room.id)).all())
            headers = [
                "code",
                "building",
                "floor",
                "rows",
                "cols",
                "regular_capacity",
                "is_accessible",
                "is_sick_room",
            ]
            rows = [
                [
                    r.code,
                    r.building,
                    r.floor,
                    r.rows,
                    r.cols,
                    r.regular_capacity,
                    r.is_accessible,
                    r.is_sick_room,
                ]
                for r in rooms
            ]

        if fmt == "csv":
            payload = export_to_csv_bytes(headers, rows)
            media_type = "text/csv; charset=utf-8"
        elif fmt == "xlsx":
            payload = export_to_xlsx_bytes(entity_type.title(), headers, rows)
            media_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        else:
            payload = export_table_to_pdf_bytes(
                f"ExamSync {entity_type.title()} Report", headers, rows
            )
            media_type = "application/pdf"

        record_audit_event(
            db,
            actor_user_id=actor.id,
            actor_role=actor.role.name,
            action="DATA_EXPORTED",
            resource_type="export",
            resource_id=entity_type,
            details={"format": fmt, "row_count": len(rows)},
            commit=True,
        )
        return payload, media_type, f"{entity_type}.{fmt}"
