"""Phase 7 service interface unifying Phase 5, Phase 6, validation, and targeted optimization."""

from __future__ import annotations

import time

from engine.allocation.allocator import allocate_resources
from engine.allocation.models import AllocationConfig, AllocationResult, AllocationStatus
from engine.constraints.builder import build_optimization_problem
from engine.constraints.domain import OptimizationProblem
from engine.evaluation.metrics import (
    compare_optimization_reports,
    evaluate_optimization_quality,
)
from engine.evaluation.models import (
    FinalSystemResult,
    OverallSolutionStatus,
)
from engine.evaluation.validator import validate_end_to_end
from engine.scheduling.cpsat_solver import generate_exam_timetable
from engine.scheduling.models import SolverConfig, SolverStatus, TimetableResult


def _classify_overall_status(
    *,
    timetable: TimetableResult,
    allocation: AllocationResult,
    validation_is_valid: bool,
    was_refined: bool,
) -> tuple[bool, OverallSolutionStatus]:
    """Conservatively classify overall solution status without false optimality claims."""
    if timetable.status == SolverStatus.INFEASIBLE:
        return False, OverallSolutionStatus.PROVEN_INFEASIBLE
    if timetable.status in {SolverStatus.UNKNOWN, SolverStatus.MODEL_INVALID}:
        return False, OverallSolutionStatus.UNKNOWN_TIMEOUT

    if not timetable.validation.is_valid:
        return False, OverallSolutionStatus.INVALID

    if allocation.status == AllocationStatus.INFEASIBLE:
        return False, OverallSolutionStatus.PROVEN_INFEASIBLE
    if allocation.status in {AllocationStatus.UNKNOWN, AllocationStatus.MODEL_INVALID}:
        return False, OverallSolutionStatus.UNKNOWN_TIMEOUT

    if not validation_is_valid or not allocation.is_successful or allocation.is_partial:
        return False, OverallSolutionStatus.INVALID

    if (
        timetable.status == SolverStatus.OPTIMAL
        and allocation.status == AllocationStatus.OPTIMAL
    ):
        return True, OverallSolutionStatus.OPTIMAL

    if was_refined:
        return True, OverallSolutionStatus.FEASIBLE_OPTIMIZED
    return True, OverallSolutionStatus.FEASIBLE


def finalize_and_validate_solution(
    problem: OptimizationProblem,
    timetable: TimetableResult,
    allocation: AllocationResult,
    *,
    allocation_config: AllocationConfig | None = None,
    baseline_comparison: dict[str, object] | None = None,
    was_refined: bool = False,
) -> FinalSystemResult:
    """Validate and evaluate an existing (TimetableResult, AllocationResult) pair cleanly."""
    cfg = allocation_config or AllocationConfig()
    validation = validate_end_to_end(
        problem,
        timetable,
        allocation,
        allocation_config=cfg,
    )
    opt_metrics = evaluate_optimization_quality(
        problem,
        timetable,
        allocation,
        allocation_config=cfg,
    )
    is_successful, overall_status = _classify_overall_status(
        timetable=timetable,
        allocation=allocation,
        validation_is_valid=validation.is_valid,
        was_refined=was_refined,
    )

    timings = {
        "timetable_solve_seconds": timetable.diagnostics.solve_time_seconds,
        "allocation_solve_seconds": allocation.diagnostics.solve_time_seconds,
        "total_solver_seconds": (
            timetable.diagnostics.solve_time_seconds
            + allocation.diagnostics.solve_time_seconds
        ),
    }

    return FinalSystemResult(
        is_successful=is_successful,
        overall_status=overall_status,
        timetable_status=timetable.status.value,
        allocation_status=allocation.status.value,
        timetable_result=timetable,
        allocation_result=allocation,
        validation=validation,
        optimization_metrics=opt_metrics,
        utilization_stats=allocation.utilization_stats,
        workload_stats=allocation.workload_stats,
        shortage_and_infeasibility_findings=allocation.shortage_findings,
        solver_timings=timings,
        baseline_comparison=baseline_comparison,
        metadata={
            "expected_exams": len(problem.subjects),
            "total_registrations": len(problem.registrations),
            "dataset_metadata": problem.metadata,
        },
    )


