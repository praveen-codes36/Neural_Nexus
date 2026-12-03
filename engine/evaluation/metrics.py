"""Optimization quality evaluation metrics aligned with Phase 4 soft objectives."""

from __future__ import annotations

from collections import defaultdict
import statistics
from typing import Any

from engine.allocation.demand import analyze_allocation_demand
from engine.allocation.models import AllocationConfig, AllocationResult
from engine.constraints.domain import OptimizationProblem
from engine.evaluation.models import OptimizationQualityReport
from engine.scheduling.models import TimetableResult


def evaluate_optimization_quality(
    problem: OptimizationProblem,
    timetable: TimetableResult,
    allocation: AllocationResult,
    *,
    allocation_config: AllocationConfig | None = None,
) -> OptimizationQualityReport:
    """Measure preparation gaps, room utilization, staff fairness, and spare slack."""
    cfg = allocation_config or AllocationConfig()
    gap = timetable.gap_statistics
    util = allocation.utilization_stats
    work = allocation.workload_stats

    ordered_slots = sorted(
        problem.slots.values(),
        key=lambda s: (s.date, s.start_time, s.end_time, s.slot_id),
    )
    slot_rank = {s.slot_id: idx for idx, s in enumerate(ordered_slots)}

    # Consecutive same-day slot duties & total duty spread across faculty
    faculty_slots: dict[str, list[str]] = defaultdict(list)
    assigned_fac_by_slot: dict[str, int] = defaultdict(int)

    for f in allocation.regular_faculty_roster:
        faculty_slots[f.person_id].append(f.slot_id)
        assigned_fac_by_slot[f.slot_id] += 1
    for s in allocation.sick_room_roster:
        faculty_slots[s.person_id].append(s.slot_id)
        assigned_fac_by_slot[s.slot_id] += 1
    for r in allocation.reserve_faculty_roster:
        faculty_slots[r.person_id].append(r.slot_id)
        assigned_fac_by_slot[r.slot_id] += 1

    consecutive_fac_duties = 0
    for pid, sids in faculty_slots.items():
        ranks = sorted(slot_rank[sid] for sid in sids if sid in slot_rank)
        for a, b in zip(ranks, ranks[1:]):
            sa = ordered_slots[a]
            sb = ordered_slots[b]
            if b == a + 1 and sa.date == sb.date:
                consecutive_fac_duties += 1

    faculty_totals = [
        len(faculty_slots.get(pid, ())) for pid in problem.staffing.faculty_ids
    ]
    faculty_stddev = (
        statistics.pstdev(faculty_totals) if len(faculty_totals) > 1 else 0.0
    )

    ta_totals = list(work.ta_duties_by_person.values())
    ta_stddev = statistics.pstdev(ta_totals) if len(ta_totals) > 1 else 0.0

    # Unnecessary room activations above theoretical minimum (0 when allocation empty)
    active_slots = sorted(s for s, exams in timetable.session_wise_timetable.items() if exams)
    if allocation.is_successful and active_slots:
        demand = analyze_allocation_demand(problem, timetable, cfg)
        unnecessary_rooms = max(
            0,
            util.active_regular_room_slots - demand.min_regular_rooms_lower_bound,
        )
    else:
        unnecessary_rooms = 0

    room_slacks: list[int] = []
    fac_slacks: list[int] = []
    for sid in active_slots:
        avail_r = len(problem.eligibility.slot_available_regular_rooms.get(sid, ()))
        act_r = util.active_rooms_per_slot.get(sid, 0)
        room_slacks.append(max(0, avail_r - act_r))

        avail_f = len(problem.staffing.slot_available_faculty.get(sid, ()))
        used_f = assigned_fac_by_slot.get(sid, 0)
        fac_slacks.append(max(0, avail_f - used_f))

    avg_room_slack = sum(room_slacks) / len(room_slacks) if room_slacks else 0.0
    avg_fac_slack = sum(fac_slacks) / len(fac_slacks) if fac_slacks else 0.0

    # Transparent 0..100 overall allocation efficiency score
    if timetable.is_successful and allocation.is_successful:
        if gap.min_gap_minutes is None:
            gap_score = 35.0
        else:
            min_norm = min(1.0, gap.min_gap_minutes / 1440.0)
            same_day_penalty = min(1.0, gap.same_day_consecutive_pairs / max(1, len(problem.students)))
            gap_score = 35.0 * max(0.0, 0.85 * min_norm + 0.15 * (1.0 - same_day_penalty))

        util_score = 25.0 * min(1.0, max(0.0, util.overall_seat_utilization))

        if work.ta_workload_difference == 0:
            ta_score = 20.0
        elif work.ta_workload_difference <= problem.staffing.ta_max_workload_difference:
            ta_score = 17.0
        else:
            ta_score = max(0.0, 12.0 - 3.0 * work.ta_workload_difference)

        fac_pen = (
            work.faculty_same_day_multi_duty_count * 0.5 + consecutive_fac_duties * 0.5
        ) / max(1, len(problem.staffing.faculty_ids))
        fac_score = 20.0 * max(0.0, 1.0 - min(1.0, fac_pen))

        total_score = gap_score + util_score + ta_score + fac_score
        breakdown: dict[str, float] = {
            "preparation_gaps_35": gap_score,
            "classroom_utilization_25": util_score,
            "ta_fairness_20": ta_score,
            "faculty_duty_balance_20": fac_score,
        }
    else:
        total_score = 0.0
        breakdown = {
            "preparation_gaps_35": 0.0,
            "classroom_utilization_25": 0.0,
            "ta_fairness_20": 0.0,
            "faculty_duty_balance_20": 0.0,
        }

    return OptimizationQualityReport(
        min_student_gap_minutes=gap.min_gap_minutes,
        mean_student_gap_minutes=gap.mean_gap_minutes,
        median_student_gap_minutes=gap.median_gap_minutes,
        same_day_consecutive_exam_pairs=gap.same_day_consecutive_pairs,
        back_to_back_slot_pairs=gap.back_to_back_slot_pairs,
        overall_classroom_utilization=util.overall_seat_utilization,
        active_regular_room_slots=util.active_regular_room_slots,
        available_regular_room_slots=util.available_regular_room_slots,
        unnecessary_room_activations=unnecessary_rooms,
        faculty_same_day_multi_duty_count=work.faculty_same_day_multi_duty_count,
        faculty_consecutive_slot_duty_count=consecutive_fac_duties,
        faculty_duty_stddev=faculty_stddev,
        ta_min_workload=work.ta_min_workload,
        ta_max_workload=work.ta_max_workload,
        ta_workload_difference=work.ta_workload_difference,
        ta_workload_stddev=ta_stddev,
        average_slot_room_slack=avg_room_slack,
        average_slot_faculty_slack=avg_fac_slack,
        overall_efficiency_score=total_score,
        score_breakdown=breakdown,
    )


def compare_optimization_reports(
    baseline: OptimizationQualityReport,
    refined: OptimizationQualityReport,
) -> dict[str, Any]:
    """Build deterministic before/after metric comparison dictionary."""
    return {
        "baseline_efficiency_score": round(baseline.overall_efficiency_score, 3),
        "refined_efficiency_score": round(refined.overall_efficiency_score, 3),
        "efficiency_delta": round(
            refined.overall_efficiency_score - baseline.overall_efficiency_score, 4
        ),
        "baseline_utilization": round(baseline.overall_classroom_utilization, 4),
        "refined_utilization": round(refined.overall_classroom_utilization, 4),
        "baseline_faculty_same_day_multi_duty": baseline.faculty_same_day_multi_duty_count,
        "refined_faculty_same_day_multi_duty": refined.faculty_same_day_multi_duty_count,
        "baseline_ta_workload_difference": baseline.ta_workload_difference,
        "refined_ta_workload_difference": refined.ta_workload_difference,
        "baseline_min_gap_minutes": baseline.min_student_gap_minutes,
        "refined_min_gap_minutes": refined.min_student_gap_minutes,
    }
