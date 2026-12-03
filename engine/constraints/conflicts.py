"""Student-examination conflict preparation derived from registrations."""

from __future__ import annotations

from collections.abc import Iterable
from itertools import combinations

from engine.constraints.domain import ConflictModel, StudentSpec, SubjectSpec


def build_conflict_model(
    students: dict[str, StudentSpec],
    subjects: dict[str, SubjectSpec],
    registrations: Iterable[tuple[str, str]],
) -> ConflictModel:
    """Build symmetric loopless exam conflict sets and shared-student weights."""
    student_to_exams: dict[str, set[str]] = {sid: set() for sid in students}
    exam_to_students: dict[str, set[str]] = {eid: set() for eid in subjects}
    exam_to_departments: dict[str, str] = {
        eid: subj.department for eid, subj in subjects.items()
    }

    for student_id, exam_id in registrations:
        student_to_exams.setdefault(student_id, set()).add(exam_id)
        exam_to_students.setdefault(exam_id, set()).add(student_id)

    exam_conflicts: dict[str, set[str]] = {eid: set() for eid in exam_to_students}
    conflict_weights: dict[tuple[str, str], int] = {}

    for exam_set in student_to_exams.values():
        if len(exam_set) < 2:
            continue
        for e1, e2 in combinations(sorted(exam_set), 2):
            if e1 == e2:
                continue
            exam_conflicts[e1].add(e2)
            exam_conflicts[e2].add(e1)
            pair = (e1, e2)
            conflict_weights[pair] = conflict_weights.get(pair, 0) + 1

    student_conflict_degree = {
        eid: len(conflicts) for eid, conflicts in exam_conflicts.items()
    }

    return ConflictModel(
        student_to_exams=student_to_exams,
        exam_to_students=exam_to_students,
        exam_to_departments=exam_to_departments,
        exam_conflicts=exam_conflicts,
        conflict_weights=conflict_weights,
        student_conflict_degree=student_conflict_degree,
    )
