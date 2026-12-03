"""Faculty and TA classification, quotas, availability, and reserve/sick-room preparation."""

from __future__ import annotations

from collections.abc import Iterable, Sequence
import datetime as dt
from typing import Any

import pandas as pd

from engine.constraints.domain import PersonnelSpec, SlotSpec, StaffingModel
from engine.data.policy import PolicyConfig
from engine.data.validators import verify_unavailability_consistency


def build_staffing_model(
    personnel: Sequence[PersonnelSpec],
    personnel_availability: Iterable[tuple[str, str, bool]],
    personnel_unavailability: Iterable[tuple[str, dt.date, dt.date, str]],
    valid_slots: dict[str, SlotSpec],
    policy: PolicyConfig,
) -> StaffingModel:
    """Prepare faculty/TA classifications, quotas, availability, and consistency status."""
    ordered_personnel = sorted(personnel, key=lambda p: p.person_id)
    personnel_by_id = {p.person_id: p for p in ordered_personnel}

    faculty_ids = tuple(
        p.person_id for p in ordered_personnel if not p.is_teaching_assistant
    )
    teaching_assistant_ids = tuple(
        p.person_id for p in ordered_personnel if p.is_teaching_assistant
    )

    by_desig_list: dict[str, list[str]] = {}
    desig_quota_pairs: dict[str, set[tuple[int | None, int]]] = {}
    for p in ordered_personnel:
        by_desig_list.setdefault(p.designation, []).append(p.person_id)
        desig_quota_pairs.setdefault(p.designation, set()).add(
            (p.regular_quota, p.reserve_quota)
        )

    personnel_by_designation = {
        desig: tuple(pids) for desig, pids in sorted(by_desig_list.items())
    }
    designation_quotas: dict[str, dict[str, Any]] = {}
    for desig, pairs in sorted(desig_quota_pairs.items()):
        reg_vals = sorted({r for r, _ in pairs if r is not None})
        res_vals = sorted({r for _, r in pairs})
        designation_quotas[desig] = {
            "count": len(personnel_by_designation[desig]),
            "regular_quota_values": reg_vals,
            "has_null_regular_quota": any(r is None for r, _ in pairs),
            "reserve_quota_values": res_vals,
            "uniform_regular_quota": reg_vals[0] if len(reg_vals) == 1 and not any(r is None for r, _ in pairs) else None,
            "uniform_reserve_quota": res_vals[0] if len(res_vals) == 1 else None,
        }

    regular_quotas = {p.person_id: p.regular_quota for p in ordered_personnel}
    reserve_quotas = {p.person_id: p.reserve_quota for p in ordered_personnel}

    slot_order = {sid: idx for idx, sid in enumerate(valid_slots)}
    avail_list: dict[str, list[str]] = {pid: [] for pid in personnel_by_id}
    unavail_list: dict[str, list[str]] = {pid: [] for pid in personnel_by_id}
    slot_fac_list: dict[str, list[str]] = {sid: [] for sid in valid_slots}
    slot_ta_list: dict[str, list[str]] = {sid: [] for sid in valid_slots}

    pa_rows: list[dict[str, Any]] = []
    for person_id, slot_id, is_avail in personnel_availability:
        pa_rows.append(
            {"person_id": person_id, "slot_id": slot_id, "available": bool(is_avail)}
        )
        if person_id not in personnel_by_id or slot_id not in valid_slots:
            continue
        if is_avail:
            avail_list[person_id].append(slot_id)
            if personnel_by_id[person_id].is_teaching_assistant:
                slot_ta_list[slot_id].append(person_id)
            else:
                slot_fac_list[slot_id].append(person_id)
        else:
            unavail_list[person_id].append(slot_id)

    personnel_available_slots = {
        pid: tuple(sorted(set(sids), key=lambda s: slot_order[s]))
        for pid, sids in avail_list.items()
    }
    personnel_unavailable_slots = {
        pid: tuple(sorted(set(sids), key=lambda s: slot_order[s]))
        for pid, sids in unavail_list.items()
    }
    slot_available_faculty = {
        sid: tuple(sorted(set(pids))) for sid, pids in slot_fac_list.items()
    }
    slot_available_tas = {
        sid: tuple(sorted(set(pids))) for sid, pids in slot_ta_list.items()
    }
    accessible_personnel_ids = tuple(
        p.person_id for p in ordered_personnel if p.requires_ground_floor
    )

    # Reuse Phase 2 unavailability consistency checker against authoritative matrix.
    pu_rows = [
        {
            "person_id": pid,
            "start_date": sd,
            "end_date": ed,
            "scope": scope,
        }
        for pid, sd, ed, scope in personnel_unavailability
    ]
    slots_rows = [
        {
            "slot_id": s.slot_id,
            "date": s.date,
            "start_time": s.start_time,
            "end_time": s.end_time,
        }
        for s in valid_slots.values()
    ]
    pu_df = pd.DataFrame(pu_rows, columns=["person_id", "start_date", "end_date", "scope"])
    slots_df = pd.DataFrame(slots_rows, columns=["slot_id", "date", "start_time", "end_time"])
    pa_df = pd.DataFrame(pa_rows, columns=["person_id", "slot_id", "available"])
    if pa_df.empty:
        pa_df["available"] = pd.Series(dtype="bool")
    else:
        pa_df["available"] = pa_df["available"].astype(bool)

    consistency = verify_unavailability_consistency(pu_df, slots_df, pa_df)

    return StaffingModel(
        personnel_by_id=personnel_by_id,
        faculty_ids=faculty_ids,
        teaching_assistant_ids=teaching_assistant_ids,
        personnel_by_designation=personnel_by_designation,
        designation_quotas=designation_quotas,
        regular_quotas=regular_quotas,
        reserve_quotas=reserve_quotas,
        personnel_available_slots=personnel_available_slots,
        personnel_unavailable_slots=personnel_unavailable_slots,
        slot_available_faculty=slot_available_faculty,
        slot_available_tas=slot_available_tas,
        accessible_personnel_ids=accessible_personnel_ids,
        faculty_per_regular_room=int(policy.value("faculty_per_regular_room")),
        faculty_per_sick_room=int(policy.value("faculty_per_sick_room")),
        ta_per_sick_room=int(policy.value("ta_per_sick_room")),
        sick_room_duty_counts_as_regular=bool(
            policy.value("sick_room_duty_counts_as_regular")
        ),
        reserve_base_room_id=str(policy.value("reserve_base")),
        min_reserve_faculty_per_active_slot=int(
            policy.value("min_reserve_faculty_per_active_slot")
        ),
        max_reserve_faculty_per_active_slot=int(
            policy.value("max_reserve_faculty_per_active_slot")
        ),
        ta_max_workload_difference=int(policy.value("ta_max_workload_difference")),
        availability_consistency_passed=consistency.passed,
        availability_consistency_mismatches=int(
            consistency.details.get("mismatch_count", 0)
        ),
    )
