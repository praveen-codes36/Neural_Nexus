import io
from typing import Any

import pandas as pd
from fastapi import status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.dependencies.authz import GLOBAL_SCOPE_ROLES, get_user_department_ids
from app.audit.logger import record_audit_event
from app.core.config import Settings
from app.core.exceptions import AppError
from app.imports.validators import is_formula_injection
from app.models.academic import Course, Department, Registration, Semester, Student
from app.models.audit import ImportJob
from app.models.auth import RoleName, User
from app.models.resource import Room

SUPPORTED_IMPORT_ENTITIES = {"students", "courses", "registrations", "rooms"}


def parse_tabular_bytes(ext: str, raw: bytes, max_rows: int) -> list[dict[str, Any]]:
    """Parse CSV or XLSX bytes into normalized row dicts."""
    if ext == ".csv":
        df = pd.read_csv(io.BytesIO(raw), dtype=str, keep_default_na=False)
    else:
        df = pd.read_excel(io.BytesIO(raw), dtype=str, keep_default_na=False, engine="openpyxl")

    if len(df) > max_rows:
        raise AppError(
            code="TOO_MANY_ROWS",
            message=f"Import exceeds maximum row limit of {max_rows}.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    df.columns = [str(c).strip().lower() for c in df.columns]
    return df.to_dict(orient="records")


def _parse_bool(val: Any, default: bool = False) -> bool:
    s = str(val).strip().lower()
    if not s:
        return default
    if s in {"1", "true", "yes", "y"}:
        return True
    if s in {"0", "false", "no", "n"}:
        return False
    raise ValueError(f"Invalid boolean value: {val}")


class ImportService:
    """Transactional, scope-enforced CSV/XLSX dataset importer."""

    @staticmethod
    def run_import(
        db: Session,
        *,
        actor: User,
        entity_type: str,
        filename: str,
        ext: str,
        raw: bytes,
        settings: Settings,
    ) -> ImportJob:
        if entity_type not in SUPPORTED_IMPORT_ENTITIES:
            raise AppError(
                code="UNSUPPORTED_IMPORT_ENTITY",
                message=f"Unsupported import entity: {entity_type}",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        rows = parse_tabular_bytes(ext, raw, settings.MAX_IMPORT_ROWS)
        allowed_depts: set[int] | None = None
        if actor.role.name not in GLOBAL_SCOPE_ROLES:
            if actor.role.name == RoleName.DEPT_COORDINATOR.value:
                allowed_depts = get_user_department_ids(actor)
            else:
                allowed_depts = set()

        depts_by_code = {d.code.upper(): d for d in db.scalars(select(Department)).all()}
        sems_by_code = {s.code.upper(): s for s in db.scalars(select(Semester)).all()}

        errors: list[dict[str, Any]] = []
        imported_count = 0

        # Execute domain writes inside a savepoint so any failure rolls back cleanly.
        savepoint = db.begin_nested()
        try:
            for idx, row in enumerate(rows, start=2):
                for col, val in row.items():
                    if is_formula_injection(val):
                        errors.append(
                            {
                                "row": idx,
                                "field": col,
                                "error": "Potential spreadsheet formula injection blocked.",
                            }
                        )
                        continue
                if any(e["row"] == idx for e in errors):
                    continue

                try:
                    if entity_type == "students":
                        ImportService._import_student_row(
                            db, row, depts_by_code, sems_by_code, allowed_depts
                        )
                    elif entity_type == "courses":
                        ImportService._import_course_row(
                            db, row, depts_by_code, sems_by_code, allowed_depts
                        )
                    elif entity_type == "rooms":
                        if allowed_depts is not None:
                            raise PermissionError("Only global coordinators may import rooms.")
                        ImportService._import_room_row(db, row)
                    elif entity_type == "registrations":
                        ImportService._import_registration_row(db, row, sems_by_code, allowed_depts)
                    imported_count += 1
                except Exception as exc:
                    errors.append({"row": idx, "error": str(exc)})

            if errors:
                savepoint.rollback()
                imported_count = 0
                job_status = "FAILED"
            else:
                savepoint.commit()
                job_status = "COMPLETED"
        except Exception:
            savepoint.rollback()
            raise

        job = ImportJob(
            entity_type=entity_type,
            filename=filename[:255],
            uploaded_by_user_id=actor.id,
            status=job_status,
            total_rows=len(rows),
            imported_rows=imported_count,
            errors_json=errors[:200],
        )
        db.add(job)
        record_audit_event(
            db,
            actor_user_id=actor.id,
            actor_role=actor.role.name,
            action="DATA_IMPORTED" if job_status == "COMPLETED" else "DATA_IMPORT_FAILED",
            resource_type="import_job",
            resource_id=entity_type,
            outcome="SUCCESS" if job_status == "COMPLETED" else "FAILED",
            details={
                "entity_type": entity_type,
                "total_rows": len(rows),
                "imported_rows": imported_count,
                "error_count": len(errors),
            },
        )
        db.commit()
        db.refresh(job)
        return job

    @staticmethod
    def _import_student_row(
        db: Session,
        row: dict[str, Any],
        depts_by_code: dict[str, Department],
        sems_by_code: dict[str, Semester],
        allowed_depts: set[int] | None,
    ) -> None:
        roll = str(row.get("roll_number", "")).strip().upper()
        name = str(row.get("full_name", "")).strip()
        dept_code = str(row.get("department_code", "")).strip().upper()
        sem_code = str(row.get("semester_code", "")).strip().upper()
        if not roll or not name or dept_code not in depts_by_code or sem_code not in sems_by_code:
            raise ValueError(
                "Required fields: roll_number, full_name, department_code, semester_code"
            )
        dept = depts_by_code[dept_code]
        if allowed_depts is not None and dept.id not in allowed_depts:
            raise PermissionError(f"Department '{dept_code}' is outside your scope.")

        existing = db.scalars(select(Student).where(Student.roll_number == roll)).first()
        if existing is not None:
            raise ValueError(f"Duplicate roll_number: {roll}")

        db.add(
            Student(
                roll_number=roll,
                full_name=name,
                department_id=dept.id,
                semester_id=sems_by_code[sem_code].id,
                is_pwd=_parse_bool(row.get("is_pwd", ""), False),
                requires_ground_floor=_parse_bool(row.get("requires_ground_floor", ""), False),
                requires_sick_room=_parse_bool(row.get("requires_sick_room", ""), False),
            )
        )
        db.flush()

    @staticmethod
    def _import_course_row(
        db: Session,
        row: dict[str, Any],
        depts_by_code: dict[str, Department],
        sems_by_code: dict[str, Semester],
        allowed_depts: set[int] | None,
    ) -> None:
        code = str(row.get("code", "")).strip().upper()
        title = str(row.get("title", "")).strip()
        dept_code = str(row.get("department_code", "")).strip().upper()
        sem_code = str(row.get("semester_code", "")).strip().upper()
        if not code or not title or dept_code not in depts_by_code or sem_code not in sems_by_code:
            raise ValueError(
                "Required fields: code, title, valid department_code, valid semester_code"
            )
        dept = depts_by_code[dept_code]
        if allowed_depts is not None and dept.id not in allowed_depts:
            raise PermissionError(f"Department '{dept_code}' is outside your scope.")

        sem = sems_by_code[sem_code]
        existing = db.scalars(
            select(Course).where(Course.semester_id == sem.id, Course.code == code)
        ).first()
        if existing is not None:
            raise ValueError(f"Duplicate course '{code}' in semester '{sem_code}'.")

        duration = int(str(row.get("exam_duration_minutes", "180") or "180"))
        db.add(
            Course(
                code=code,
                title=title,
                department_id=dept.id,
                semester_id=sem.id,
                exam_duration_minutes=duration,
                is_exam_required=_parse_bool(row.get("is_exam_required", "true"), True),
            )
        )
        db.flush()

    @staticmethod
    def _import_room_row(db: Session, row: dict[str, Any]) -> None:
        code = str(row.get("code", "")).strip().upper()
        building = str(row.get("building", "")).strip()
        if not code or not building:
            raise ValueError("Required fields: code, building, rows, cols, regular_capacity")
        rows_cnt = int(str(row["rows"]))
        cols_cnt = int(str(row["cols"]))
        cap = int(str(row["regular_capacity"]))
        if rows_cnt * cols_cnt < cap:
            raise ValueError("rows * cols must be >= regular_capacity")

        if db.scalars(select(Room).where(Room.code == code)).first() is not None:
            raise ValueError(f"Duplicate room code: {code}")

        db.add(
            Room(
                code=code,
                building=building,
                floor=int(str(row.get("floor", "0") or "0")),
                rows=rows_cnt,
                cols=cols_cnt,
                regular_capacity=cap,
                is_ground_floor=_parse_bool(row.get("is_ground_floor", "true"), True),
                is_accessible=_parse_bool(row.get("is_accessible", "false"), False),
                is_sick_room=_parse_bool(row.get("is_sick_room", "false"), False),
            )
        )
        db.flush()

    @staticmethod
    def _import_registration_row(
        db: Session,
        row: dict[str, Any],
        sems_by_code: dict[str, Semester],
        allowed_depts: set[int] | None,
    ) -> None:
        roll = str(row.get("roll_number", "")).strip().upper()
        course_code = str(row.get("course_code", "")).strip().upper()
        sem_code = str(row.get("semester_code", "")).strip().upper()
        if not roll or not course_code or sem_code not in sems_by_code:
            raise ValueError("Required fields: roll_number, course_code, valid semester_code")
        sem = sems_by_code[sem_code]
        student = db.scalars(select(Student).where(Student.roll_number == roll)).first()
        course = db.scalars(
            select(Course).where(Course.semester_id == sem.id, Course.code == course_code)
        ).first()
        if student is None or course is None:
            raise ValueError(f"Student '{roll}' or course '{course_code}' not found.")
        if allowed_depts is not None and student.department_id not in allowed_depts:
            raise PermissionError(f"Student '{roll}' belongs to a department outside your scope.")
        db.add(
            Registration(
                student_id=student.id,
                course_id=course.id,
                semester_id=sem.id,
                is_eligible=_parse_bool(row.get("is_eligible", "true"), True),
            )
        )
        db.flush()
