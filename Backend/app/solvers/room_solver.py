from ortools.sat.python import cp_model

from app.solvers.types import InfeasibilityFinding, RoomAllocation, SolverDataset


def solve_rooms(
    dataset: SolverDataset,
    exam_assignments: dict[int, int],
    *,
    seed: int,
) -> tuple[list[RoomAllocation] | None, str, list[InfeasibilityFinding]]:
    """Stage 3: Allocate courses per slot to regular rooms and sick rooms using CP-SAT."""
    reg_rooms = sorted(
        [r for r in dataset.rooms.values() if not r.is_sick_room], key=lambda r: r.id
    )
    sick_rooms = sorted([r for r in dataset.rooms.values() if r.is_sick_room], key=lambda r: r.id)
    policy = dataset.policy

    slot_courses: dict[int, list[int]] = {}
    for cid, sid in exam_assignments.items():
        slot_courses.setdefault(sid, []).append(cid)

    allocations: list[RoomAllocation] = []
    worst_status = "OPTIMAL"

    for sid in sorted(slot_courses.keys()):
        cids = sorted(slot_courses[sid])
        # Compute regular, PwD-GF, and sick counts per course
        reg_counts: dict[int, int] = {}
        pwd_gf_counts: dict[int, int] = {}
        sick_counts: dict[int, int] = {}
        for cid in cids:
            sids = dataset.registrations.get(cid, frozenset())
            reg_c = 0
            pwd_c = 0
            sick_c = 0
            for st_id in sids:
                st = dataset.students[st_id]
                if st.requires_sick_room:
                    sick_c += 1
                else:
                    reg_c += 1
                    if st.requires_ground_floor:
                        pwd_c += 1
            reg_counts[cid] = reg_c
            pwd_gf_counts[cid] = pwd_c
            sick_counts[cid] = sick_c

        active_reg_cids = [cid for cid in cids if reg_counts[cid] > 0]
        if active_reg_cids:
            model = cp_model.CpModel()
            alloc: dict[tuple[int, int], cp_model.IntVar] = {}
            pwd_alloc: dict[tuple[int, int], cp_model.IntVar] = {}
            course_in_room: dict[tuple[int, int], cp_model.IntVar] = {}
            room_used: dict[int, cp_model.IntVar] = {}

            for r in reg_rooms:
                room_used[r.id] = model.NewBoolVar(f"used_{r.id}")
                for cid in active_reg_cids:
                    cap = min(r.regular_capacity, reg_counts[cid])
                    alloc[cid, r.id] = model.NewIntVar(0, cap, f"a_{cid}_{r.id}")
                    accessible_capacity = (
                        len(r.accessible_seat_coordinates)
                        if r.accessible_seat_coordinates is not None
                        else r.regular_capacity
                    )
                    pwd_cap = (
                        min(accessible_capacity, pwd_gf_counts[cid])
                        if (
                            r.is_accessible
                            and (not policy.pwd_require_ground_floor or r.is_ground_floor)
                        )
                        else 0
                    )
                    pwd_alloc[cid, r.id] = model.NewIntVar(0, pwd_cap, f"p_{cid}_{r.id}")
                    model.Add(pwd_alloc[cid, r.id] <= alloc[cid, r.id])

                    in_r = model.NewBoolVar(f"in_{cid}_{r.id}")
                    course_in_room[cid, r.id] = in_r
                    model.Add(alloc[cid, r.id] >= 1).OnlyEnforceIf(in_r)
                    model.Add(alloc[cid, r.id] == 0).OnlyEnforceIf(in_r.Not())

            for cid in active_reg_cids:
                model.Add(sum(alloc[cid, r.id] for r in reg_rooms) == reg_counts[cid])
                model.Add(sum(pwd_alloc[cid, r.id] for r in reg_rooms) == pwd_gf_counts[cid])

            depts_in_slot = sorted({dataset.courses[cid].department_id for cid in active_reg_cids})
            for r in reg_rooms:
                total_r = sum(alloc[cid, r.id] for cid in active_reg_cids)
                model.Add(total_r <= r.regular_capacity)
                model.Add(total_r >= 1).OnlyEnforceIf(room_used[r.id])
                model.Add(total_r == 0).OnlyEnforceIf(room_used[r.id].Not())

                # Minimum distinct departments per used room
                if policy.min_departments_per_room > 1:
                    dept_present: list[cp_model.IntVar] = []
                    for dept_id in depts_in_slot:
                        dept_cids = [
                            cid
                            for cid in active_reg_cids
                            if dataset.courses[cid].department_id == dept_id
                        ]
                        dp = model.NewBoolVar(f"dp_{r.id}_{dept_id}")
                        model.Add(sum(alloc[cid, r.id] for cid in dept_cids) >= 1).OnlyEnforceIf(dp)
                        model.Add(sum(alloc[cid, r.id] for cid in dept_cids) == 0).OnlyEnforceIf(
                            dp.Not()
                        )
                        dept_present.append(dp)
                    model.Add(sum(dept_present) >= policy.min_departments_per_room).OnlyEnforceIf(
                        room_used[r.id]
                    )

            # Minimize number of used rooms
            model.Minimize(sum(room_used[r.id] for r in reg_rooms))

            solver = cp_model.CpSolver()
            solver.parameters.random_seed = seed
            solver.parameters.num_search_workers = 1
            solver.parameters.max_time_in_seconds = policy.solver_time_limit_seconds

            status_code = solver.Solve(model)
            status_name = solver.StatusName(status_code)
            if status_code not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
                return (
                    None,
                    status_name,
                    [
                        InfeasibilityFinding(
                            stage="ROOM_ALLOCATION",
                            code="ROOM_ALLOCATION_INFEASIBLE",
                            message=(
                                f"Room allocation failed for slot_id={sid} ({status_name}). "
                                "Check room capacities, PwD ground-floor capacity, or "
                                "min_departments_per_room policy."
                            ),
                            details={"slot_id": sid, "solver_status": status_name},
                        )
                    ],
                )
            if status_name == "FEASIBLE":
                worst_status = "FEASIBLE"

            for cid in active_reg_cids:
                for r in reg_rooms:
                    cnt = solver.Value(alloc[cid, r.id])
                    if cnt > 0:
                        allocations.append(
                            RoomAllocation(
                                course_id=cid,
                                exam_slot_id=sid,
                                room_id=r.id,
                                allocated_count=cnt,
                            )
                        )

        # Allocate sick-room students separately into sick rooms
        active_sick_cids = [cid for cid in cids if sick_counts[cid] > 0]
        if active_sick_cids:
            sick_idx = 0
            remaining_cap = sick_rooms[0].regular_capacity if sick_rooms else 0
            for cid in active_sick_cids:
                need = sick_counts[cid]
                while need > 0:
                    if sick_idx >= len(sick_rooms):
                        return (
                            None,
                            "INFEASIBLE",
                            [
                                InfeasibilityFinding(
                                    stage="ROOM_ALLOCATION",
                                    code="SICK_ROOM_INFEASIBLE",
                                    message=f"Insufficient sick room capacity in slot_id={sid}.",
                                    details={"slot_id": sid},
                                )
                            ],
                        )
                    take = min(need, remaining_cap)
                    if take > 0:
                        allocations.append(
                            RoomAllocation(
                                course_id=cid,
                                exam_slot_id=sid,
                                room_id=sick_rooms[sick_idx].id,
                                allocated_count=take,
                            )
                        )
                        need -= take
                        remaining_cap -= take
                    if remaining_cap == 0:
                        sick_idx += 1
                        remaining_cap = (
                            sick_rooms[sick_idx].regular_capacity
                            if sick_idx < len(sick_rooms)
                            else 0
                        )

    return allocations, worst_status, []
