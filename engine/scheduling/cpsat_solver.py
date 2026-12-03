"""OR-Tools CP-SAT examination timetable solver and result builder."""

from __future__ import annotations

from collections import Counter
import datetime as dt
import time

from ortools.sat.python import cp_model

from engine.constraints.domain import (
    FeasibilityStatus,
    OptimizationProblem,
    SlotSpec,
)
from engine.scheduling.models import (
    ScheduledExam,
    SolverConfig,
    SolverDiagnostics,
    SolverStatus,
    TimetableResult,
    TimetableValidationReport,
)
from engine.scheduling.validation import (
    compute_gap_statistics,
    slots_overlap_in_time,
    validate_timetable,
)

_EXAM_SLOT_INFEASIBILITY_IDS = frozenset(
    {
        "EXAM_NO_ELIGIBLE_SLOT",
        "STUDENT_SLOT_PIGEONHOLE_CONFLICT",
        "NO_VALID_SLOTS",
    }
)

_SOLVER_STATUS_MAP: dict[int, SolverStatus] = {
    cp_model.OPTIMAL: SolverStatus.OPTIMAL,
    cp_model.FEASIBLE: SolverStatus.FEASIBLE,
    cp_model.INFEASIBLE: SolverStatus.INFEASIBLE,
    cp_model.UNKNOWN: SolverStatus.UNKNOWN,
    cp_model.MODEL_INVALID: SolverStatus.MODEL_INVALID,
}


def _slot_chronological_key(slot: SlotSpec) -> tuple[dt.date, dt.time, dt.time, str]:
    return (slot.date, slot.start_time, slot.end_time, slot.slot_id)


