"""Independent validator and chronological gap analyzer for generated timetables."""

from __future__ import annotations

from collections import Counter
from collections.abc import Sequence
import datetime as dt
import statistics
from typing import Any

from engine.constraints.domain import OptimizationProblem, SlotSpec
from engine.scheduling.models import (
    GapStatistics,
    ScheduledExam,
    TimetableValidationReport,
)


def slots_overlap_in_time(slot_a: SlotSpec, slot_b: SlotSpec) -> bool:
    """Return True when two slots occupy overlapping wall-clock intervals."""
    if slot_a.date != slot_b.date:
        return False
    return slot_a.start_time < slot_b.end_time and slot_b.start_time < slot_a.end_time


def _slot_start_dt(slot: SlotSpec) -> dt.datetime:
    return dt.datetime.combine(slot.date, slot.start_time)


def _slot_end_dt(slot: SlotSpec) -> dt.datetime:
    return dt.datetime.combine(slot.date, slot.end_time)


def validate_timetable(
    problem: OptimizationProblem,
    schedule: Sequence[ScheduledExam],
) -> TimetableValidationReport:
    """Independently verify every scheduling invariant against ``problem``."""
    expected_ids = set(problem.subjects.keys())
    assigned_counts = Counter(item.exam_id for item in schedule)

    missing_exams = tuple(sorted(expected_ids - set(assigned_counts.keys())))
    duplicate_exams = tuple(
        sorted(eid for eid, cnt in assigned_counts.items() if cnt > 1)
    )
    unexpected_exams = tuple(sorted(set(assigned_counts.keys()) - expected_ids))

    invalid_slots: list[tuple[str, str]] = []
    ineligible_slots: list[tuple[str, str]] = []
    window_violations: list[dict[str, Any]] = []
    metadata_errors: list[str] = []
    errors: list[str] = []
    warnings: list[str] = []

    if missing_exams:
        errors.append(f"Missing {len(missing_exams)} required examination(s): {list(missing_exams[:10])}")
    if duplicate_exams:
        errors.append(f"Duplicate assignment(s) for {len(duplicate_exams)} exam(s): {list(duplicate_exams[:10])}")
    if unexpected_exams:
        errors.append(f"Unexpected exam ID(s) in schedule: {list(unexpected_exams[:10])}")

    exam_to_slot: dict[str, str] = {}
    for item in schedule:
        subj = problem.subjects.get(item.exam_id)
        if subj is not None:
            if (
                item.exam_name != subj.subject_name
                or item.department != subj.department
                or item.semester != subj.semester
                or item.duration_minutes != subj.duration_minutes
            ):
                metadata_errors.append(
                    f"Exam '{item.exam_id}' metadata mismatch against source subject record."
                )

        slot = problem.slots.get(item.slot_id)
        if slot is None:
            invalid_slots.append((item.exam_id, item.slot_id))
            continue

        exam_to_slot[item.exam_id] = item.slot_id

        if item.exam_id in problem.eligibility.exam_eligible_slots:
            eligible = set(problem.eligibility.exam_eligible_slots[item.exam_id])
            if item.slot_id not in eligible:
                ineligible_slots.append((item.exam_id, item.slot_id))

        if (
            item.date != slot.date
            or item.start_time != slot.start_time
            or item.end_time != slot.end_time
        ):
            metadata_errors.append(
                f"Exam '{item.exam_id}' date/time fields disagree with slot '{item.slot_id}'."
            )

        if not problem.calendar_days.get(slot.date, False):
            window_violations.append(
                {
                    "exam_id": item.exam_id,
                    "slot_id": item.slot_id,
                    "date": slot.date.isoformat(),
                    "reason": "Assigned slot falls on an inactive or out-of-window calendar day.",
                }
            )

    if invalid_slots:
        errors.append(f"Found {len(invalid_slots)} assignment(s) to invalid/unknown slots.")
    if ineligible_slots:
        errors.append(f"Found {len(ineligible_slots)} assignment(s) to ineligible slots.")
    if window_violations:
        errors.append(f"Found {len(window_violations)} exam(s) outside active exam days.")
    if metadata_errors:
        errors.extend(metadata_errors)

    # Independently check every student's registered exams for same-slot or time overlap.
    student_conflicts: list[dict[str, Any]] = []
    for student_id in sorted(problem.conflicts.student_to_exams):
        student_exams = sorted(problem.conflicts.student_to_exams[student_id])
        assigned = [
            (eid, problem.slots[exam_to_slot[eid]])
            for eid in student_exams
            if eid in exam_to_slot and exam_to_slot[eid] in problem.slots
        ]
        for i in range(len(assigned)):
            e1, s1 = assigned[i]
            for j in range(i + 1, len(assigned)):
                e2, s2 = assigned[j]
                if s1.slot_id == s2.slot_id or slots_overlap_in_time(s1, s2):
                    student_conflicts.append(
                        {
                            "student_id": student_id,
                            "exam_1": e1,
                            "slot_1": s1.slot_id,
                            "exam_2": e2,
                            "slot_2": s2.slot_id,
                            "date": s1.date.isoformat(),
                        }
                    )

    if student_conflicts:
        errors.append(
            f"Detected {len(student_conflicts)} student examination overlap conflict(s)."
        )

    is_valid = len(errors) == 0

    return TimetableValidationReport(
        is_valid=is_valid,
        expected_exams=len(expected_ids),
        scheduled_exams=len(schedule),
        missing_exams=missing_exams,
        duplicate_exams=duplicate_exams,
        unexpected_exams=unexpected_exams,
        invalid_slots=tuple(invalid_slots),
        ineligible_slots=tuple(ineligible_slots),
        student_conflicts=student_conflicts,
        window_violations=window_violations,
        metadata_errors=metadata_errors,
        errors=errors,
        warnings=warnings,
    )


