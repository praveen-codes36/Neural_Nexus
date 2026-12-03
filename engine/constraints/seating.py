"""Room capacity, availability, composite seat adjacency, and accessibility preparation."""

from __future__ import annotations

from collections.abc import Iterable, Sequence
import math

from engine.constraints.domain import (
    RoomSpec,
    SeatKey,
    SeatSpec,
    SeatingModel,
    SlotSpec,
    StudentSpec,
)
from engine.data.policy import PolicyConfig


def compute_room_required_tas(
    exam_capacity: int,
    room_type: str,
    policy: PolicyConfig,
) -> int:
    """Compute required TA count for a room from configurable policy."""
    if room_type.strip().lower() == "sick":
        return int(policy.value("ta_per_sick_room"))
    divisor = int(policy.value("ta_students_per_assistant"))
    return math.ceil(exam_capacity / divisor)


def is_room_ground_floor_accessible(
    room_accessible: bool,
    room_floor: int,
    ground_floor_number: int,
) -> bool:
    """Determine ground-floor accessibility from actual room attributes and policy."""
    return bool(room_accessible) and int(room_floor) == int(ground_floor_number)


def build_seating_model(
    rooms: Sequence[RoomSpec],
    seats: Sequence[SeatSpec],
    room_availability: Iterable[tuple[str, str, bool]],
    valid_slots: dict[str, SlotSpec],
    students: dict[str, StudentSpec],
    policy: PolicyConfig,
) -> SeatingModel:
    """Prepare room layouts, room-bounded seat adjacency, mixing, and accessibility."""
    ground_floor_number = int(policy.value("ground_floor_number"))
    min_departments = int(policy.value("min_departments_per_regular_room"))
    adjacency_mode = str(policy.value("adjacency")).strip().lower()

    rooms_by_id: dict[str, RoomSpec] = {r.room_id: r for r in sorted(rooms, key=lambda x: x.room_id)}
    regular_room_ids = tuple(
        rid for rid, r in rooms_by_id.items() if r.room_type.strip().lower() != "sick"
    )
    sick_room_ids = tuple(
        rid for rid, r in rooms_by_id.items() if r.room_type.strip().lower() == "sick"
    )

    seats_by_key: dict[SeatKey, SeatSpec] = {}
    seats_grouped: dict[str, list[SeatSpec]] = {rid: [] for rid in rooms_by_id}
    coord_lookup: dict[tuple[str, int, int], SeatKey] = {}

    ordered_seats = sorted(seats, key=lambda s: (s.room_id, s.row, s.column, s.seat_id))
    for seat in ordered_seats:
        key = seat.key
        seats_by_key[key] = seat
        seats_grouped.setdefault(seat.room_id, []).append(seat)
        coord_lookup[(seat.room_id, seat.row, seat.column)] = key

    room_seats: dict[str, tuple[SeatKey, ...]] = {
        rid: tuple(s.key for s in room_seat_list)
        for rid, room_seat_list in seats_grouped.items()
    }

    horizontal_neighbors: dict[SeatKey, tuple[SeatKey, ...]] = {}
    vertical_neighbors: dict[SeatKey, tuple[SeatKey, ...]] = {}
    seat_adjacency: dict[SeatKey, tuple[SeatKey, ...]] = {}

    include_horizontal = adjacency_mode in {"horizontal_and_vertical", "horizontal"}
    include_vertical = adjacency_mode in {"horizontal_and_vertical", "vertical"}

    for seat in ordered_seats:
        key = seat.key
        h_nbrs: list[SeatKey] = []
        v_nbrs: list[SeatKey] = []

        for dc in (-1, 1):
            nbr_key = coord_lookup.get((seat.room_id, seat.row, seat.column + dc))
            if nbr_key is not None and nbr_key != key:
                h_nbrs.append(nbr_key)

        for dr in (-1, 1):
            nbr_key = coord_lookup.get((seat.room_id, seat.row + dr, seat.column))
            if nbr_key is not None and nbr_key != key:
                v_nbrs.append(nbr_key)

        horizontal_neighbors[key] = tuple(h_nbrs)
        vertical_neighbors[key] = tuple(v_nbrs)

        combined: list[SeatKey] = []
        if include_horizontal:
            combined.extend(h_nbrs)
        if include_vertical:
            combined.extend(v_nbrs)
        seat_adjacency[key] = tuple(combined)

    room_to_available_slots_list: dict[str, list[str]] = {rid: [] for rid in rooms_by_id}
    slot_to_available_rooms_list: dict[str, list[str]] = {sid: [] for sid in valid_slots}

    for room_id, slot_id, is_avail in room_availability:
        if not is_avail:
            continue
        if room_id in rooms_by_id and slot_id in valid_slots:
            room_to_available_slots_list[room_id].append(slot_id)
            slot_to_available_rooms_list[slot_id].append(room_id)

    slot_order = {sid: idx for idx, sid in enumerate(valid_slots)}
    room_to_available_slots = {
        rid: tuple(sorted(set(sids), key=lambda s: slot_order[s]))
        for rid, sids in room_to_available_slots_list.items()
    }
    slot_to_available_rooms = {
        sid: tuple(sorted(set(rids)))
        for sid, rids in slot_to_available_rooms_list.items()
    }

    room_required_tas = {
        rid: r.policy_required_tas for rid, r in rooms_by_id.items()
    }

    accessible_room_ids = tuple(
        rid
        for rid, r in rooms_by_id.items()
        if is_room_ground_floor_accessible(r.accessible, r.floor, ground_floor_number)
    )
    accessible_regular_room_ids = tuple(
        rid for rid in regular_room_ids if rid in set(accessible_room_ids)
    )
    accessible_student_ids = tuple(
        sorted(sid for sid, st in students.items() if st.requires_ground_floor)
    )
    student_eligible_rooms = {
        sid: accessible_regular_room_ids if st.requires_ground_floor else regular_room_ids
        for sid, st in students.items()
    }

    return SeatingModel(
        rooms_by_id=rooms_by_id,
        regular_room_ids=regular_room_ids,
        sick_room_ids=sick_room_ids,
        seats_by_key=seats_by_key,
        room_seats=room_seats,
        horizontal_neighbors=horizontal_neighbors,
        vertical_neighbors=vertical_neighbors,
        seat_adjacency=seat_adjacency,
        room_to_available_slots=room_to_available_slots,
        slot_to_available_rooms=slot_to_available_rooms,
        room_required_tas=room_required_tas,
        accessible_room_ids=accessible_room_ids,
        accessible_student_ids=accessible_student_ids,
        student_eligible_rooms=student_eligible_rooms,
        min_departments_per_regular_room=min_departments,
        adjacency_mode=adjacency_mode,
    )