def _minutes_since(epoch_date: dt.date, target_date: dt.date, target_time: dt.time) -> int:
    delta = dt.datetime.combine(target_date, target_time) - dt.datetime.combine(
        epoch_date, dt.time(0, 0)
    )
    return int(delta.total_seconds() // 60)


def _resolve_short_gap_threshold(
    problem: OptimizationProblem,
    config: SolverConfig,
) -> int:
    if config.min_preferred_gap_minutes is not None:
        return max(0, int(config.min_preferred_gap_minutes))
    for policy_key in ("min_preferred_gap_minutes", "min_preparation_gap_minutes"):
        val = problem.policy.get(policy_key)
        if isinstance(val, int) and val >= 0:
            return val
    return 180


def _empty_result(
    *,
    problem: OptimizationProblem,
    status: SolverStatus,
    solve_time: float,
    reasons: tuple[str, ...] = (),
    objective_value: float | None = None,
    best_bound: float | None = None,
) -> TimetableResult:
    validation = (
        validate_timetable(problem, ())
        if not problem.subjects and status in {SolverStatus.OPTIMAL, SolverStatus.FEASIBLE}
        else TimetableValidationReport(
            is_valid=False,
            expected_exams=len(problem.subjects),
            scheduled_exams=0,
            missing_exams=tuple(sorted(problem.subjects.keys())),
            duplicate_exams=(),
            unexpected_exams=(),
            invalid_slots=(),
            ineligible_slots=(),
            student_conflicts=[],
            window_violations=[],
            metadata_errors=[],
            errors=list(reasons) if reasons else [f"Solver terminated with status {status.value}."],
            warnings=[],
        )
    )
    diagnostics = SolverDiagnostics(
        status=status,
        solve_time_seconds=solve_time,
        objective_value=objective_value,
        best_objective_bound=best_bound,
        num_exams_scheduled=0,
        num_valid_slots_used=0,
        num_conflict_pairs=len(problem.conflicts.conflict_weights),
        infeasibility_reasons=reasons,
    )
    empty_gaps = compute_gap_statistics(problem, {})
    return TimetableResult(
        is_successful=validation.is_valid and status in {SolverStatus.OPTIMAL, SolverStatus.FEASIBLE},
        status=status,
        exam_schedule=(),
        exam_to_slot={},
        day_wise_timetable={},
        session_wise_timetable={},
        summary_statistics={
            "total_exams": len(problem.subjects),
            "scheduled_exams": 0,
            "exam_days_used": 0,
            "sessions_used": 0,
            "exams_per_slot": {},
            "student_conflict_pairs": len(problem.conflicts.conflict_weights),
            "solver_status": status.value,
            "solve_time_seconds": round(solve_time, 6),
            "validation_passed": validation.is_valid,
        },
        gap_statistics=empty_gaps,
        diagnostics=diagnostics,
        validation=validation,
        metadata={
            "phase": "phase_5_timetable_generation",
            "solver": "ortools_cp_sat",
            **problem.metadata,
        },
    )


def _diagnose_infeasibility(problem: OptimizationProblem) -> tuple[str, ...]:
    reasons: list[str] = []
    for finding in problem.feasibility.findings:
        if finding.status == FeasibilityStatus.DEFINITE_INFEASIBILITY:
            reasons.append(f"{finding.finding_id}: {finding.summary}")

    if not reasons:
        zero_elig = [
            eid
            for eid in sorted(problem.subjects)
            if not problem.eligibility.exam_eligible_slots.get(eid)
        ]
        if zero_elig:
            reasons.append(
                f"{len(zero_elig)} examination(s) have zero eligible slots: {zero_elig[:10]}"
            )
        else:
            max_deg = max(problem.conflicts.student_conflict_degree.values(), default=0)
            reasons.append(
                "No conflict-free assignment exists across the eligible slots "
                f"(valid slots={len(problem.slots)}, max exam conflict degree={max_deg})."
            )
    return tuple(reasons)


def _configure_solver(
    *,
    time_limit: float,
    config: SolverConfig,
) -> cp_model.CpSolver:
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = max(0.001, float(time_limit))
    solver.parameters.num_search_workers = int(config.num_search_workers)
    solver.parameters.random_seed = int(config.random_seed)
    solver.parameters.log_search_progress = bool(config.log_search_progress)
    return solver


def _extract_assignment(
    solver: cp_model.CpSolver,
    x: dict[tuple[str, str], cp_model.IntVar],
    exam_ids: list[str],
    eligible_by_exam: dict[str, list[str]],
) -> dict[str, str]:
    assignment: dict[str, str] = {}
    for eid in exam_ids:
        for sid in eligible_by_exam[eid]:
            if solver.Value(x[(eid, sid)]) == 1:
                assignment[eid] = sid
                break
    return assignment


def _build_base_model(
    *,
    exam_ids: list[str],
    eligible_by_exam: dict[str, list[str]],
    conflict_pairs: list[tuple[str, str]],
    overlapping_slot_pairs: list[tuple[str, str]],
    pair_gaps: dict[tuple[str, str], int],
    min_gap_threshold: int,
    slot_student_limits: dict[str, int] | None = None,
    exam_student_counts: dict[str, int] | None = None,
    exam_departments: dict[str, str] | None = None,
    min_slot_departments: int = 0,
) -> tuple[cp_model.CpModel, dict[tuple[str, str], cp_model.IntVar]]:
    """Construct base CP-SAT model enforcing hard constraints + optional gap >= threshold."""
    model = cp_model.CpModel()
    x: dict[tuple[str, str], cp_model.IntVar] = {}

    for eid in exam_ids:
        elig = eligible_by_exam[eid]
        for sid in elig:
            x[(eid, sid)] = model.NewBoolVar(f"x_{eid}_{sid}")
        # Constraint 1: Every required examination is scheduled exactly once.
        model.AddExactlyOne([x[(eid, sid)] for sid in elig])

    # Constraint 2: No student has overlapping examinations (or gaps below threshold).
    for e1, e2 in conflict_pairs:
        elig1 = eligible_by_exam[e1]
        elig2 = eligible_by_exam[e2]
        elig2_set = set(elig2)
        for sid in elig1:
            if sid in elig2_set:
                model.Add(x[(e1, sid)] + x[(e2, sid)] <= 1)

        for s1_id, s2_id in overlapping_slot_pairs:
            if s1_id in elig1 and s2_id in elig2_set:
                model.Add(x[(e1, s1_id)] + x[(e2, s2_id)] <= 1)
            if s2_id in elig1 and s1_id in elig2_set:
                model.Add(x[(e1, s2_id)] + x[(e2, s1_id)] <= 1)

        if min_gap_threshold > 0:
            for s1 in elig1:
                for s2 in elig2:
                    if s1 != s2 and pair_gaps[(s1, s2)] < min_gap_threshold:
                        model.Add(x[(e1, s1)] + x[(e2, s2)] <= 1)

    if slot_student_limits and exam_student_counts:
        exams_by_slot: dict[str, list[str]] = {}
        for eid in exam_ids:
            for sid in eligible_by_exam[eid]:
                exams_by_slot.setdefault(sid, []).append(eid)
        for sid, limit in slot_student_limits.items():
            slot_eids = exams_by_slot.get(sid)
            if slot_eids:
                model.Add(
                    sum(exam_student_counts[eid] * x[(eid, sid)] for eid in slot_eids) <= limit
                )

    if min_slot_departments >= 2 and exam_departments:
        slot_dept_exams: dict[str, dict[str, list[str]]] = {}
        for eid in exam_ids:
            dept = exam_departments.get(eid)
            if dept is None:
                continue
            for sid in eligible_by_exam[eid]:
                slot_dept_exams.setdefault(sid, {}).setdefault(dept, []).append(eid)
        for sid, dept_map in slot_dept_exams.items():
            if len(dept_map) < min_slot_departments:
                continue
            slot_active = model.NewBoolVar(f"slot_act_{sid}")
            all_slot_vars = [x[(eid, sid)] for eids in dept_map.values() for eid in eids]
            model.Add(sum(all_slot_vars) <= len(all_slot_vars) * slot_active)
            model.Add(sum(all_slot_vars) >= slot_active)
            dept_flags = []
            for dept, d_eids in sorted(dept_map.items()):
                df = model.NewBoolVar(f"sdept_{sid}_{dept}")
                model.Add(sum(x[(eid, sid)] for eid in d_eids) <= len(d_eids) * df)
                model.Add(sum(x[(eid, sid)] for eid in d_eids) >= df)
                dept_flags.append(df)
            model.Add(sum(dept_flags) >= min_slot_departments * slot_active)

    return model, x


def generate_exam_timetable(
    prepared_problem: OptimizationProblem,
    solver_config: SolverConfig | None = None,
) -> TimetableResult:
    """Solve the conflict-free examination timetable problem using OR-Tools CP-SAT."""
    config = solver_config or SolverConfig()
    start_clock = time.perf_counter()

    if not prepared_problem.subjects:
        return _empty_result(
            problem=prepared_problem,
            status=SolverStatus.OPTIMAL,
            solve_time=time.perf_counter() - start_clock,
            objective_value=0.0,
            best_bound=0.0,
        )

    if config.respect_preliminary_feasibility:
        exam_slot_def_infeasible = [
            f
            for f in prepared_problem.feasibility.findings
            if f.status == FeasibilityStatus.DEFINITE_INFEASIBILITY
            and f.finding_id in _EXAM_SLOT_INFEASIBILITY_IDS
        ]
        if exam_slot_def_infeasible:
            reasons = tuple(
                f"{f.finding_id}: {f.summary}" for f in exam_slot_def_infeasible
            )
            return _empty_result(
                problem=prepared_problem,
                status=SolverStatus.INFEASIBLE,
                solve_time=time.perf_counter() - start_clock,
                reasons=reasons,
            )

    ordered_slots = sorted(prepared_problem.slots.values(), key=_slot_chronological_key)
    if not ordered_slots:
        return _empty_result(
            problem=prepared_problem,
            status=SolverStatus.INFEASIBLE,
            solve_time=time.perf_counter() - start_clock,
            reasons=("NO_VALID_SLOTS: Zero active examination slots are available.",),
        )

    epoch_date = ordered_slots[0].date
    slot_start_min = {
        s.slot_id: _minutes_since(epoch_date, s.date, s.start_time)
        for s in ordered_slots
    }
    slot_end_min = {
        s.slot_id: _minutes_since(epoch_date, s.date, s.end_time)
        for s in ordered_slots
    }
    max_horizon = max(slot_end_min.values())

    overlapping_slot_pairs: list[tuple[str, str]] = []
    for i, s1 in enumerate(ordered_slots):
        for j in range(i + 1, len(ordered_slots)):
            s2 = ordered_slots[j]
            if s1.date != s2.date:
                break
            if slots_overlap_in_time(s1, s2):
                overlapping_slot_pairs.append((s1.slot_id, s2.slot_id))

    slot_order_ids = [s.slot_id for s in ordered_slots]
    pair_gaps: dict[tuple[str, str], int] = {}
    for s1 in slot_order_ids:
        for s2 in slot_order_ids:
            if s1 == s2:
                pair_gaps[(s1, s2)] = -1
            else:
                pair_gaps[(s1, s2)] = max(
                    slot_start_min[s2] - slot_end_min[s1],
                    slot_start_min[s1] - slot_end_min[s2],
                )

    exam_ids = sorted(prepared_problem.subjects.keys())
    eligible_by_exam: dict[str, list[str]] = {}
    for eid in exam_ids:
        raw_eligible = set(prepared_problem.eligibility.exam_eligible_slots.get(eid, ()))
        elig_ordered = [sid for sid in slot_order_ids if sid in raw_eligible]
        if not elig_ordered:
            return _empty_result(
                problem=prepared_problem,
                status=SolverStatus.INFEASIBLE,
                solve_time=time.perf_counter() - start_clock,
                reasons=(f"Exam '{eid}' has zero eligible slots.",),
            )
        eligible_by_exam[eid] = elig_ordered

    conflict_pairs = sorted(prepared_problem.conflicts.conflict_weights.keys())

    exam_student_counts = {
        eid: len(prepared_problem.conflicts.exam_to_students.get(eid, ()))
        for eid in exam_ids
    }
    raw_slot_limits: dict[str, int] = {}
    for sid in slot_order_ids:
        reg_rooms = prepared_problem.eligibility.slot_available_regular_rooms.get(sid, ())
        cap_sum = 0
        for rid in reg_rooms:
            room_spec = prepared_problem.seating.rooms_by_id.get(rid)
            if room_spec is not None:
                phys = len(prepared_problem.seating.room_seats.get(rid, ()))
                cap_sum += min(room_spec.exam_capacity, phys) if phys > 0 else room_spec.exam_capacity
        raw_slot_limits[sid] = cap_sum

    total_enrolled = sum(exam_student_counts.values())
    use_slot_limits = (
        len(raw_slot_limits) > 0
        and total_enrolled > 0
        and sum(raw_slot_limits.values()) >= total_enrolled
        and all(
            any(exam_student_counts[eid] <= raw_slot_limits.get(sid, 0) for sid in eligible_by_exam[eid])
            or exam_student_counts[eid] == 0
            for eid in exam_ids
        )
    )
    active_slot_limits = raw_slot_limits if use_slot_limits else None

    exam_departments = dict(prepared_problem.conflicts.exam_to_departments)
    min_depts_policy = prepared_problem.seating.min_departments_per_regular_room
    slot_elig_depts: dict[str, set[str]] = {sid: set() for sid in slot_order_ids}
    for eid in exam_ids:
        d = exam_departments.get(eid)
        if d:
            for sid in eligible_by_exam[eid]:
                slot_elig_depts[sid].add(d)
    min_slot_depts = (
        min_depts_policy
        if (
            min_depts_policy >= 2
            and len(exam_ids) >= min_depts_policy * max(1, len(slot_order_ids))
            and all(len(slot_elig_depts[sid]) >= min_depts_policy for sid in slot_order_ids)
        )
        else 0
    )

    def _remaining_time() -> float:
        return config.max_time_seconds - (time.perf_counter() - start_clock)

    # ------------------------------------------------------------------
    # Stage 1: Verify hard feasibility at G=0 and binary-search max min_gap G*
    # ------------------------------------------------------------------
    best_min_gap = 0
    best_assignment: dict[str, str] | None = None
    if config.optimize_gaps and conflict_pairs and config.fairness_weight > 0:
        base_model, base_x = _build_base_model(
            exam_ids=exam_ids,
            eligible_by_exam=eligible_by_exam,
            conflict_pairs=conflict_pairs,
            overlapping_slot_pairs=overlapping_slot_pairs,
            pair_gaps=pair_gaps,
            min_gap_threshold=0,
            slot_student_limits=active_slot_limits,
            exam_student_counts=exam_student_counts,
        )
        base_solver = _configure_solver(time_limit=max(0.01, _remaining_time()), config=config)
        base_status = _SOLVER_STATUS_MAP.get(base_solver.Solve(base_model), SolverStatus.UNKNOWN)
        if base_status not in {SolverStatus.OPTIMAL, SolverStatus.FEASIBLE}:
            reasons = (
                _diagnose_infeasibility(prepared_problem)
                if base_status == SolverStatus.INFEASIBLE
                else (
                    f"Solver reached time limit ({config.max_time_seconds}s) without "
                    "finding a feasible timetable; feasibility is unknown.",
                )
            )
            return _empty_result(
                problem=prepared_problem,
                status=base_status,
                solve_time=time.perf_counter() - start_clock,
                reasons=reasons,
            )

        best_assignment = _extract_assignment(base_solver, base_x, exam_ids, eligible_by_exam)

        max_student_exams = max(
            (len(ex) for ex in prepared_problem.conflicts.student_to_exams.values()),
            default=0,
        )
        min_slot_duration = min(s.duration_minutes for s in ordered_slots)
        if max_student_exams >= 2:
            span = max_horizon - min(slot_start_min.values())
            upper_bound = max(
                0,
                (span - max_student_exams * min_slot_duration) // (max_student_exams - 1),
            )
        else:
            upper_bound = max_horizon

        candidate_gaps = sorted(
            {g for g in pair_gaps.values() if 0 < g <= upper_bound}
        )
        stage1_budget = min(max(0.05, config.max_time_seconds * 0.55), _remaining_time() * 0.65)
        stage1_start = time.perf_counter()
        lo, hi = 0, len(candidate_gaps) - 1
        while lo <= hi and (time.perf_counter() - stage1_start) < stage1_budget:
            mid = (lo + hi) // 2
            cand_g = candidate_gaps[mid]
            probe_limit = max(0.05, min(2.0, stage1_budget - (time.perf_counter() - stage1_start)))
            probe_model, probe_x = _build_base_model(
                exam_ids=exam_ids,
                eligible_by_exam=eligible_by_exam,
                conflict_pairs=conflict_pairs,
                overlapping_slot_pairs=overlapping_slot_pairs,
                pair_gaps=pair_gaps,
                min_gap_threshold=cand_g,
                slot_student_limits=active_slot_limits,
                exam_student_counts=exam_student_counts,
            )
            probe_solver = _configure_solver(time_limit=probe_limit, config=config)
            probe_raw = probe_solver.Solve(probe_model)
            if probe_raw in (cp_model.OPTIMAL, cp_model.FEASIBLE):
                best_min_gap = cand_g
                best_assignment = _extract_assignment(probe_solver, probe_x, exam_ids, eligible_by_exam)
                lo = mid + 1
            else:
                hi = mid - 1

    # ------------------------------------------------------------------
    # Stage 1b: Lightweight student-load balance polish at min_gap >= best_min_gap
    # ------------------------------------------------------------------
    bal_max_bound: int | None = None
    if (
        best_assignment is not None
        and config.optimize_gaps
        and config.balance_slots_weight > 0
        and len(slot_order_ids) > 1
        and _remaining_time() > 0.5
    ):
        bal_model, bal_x = _build_base_model(
            exam_ids=exam_ids,
            eligible_by_exam=eligible_by_exam,
            conflict_pairs=conflict_pairs,
            overlapping_slot_pairs=overlapping_slot_pairs,
            pair_gaps=pair_gaps,
            min_gap_threshold=best_min_gap,
            slot_student_limits=active_slot_limits,
            exam_student_counts=exam_student_counts,
            exam_departments=exam_departments,
            min_slot_departments=min_slot_depts,
        )
        for eid, chosen_sid in best_assignment.items():
            for sid in eligible_by_exam[eid]:
                bal_model.AddHint(bal_x[(eid, sid)], 1 if sid == chosen_sid else 0)
        bal_total_sittings = sum(
            max(1, len(prepared_problem.conflicts.exam_to_students.get(eid, ())))
            for eid in exam_ids
        )
        bal_loads = []
        for sid in slot_order_ids:
            lv = bal_model.NewIntVar(0, bal_total_sittings, f"bal_load_{sid}")
            bal_model.Add(
                lv
                == sum(
                    max(1, len(prepared_problem.conflicts.exam_to_students.get(eid, ())))
                    * bal_x[(eid, sid)]
                    for eid in exam_ids
                    if (eid, sid) in bal_x
                )
            )
            bal_loads.append(lv)
        bal_max_load = bal_model.NewIntVar(0, bal_total_sittings, "bal_max_load")
        bal_model.AddMaxEquality(bal_max_load, bal_loads)
        bal_model.Minimize(bal_max_load)
        bal_solver = _configure_solver(
            time_limit=min(3.0, max(0.5, _remaining_time() * 0.25)),
            config=config,
        )
        bal_raw = bal_solver.Solve(bal_model)
        if bal_raw in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            best_assignment = _extract_assignment(bal_solver, bal_x, exam_ids, eligible_by_exam)
            bal_max_bound = int(bal_solver.Value(bal_max_load))

    # ------------------------------------------------------------------
    # Stage 2: Build final model with min_gap >= best_min_gap and secondary quality objective
    # ------------------------------------------------------------------
    model, x = _build_base_model(
        exam_ids=exam_ids,
        eligible_by_exam=eligible_by_exam,
        conflict_pairs=conflict_pairs,
        overlapping_slot_pairs=overlapping_slot_pairs,
        pair_gaps=pair_gaps,
        min_gap_threshold=best_min_gap,
        slot_student_limits=active_slot_limits,
        exam_student_counts=exam_student_counts,
        exam_departments=exam_departments,
        min_slot_departments=min_slot_depts,
    )

    if best_assignment is not None:
        for eid, chosen_sid in best_assignment.items():
            for sid in eligible_by_exam[eid]:
                model.AddHint(x[(eid, sid)], 1 if sid == chosen_sid else 0)

    has_objective = False
    if config.optimize_gaps:
        objective_terms: list[cp_model.LinearExpr] = []

        if conflict_pairs and config.average_gap_weight > 0:
            has_objective = True
            exam_start: dict[str, cp_model.IntVar] = {}
            exam_end: dict[str, cp_model.IntVar] = {}
            for eid in exam_ids:
                elig = eligible_by_exam[eid]
                s_min = min(slot_start_min[sid] for sid in elig)
                s_max = max(slot_start_min[sid] for sid in elig)
                e_min = min(slot_end_min[sid] for sid in elig)
                e_max = max(slot_end_min[sid] for sid in elig)

                st_var = model.NewIntVar(s_min, s_max, f"start_{eid}")
                en_var = model.NewIntVar(e_min, e_max, f"end_{eid}")
                model.Add(st_var == sum(slot_start_min[sid] * x[(eid, sid)] for sid in elig))
                model.Add(en_var == sum(slot_end_min[sid] * x[(eid, sid)] for sid in elig))
                if best_assignment is not None:
                    h_sid = best_assignment[eid]
                    model.AddHint(st_var, slot_start_min[h_sid])
                    model.AddHint(en_var, slot_end_min[h_sid])
                exam_start[eid] = st_var
                exam_end[eid] = en_var

            short_threshold = _resolve_short_gap_threshold(prepared_problem, config)

            for e1, e2 in conflict_pairs:
                shared = prepared_problem.conflicts.conflict_weights[(e1, e2)]
                before = model.NewBoolVar(f"before_{e1}_{e2}")
                gap_var = model.NewIntVar(best_min_gap, max_horizon, f"gap_{e1}_{e2}")

                model.Add(exam_end[e1] <= exam_start[e2]).OnlyEnforceIf(before)
                model.Add(gap_var == exam_start[e2] - exam_end[e1]).OnlyEnforceIf(before)
                model.Add(exam_end[e2] <= exam_start[e1]).OnlyEnforceIf(before.Not())
                model.Add(gap_var == exam_start[e1] - exam_end[e2]).OnlyEnforceIf(before.Not())

                if best_assignment is not None:
                    s1_hint = best_assignment[e1]
                    s2_hint = best_assignment[e2]
                    is_before = slot_end_min[s1_hint] <= slot_start_min[s2_hint]
                    h_gap = (
                        slot_start_min[s2_hint] - slot_end_min[s1_hint]
                        if is_before
                        else slot_start_min[s1_hint] - slot_end_min[s2_hint]
                    )
                    model.AddHint(before, 1 if is_before else 0)
                    model.AddHint(gap_var, h_gap)

                objective_terms.append(config.average_gap_weight * shared * gap_var)

                if (
                    short_threshold > best_min_gap
                    and config.short_gap_penalty_weight > 0
                ):
                    is_short = model.NewBoolVar(f"short_{e1}_{e2}")
                    model.Add(gap_var < short_threshold).OnlyEnforceIf(is_short)
                    model.Add(gap_var >= short_threshold).OnlyEnforceIf(is_short.Not())
                    if best_assignment is not None:
                        model.AddHint(is_short, 1 if h_gap < short_threshold else 0)
                    objective_terms.append(-config.short_gap_penalty_weight * shared * is_short)

        if config.balance_slots_weight > 0 and len(slot_order_ids) > 1:
            has_objective = True
            total_sittings = sum(
                max(1, len(prepared_problem.conflicts.exam_to_students.get(eid, ())))
                for eid in exam_ids
            )
            slot_loads = []
            hint_slot_counts: dict[str, int] = {sid: 0 for sid in slot_order_ids}
            if best_assignment is not None:
                for eid, h_sid in best_assignment.items():
                    hint_slot_counts[h_sid] += max(
                        1, len(prepared_problem.conflicts.exam_to_students.get(eid, ()))
                    )
            for sid in slot_order_ids:
                load_var = model.NewIntVar(0, total_sittings, f"load_{sid}")
                model.Add(
                    load_var
                    == sum(
                        max(1, len(prepared_problem.conflicts.exam_to_students.get(eid, ())))
                        * x[(eid, sid)]
                        for eid in exam_ids
                        if (eid, sid) in x
                    )
                )
                if best_assignment is not None:
                    model.AddHint(load_var, hint_slot_counts[sid])
                slot_loads.append(load_var)
            max_slot_load = model.NewIntVar(0, total_sittings, "max_slot_load")
            model.AddMaxEquality(max_slot_load, slot_loads)
            if best_assignment is not None:
                model.AddHint(max_slot_load, max(hint_slot_counts.values()))
            if bal_max_bound is not None:
                model.Add(max_slot_load <= bal_max_bound + max(2, bal_max_bound // 10))
            total_cw = max(1, sum(prepared_problem.conflicts.conflict_weights.values()))
            effective_bal_w = config.balance_slots_weight * total_cw
            objective_terms.append(-effective_bal_w * max_slot_load)

        if objective_terms:
            model.Maximize(sum(objective_terms))

    stage2_limit = max(0.05, _remaining_time())
    solver = _configure_solver(time_limit=stage2_limit, config=config)
    raw_status = solver.Solve(model)
    solve_time = time.perf_counter() - start_clock
    mapped_status = _SOLVER_STATUS_MAP.get(raw_status, SolverStatus.UNKNOWN)

    if mapped_status not in {SolverStatus.OPTIMAL, SolverStatus.FEASIBLE}:
        if mapped_status == SolverStatus.UNKNOWN and best_assignment is not None:
            # Stage 1 already solved a verified hard-feasible solution with gap >= best_min_gap.
            mapped_status = SolverStatus.FEASIBLE
            exam_to_slot = dict(best_assignment)
        else:
            reasons: tuple[str, ...] = ()
            if mapped_status == SolverStatus.INFEASIBLE:
                reasons = _diagnose_infeasibility(prepared_problem)
            elif mapped_status == SolverStatus.UNKNOWN:
                reasons = (
                    f"Solver reached time limit ({config.max_time_seconds}s) without finding "
                    "a feasible timetable; feasibility is unknown.",
                )
            elif mapped_status == SolverStatus.MODEL_INVALID:
                reasons = (f"CP-SAT reported MODEL_INVALID: {model.Validate()}",)
            return _empty_result(
                problem=prepared_problem,
                status=mapped_status,
                solve_time=solve_time,
                reasons=reasons,
            )
    else:
        exam_to_slot = _extract_assignment(solver, x, exam_ids, eligible_by_exam)

    scheduled_items: list[ScheduledExam] = []
    for eid in exam_ids:
        subj = prepared_problem.subjects[eid]
        chosen_slot_id = exam_to_slot.get(eid)
        if chosen_slot_id is None:
            continue
        slot = prepared_problem.slots[chosen_slot_id]
        scheduled_items.append(
            ScheduledExam(
                exam_id=eid,
                exam_code=eid,
                exam_name=subj.subject_name,
                department=subj.department,
                semester=subj.semester,
                duration_minutes=subj.duration_minutes,
                date=slot.date,
                slot_id=slot.slot_id,
                start_time=slot.start_time,
                end_time=slot.end_time,
                enrolled_students=len(prepared_problem.conflicts.exam_to_students.get(eid, ())),
            )
        )

    scheduled_items.sort(
        key=lambda item: (
            item.date,
            item.start_time,
            item.end_time,
            item.slot_id,
            item.exam_id,
        )
    )
    schedule_tuple = tuple(scheduled_items)

    validation = validate_timetable(prepared_problem, schedule_tuple)
    gap_stats = compute_gap_statistics(prepared_problem, exam_to_slot)

    day_wise_mut: dict[dt.date, dict[str, list[ScheduledExam]]] = {}
    session_wise_mut: dict[str, list[ScheduledExam]] = {}
    for item in schedule_tuple:
        day_wise_mut.setdefault(item.date, {}).setdefault(item.slot_id, []).append(item)
        session_wise_mut.setdefault(item.slot_id, []).append(item)

    day_wise_timetable = {
        day: {slot_id: tuple(items) for slot_id, items in slot_map.items()}
        for day, slot_map in day_wise_mut.items()
    }
    session_wise_timetable = {
        slot_id: tuple(items) for slot_id, items in session_wise_mut.items()
    }

    slot_counts = Counter(item.slot_id for item in schedule_tuple)
    exams_per_slot = {
        s.slot_id: slot_counts.get(s.slot_id, 0)
        for s in ordered_slots
        if s.slot_id in slot_counts
    }

    used_solver_solution = solver.StatusName(raw_status) in {"OPTIMAL", "FEASIBLE"}
    obj_val = float(solver.ObjectiveValue()) if (has_objective and used_solver_solution) else 0.0
    best_bound = float(solver.BestObjectiveBound()) if (has_objective and used_solver_solution) else 0.0

    diagnostics = SolverDiagnostics(
        status=mapped_status,
        solve_time_seconds=solve_time,
        objective_value=obj_val,
        best_objective_bound=best_bound,
        num_exams_scheduled=len(schedule_tuple),
        num_valid_slots_used=len(exams_per_slot),
        num_conflict_pairs=len(conflict_pairs),
        infeasibility_reasons=(),
    )

    is_successful = (
        mapped_status in {SolverStatus.OPTIMAL, SolverStatus.FEASIBLE}
        and validation.is_valid
        and len(schedule_tuple) == len(prepared_problem.subjects)
    )

    summary_statistics = {
        "total_exams": len(prepared_problem.subjects),
        "scheduled_exams": len(schedule_tuple),
        "exam_days_used": len(day_wise_timetable),
        "sessions_used": len(session_wise_timetable),
        "exams_per_slot": exams_per_slot,
        "student_conflict_pairs": len(conflict_pairs),
        "stage1_guaranteed_min_gap_minutes": best_min_gap,
        "solver_status": mapped_status.value,
        "solve_time_seconds": round(solve_time, 6),
        "validation_passed": validation.is_valid,
    }

    return TimetableResult(
        is_successful=is_successful,
        status=mapped_status,
        exam_schedule=schedule_tuple,
        exam_to_slot=exam_to_slot,
        day_wise_timetable=day_wise_timetable,
        session_wise_timetable=session_wise_timetable,
        summary_statistics=summary_statistics,
        gap_statistics=gap_stats,
        diagnostics=diagnostics,
        validation=validation,
        metadata={
            "phase": "phase_5_timetable_generation",
            "solver": "ortools_cp_sat",
            "optimize_gaps": config.optimize_gaps,
            **prepared_problem.metadata,
        },
    )