def compute_gap_statistics(
    problem: OptimizationProblem,
    exam_to_slot: dict[str, str],
) -> GapStatistics:
    """Measure consecutive student preparation gaps from actual slot datetimes."""
    if not exam_to_slot:
        return GapStatistics(
            student_pair_gaps_evaluated=0,
            min_gap_minutes=None,
            mean_gap_minutes=None,
            median_gap_minutes=None,
            same_day_consecutive_pairs=0,
            back_to_back_slot_pairs=0,
            students_with_same_day_exams=0,
        )

    ordered_slots = sorted(
        problem.slots.values(),
        key=lambda s: (s.date, s.start_time, s.end_time, s.slot_id),
    )
    slot_rank = {s.slot_id: idx for idx, s in enumerate(ordered_slots)}

    all_consecutive_gaps: list[int] = []
    same_day_pairs = 0
    back_to_back_pairs = 0
    students_same_day = 0

    for exam_ids in problem.conflicts.student_to_exams.values():
        scheduled = [
            problem.slots[exam_to_slot[eid]]
            for eid in exam_ids
            if eid in exam_to_slot and exam_to_slot[eid] in problem.slots
        ]
        if len(scheduled) < 2:
            continue

        scheduled.sort(key=lambda s: (_slot_start_dt(s), _slot_end_dt(s), s.slot_id))
        has_same_day = False
        for idx in range(len(scheduled) - 1):
            s1 = scheduled[idx]
            s2 = scheduled[idx + 1]
            gap_mins = max(
                0,
                int((_slot_start_dt(s2) - _slot_end_dt(s1)).total_seconds() // 60),
            )
            all_consecutive_gaps.append(gap_mins)
            if s1.date == s2.date:
                same_day_pairs += 1
                has_same_day = True
            if slot_rank.get(s2.slot_id, -1) - slot_rank.get(s1.slot_id, -1) == 1:
                back_to_back_pairs += 1
        if has_same_day:
            students_same_day += 1

    if not all_consecutive_gaps:
        return GapStatistics(
            student_pair_gaps_evaluated=0,
            min_gap_minutes=None,
            mean_gap_minutes=None,
            median_gap_minutes=None,
            same_day_consecutive_pairs=0,
            back_to_back_slot_pairs=0,
            students_with_same_day_exams=0,
        )

    return GapStatistics(
        student_pair_gaps_evaluated=len(all_consecutive_gaps),
        min_gap_minutes=min(all_consecutive_gaps),
        mean_gap_minutes=round(statistics.fmean(all_consecutive_gaps), 2),
        median_gap_minutes=round(float(statistics.median(all_consecutive_gaps)), 2),
        same_day_consecutive_pairs=same_day_pairs,
        back_to_back_slot_pairs=back_to_back_pairs,
        students_with_same_day_exams=students_same_day,
    )
