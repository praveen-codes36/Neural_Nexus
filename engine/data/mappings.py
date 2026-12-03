"""Optimization-ready entity, registration, availability, and calendar mappings."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
import datetime as dt
from typing import Any

import pandas as pd


def _native_value(val: Any) -> Any:
    """Convert pandas/numpy scalars (including pd.NA) to native Python objects."""
    if pd.isna(val):
        return None
    if hasattr(val, "item"):
        return val.item()
    return val


def _clean_record(record: dict[str, Any]) -> dict[str, Any]:
    return {k: _native_value(v) for k, v in record.items()}


@dataclass(frozen=True)
class OptimizationMappings:
    """Preparatory lookup structures built from normalized ExamSync tables."""

    # A. Student-exam & subject mappings
    student_to_exams: dict[str, set[str]]
    exam_to_students: dict[str, set[str]]
    exam_to_departments: dict[str, str]
    exam_to_semesters: dict[str, int]

    # B. Personnel mappings
    personnel_by_id: dict[str, dict[str, Any]]
    personnel_by_designation: dict[str, list[str]]
    personnel_availability_map: dict[tuple[str, str], bool]
    personnel_regular_quota: dict[str, int | None]
    personnel_reserve_quota: dict[str, int]

    # C. Room mappings
    rooms_by_id: dict[str, dict[str, Any]]
    room_seats: dict[str, list[dict[str, Any]]]
    room_availability_map: dict[tuple[str, str], bool]
    room_accessibility: dict[str, bool]
    room_capacity: dict[str, int]

    # D. Calendar mappings
    slots_by_id: dict[str, dict[str, Any]]
    slots_by_date: dict[dt.date, list[str]]
    exam_days: list[dt.date]
    calendar_days: dict[dt.date, bool]

    def summary(self) -> dict[str, int]:
        """Return deterministic counts of all built lookup structures."""
        return {
            "student_to_exams_count": len(self.student_to_exams),
            "exam_to_students_count": len(self.exam_to_students),
            "exam_to_departments_count": len(self.exam_to_departments),
            "exam_to_semesters_count": len(self.exam_to_semesters),
            "personnel_by_id_count": len(self.personnel_by_id),
            "personnel_designation_groups": len(self.personnel_by_designation),
            "personnel_availability_entries": len(self.personnel_availability_map),
            "rooms_by_id_count": len(self.rooms_by_id),
            "room_seats_total": sum(len(seats) for seats in self.room_seats.values()),
            "room_availability_entries": len(self.room_availability_map),
            "slots_by_id_count": len(self.slots_by_id),
            "active_exam_days_count": len(self.exam_days),
            "full_calendar_days_count": len(self.calendar_days),
        }


def build_optimization_mappings(
    tables: Mapping[str, pd.DataFrame],
) -> OptimizationMappings:
    """Build indexed dictionary and set lookups from normalized tables."""
    students_df = tables["students"]
    subjects_df = tables["subjects"]
    regs_df = tables["registrations"]
    personnel_df = tables["personnel"]
    pa_df = tables["personnel_availability"]
    rooms_df = tables["rooms"]
    seats_df = tables["seats"]
    ra_df = tables["room_availability"]
    exam_days_df = tables["exam_days"]
    slots_df = tables["slots"]

    # A. Student-exam & subject mappings
    student_to_exams: dict[str, set[str]] = {
        str(sid): set() for sid in students_df["student_id"].tolist()
    }
    exam_to_students: dict[str, set[str]] = {
        str(eid): set() for eid in subjects_df["exam_id"].tolist()
    }
    for sid, eid in zip(regs_df["student_id"].tolist(), regs_df["exam_id"].tolist()):
        s_key = str(sid)
        e_key = str(eid)
        student_to_exams.setdefault(s_key, set()).add(e_key)
        exam_to_students.setdefault(e_key, set()).add(s_key)

    exam_to_departments: dict[str, str] = {
        str(eid): str(dept)
        for eid, dept in zip(
            subjects_df["exam_id"].tolist(),
            subjects_df["department"].tolist(),
        )
    }
    exam_to_semesters: dict[str, int] = {
        str(eid): int(sem)
        for eid, sem in zip(
            subjects_df["exam_id"].tolist(),
            subjects_df["semester"].tolist(),
        )
    }

    # B. Personnel mappings
    personnel_by_id: dict[str, dict[str, Any]] = {}
    personnel_by_designation: dict[str, list[str]] = {}
    personnel_regular_quota: dict[str, int | None] = {}
    personnel_reserve_quota: dict[str, int] = {}

    for rec in personnel_df.to_dict("records"):
        clean = _clean_record(rec)
        pid = str(clean["person_id"])
        designation = str(clean["designation"])
        reg_q = clean["regular_quota"]
        personnel_by_id[pid] = clean
        personnel_by_designation.setdefault(designation, []).append(pid)
        personnel_regular_quota[pid] = int(reg_q) if reg_q is not None else None
        personnel_reserve_quota[pid] = int(clean["reserve_quota"])

    for designation in personnel_by_designation:
        personnel_by_designation[designation].sort()

    personnel_availability_map: dict[tuple[str, str], bool] = {
        (str(pid), str(sid)): bool(avail)
        for pid, sid, avail in zip(
            pa_df["person_id"].tolist(),
            pa_df["slot_id"].tolist(),
            pa_df["available"].tolist(),
        )
    }

    # C. Room mappings
    rooms_by_id: dict[str, dict[str, Any]] = {}
    room_accessibility: dict[str, bool] = {}
    room_capacity: dict[str, int] = {}
    room_seats: dict[str, list[dict[str, Any]]] = {}

    for rec in rooms_df.to_dict("records"):
        clean = _clean_record(rec)
        rid = str(clean["room_id"])
        rooms_by_id[rid] = clean
        room_accessibility[rid] = bool(clean["accessible"])
        room_capacity[rid] = int(clean["exam_capacity"])
        room_seats[rid] = []

    sorted_seats = seats_df.sort_values(["room_id", "row", "column", "seat_id"])
    for rec in sorted_seats.to_dict("records"):
        clean = _clean_record(rec)
        rid = str(clean["room_id"])
        room_seats.setdefault(rid, []).append(clean)

    room_availability_map: dict[tuple[str, str], bool] = {
        (str(rid), str(sid)): bool(avail)
        for rid, sid, avail in zip(
            ra_df["room_id"].tolist(),
            ra_df["slot_id"].tolist(),
            ra_df["available"].tolist(),
        )
    }

    # D. Calendar mappings
    sorted_days = exam_days_df.sort_values("date")
    calendar_days: dict[dt.date, bool] = {
        d: bool(flag)
        for d, flag in zip(
            sorted_days["date"].tolist(),
            sorted_days["is_exam_day"].tolist(),
        )
    }
    exam_days: list[dt.date] = [
        d for d, is_active in calendar_days.items() if is_active
    ]

    sorted_slots = slots_df.sort_values(["date", "start_time", "end_time", "slot_id"])
    slots_by_id: dict[str, dict[str, Any]] = {}
    slots_by_date: dict[dt.date, list[str]] = {}
    for rec in sorted_slots.to_dict("records"):
        clean = _clean_record(rec)
        sid = str(clean["slot_id"])
        slot_date = clean["date"]
        slots_by_id[sid] = clean
        slots_by_date.setdefault(slot_date, []).append(sid)

    return OptimizationMappings(
        student_to_exams=student_to_exams,
        exam_to_students=exam_to_students,
        exam_to_departments=exam_to_departments,
        exam_to_semesters=exam_to_semesters,
        personnel_by_id=personnel_by_id,
        personnel_by_designation=personnel_by_designation,
        personnel_availability_map=personnel_availability_map,
        personnel_regular_quota=personnel_regular_quota,
        personnel_reserve_quota=personnel_reserve_quota,
        rooms_by_id=rooms_by_id,
        room_seats=room_seats,
        room_availability_map=room_availability_map,
        room_accessibility=room_accessibility,
        room_capacity=room_capacity,
        slots_by_id=slots_by_id,
        slots_by_date=slots_by_date,
        exam_days=exam_days,
        calendar_days=calendar_days,
    )
