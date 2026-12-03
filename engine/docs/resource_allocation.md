# ExamSync Phase 6: Complete Examination Resource Allocation Engine

## Overview

Phase 6 implements full institutional resource allocation downstream of the validated Phase 5 timetable (`TimetableResult`) and Phase 4 prepared model (`OptimizationProblem`), treating the Phase 5 timetable as strictly immutable (`allocate_resources()` never modifies examination dates, slots, or enrollments).

All modules live under `engine/allocation/`, backed by isolated Phase 6 persistence models in `engine/db/allocation_models.py` and `engine/db/repositories/allocations.py`.

---

## Architecture & Coordinated Multi-Stage Pipeline

```
Phase 5 TimetableResult (immutable) + Phase 4 OptimizationProblem
        │
        ▼
[Stage 1] engine/allocation/demand.py :: analyze_allocation_demand()
   • Computes slot-wise & global capacity bounds, accessible demand, faculty quotas, sick-room needs.
   • Emits early DEFINITE_INFEASIBILITY / WARNING ResourceShortageFinding diagnostics if impossible.
        │
        ▼
[Stages 2-4] engine/allocation/room_seating_solver.py :: solve_rooms_and_seating()
   • Coordinated CP-SAT model activating regular rooms per slot (respecting room availability,
     faculty & TA availability bounds, exact total regular+sick faculty quota pool, ground-floor
     accessibility, and exact room independent-set departmental bounds).
   • Assigns physical seats per active room via CP-SAT independent-set graph coloring on the room's
     horizontal/vertical adjacency graph (preserving composite (room_id, seat_id) identity and
     allowing diagonal same-department placements).
        │
        ▼ (If staffing infeasible, nogood cut excludes chosen active-room pattern & backtracks)
[Stages 5-8] engine/allocation/staffing_solver.py :: solve_staffing()
   • Faculty CP-SAT: Assigns 1 regular faculty per active regular room, 1 sick-room faculty per active
     slot's sick room (counted against regular_quota per policy), and min..max reserve faculty per active
     slot at reserve_base='SICK'. Enforces simultaneous-duty exclusion, exact/bounded quotas,
     ground-floor accessibility, and minimizes same-day multi-duties.
   • TA CP-SAT: Assigns ceiling(exam_capacity / ta_students_per_assistant) TAs per active room,
     enforces simultaneous-duty exclusion, ground-floor accessibility, and global fairness
     (max_workload - min_workload <= ta_max_workload_difference).
        │
        ▼
[Verification] engine/allocation/validator.py :: validate_allocation()
   • Independently re-verifies every room, seat coordinate, composite identity, horizontal/vertical
     anti-cheating edge, ground-floor constraint, faculty quota, reserve range, sick room, and TA
     workload difference against raw source models.
```

---

## Key Modules & APIs

| Module | Responsibility |
| --- | --- |
| `engine/allocation/models.py` | Frozen dataclasses: `AllocationConfig`, `AllocationStatus`, `ShortageSeverity`, `ResourceShortageFinding`, `ExamRoomAllocation`, `StudentSeatAssignment`, `FacultyDutyAssignment`, `ReserveDutyAssignment`, `SickRoomAssignment`, `TADutyAssignment`, `ResourceUtilizationStats`, `WorkloadFairnessStats`, `AllocationValidationReport`, `AllocationResult`. |
| `engine/allocation/demand.py` | `analyze_allocation_demand()` & `usable_room_capacity()`. |
| `engine/allocation/room_seating_solver.py` | `solve_rooms_and_seating()` coordinated CP-SAT classroom + departmental mixing + physical seat solver. |
| `engine/allocation/staffing_solver.py` | `solve_staffing()` CP-SAT faculty, reserve, sick-room, and TA roster solver. |
| `engine/allocation/validator.py` | `validate_allocation()` independent post-solve verification suite. |
| `engine/allocation/allocator.py` | `allocate_resources()` main orchestrator with bounded backtracking, utilization stats, and fairness metrics. |
| `engine/allocation/exporter.py` | `export_allocation_artifacts()` writing deterministic CSVs and `allocation_summary.json` to `engine/outputs/phase6/`. |
| `engine/db/allocation_models.py` | Separate `AllocationBase` ORM tables (`allocation_runs`, `allocation_exam_rooms`, `allocation_student_seats`, `allocation_staff_duties`) keeping the 14 institutional source tables untouched. |
| `engine/db/repositories/allocations.py` | `AllocationRepository` atomic transactional persistence, querying, replacement (`replace_existing`), and cascade deletion. |

---

## Policy & Multi-Exam Classroom Semantics

- **Multi-Exam Classroom Sharing (`allow_multi_exam_per_room=True` default):** Because exams in the institutional V4 dataset are cohort-specific (1 department per exam), seating multiple compatible exams from distinct departments inside the same regular classroom in a slot is necessary to satisfy `min_departments_per_regular_room = 2` while checkerboard-separating same-department neighbors horizontally and vertically. Setting `allow_multi_exam_per_room=False` switches to strict single-exam-per-room enforcement.
- **Exact Faculty Quotas (`exact_faculty_quotas=True` default):** Honors exact `regular_quota` (combined regular + sick-room duties when `sick_room_duty_counts_as_regular=1`) and `reserve_quota` from personnel records; can be relaxed to upper-bound quotas via `AllocationConfig(exact_faculty_quotas=False)`.
- **Phase 5 Slot Capacity Coordination (`engine/scheduling/cpsat_solver.py`):** Stage 1 and Stage 2 of Phase 5 enforce aggregate slot seat-capacity limits when room capacities exist and add a fast Stage 1b student-load balance polish so generated timetables respect campus-wide slot capacities without Phase 5 performing room/seating allocation.

---

## Exported Artifacts (`engine/outputs/phase6/`)

1. `room_allocations.csv` — `(exam_id, room_id, date, slot_id, student_count, room_capacity, occupied_seat_count, department_count, utilization_ratio)`
2. `student_seating_plan.csv` — Individual physical seating per `(student_id, exam_id)` with composite `(room_id, seat_id)` and `(row, column)`.
3. `faculty_roster.csv` — Regular classroom invigilators per active `(slot_id, room_id)`.
4. `reserve_roster.csv` — Active-slot reserve faculty stationed at `reserve_base_room_id`.
5. `sick_room_roster.csv` — Dedicated sick-room faculty assignments per active slot.
6. `ta_roster.csv` — Classroom TA assignments with verified total workload.
7. `allocation_summary.json` — Complete JSON bundle including validation report, utilization stats, workload fairness stats, and shortage findings.