def run_complete_system(
    problem: OptimizationProblem | None = None,
    *,
    solver_config: SolverConfig | None = None,
    allocation_config: AllocationConfig | None = None,
    enable_targeted_refinement: bool = True,
) -> FinalSystemResult:
    """Execute Phases 4->5->6->7 end-to-end with non-relaxing secondary quality refinement."""
    t0 = time.perf_counter()
    resolved_problem = problem or build_optimization_problem()
    s_cfg = solver_config or SolverConfig(max_time_seconds=30.0)
    a_cfg = allocation_config or AllocationConfig(max_time_seconds=30.0)

    timetable = generate_exam_timetable(resolved_problem, s_cfg)
    baseline_allocation = allocate_resources(resolved_problem, timetable, a_cfg)

    baseline_metrics = evaluate_optimization_quality(
        resolved_problem,
        timetable,
        baseline_allocation,
        allocation_config=a_cfg,
    )

    chosen_allocation = baseline_allocation
    was_refined = False
    comparison: dict[str, object] | None = None

    # Targeted non-relaxing optimization pass: improve fairness/same-day spread if headroom exists
    total_ta_duties = len(baseline_allocation.ta_roster)
    num_tas = len(resolved_problem.staffing.teaching_assistant_ids)
    min_achievable_ta_diff = 0 if (num_tas == 0 or total_ta_duties % num_tas == 0) else 1
    if (
        enable_targeted_refinement
        and timetable.is_successful
        and baseline_allocation.is_successful
        and (
            baseline_metrics.faculty_same_day_multi_duty_count > 0
            or baseline_metrics.ta_workload_difference > min_achievable_ta_diff
        )
    ):
        refined_cfg = AllocationConfig(
            max_time_seconds=max(5.0, min(15.0, a_cfg.max_time_seconds * 0.5)),
            num_search_workers=a_cfg.num_search_workers,
            random_seed=a_cfg.random_seed + 1,
            allow_multi_exam_per_room=a_cfg.allow_multi_exam_per_room,
            exact_faculty_quotas=a_cfg.exact_faculty_quotas,
            room_activation_weight=a_cfg.room_activation_weight,
            fragmentation_weight=a_cfg.fragmentation_weight * 2,
            staff_fairness_weight=max(200, a_cfg.staff_fairness_weight * 4),
            max_backtrack_attempts=a_cfg.max_backtrack_attempts,
        )
        candidate = allocate_resources(resolved_problem, timetable, refined_cfg)
        if candidate.is_successful:
            candidate_val = validate_end_to_end(
                resolved_problem,
                timetable,
                candidate,
                allocation_config=refined_cfg,
            )
            candidate_metrics = evaluate_optimization_quality(
                resolved_problem,
                timetable,
                candidate,
                allocation_config=refined_cfg,
            )
            comparison = compare_optimization_reports(baseline_metrics, candidate_metrics)
            if (
                candidate_val.is_valid
                and candidate_metrics.overall_efficiency_score
                > baseline_metrics.overall_efficiency_score + 1e-6
            ):
                chosen_allocation = candidate
                was_refined = True

    result = finalize_and_validate_solution(
        resolved_problem,
        timetable,
        chosen_allocation,
        allocation_config=a_cfg,
        baseline_comparison=comparison,
        was_refined=was_refined,
    )
    total_wall = time.perf_counter() - t0
    updated_timings = {
        **result.solver_timings,
        "end_to_end_wall_seconds": total_wall,
    }
    return FinalSystemResult(
        is_successful=result.is_successful,
        overall_status=result.overall_status,
        timetable_status=result.timetable_status,
        allocation_status=result.allocation_status,
        timetable_result=result.timetable_result,
        allocation_result=result.allocation_result,
        validation=result.validation,
        optimization_metrics=result.optimization_metrics,
        utilization_stats=result.utilization_stats,
        workload_stats=result.workload_stats,
        shortage_and_infeasibility_findings=result.shortage_and_infeasibility_findings,
        solver_timings=updated_timings,
        baseline_comparison=result.baseline_comparison,
        metadata=result.metadata,
    )
