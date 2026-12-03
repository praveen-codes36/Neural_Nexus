# ExamSync Phase 4 — Constraint Preparation and Optimization Model Formulation

## 1. Purpose & Data Flow

Phase 4 converts the persisted institutional data from the Phase 3 SQLAlchemy database into a clean, solver-independent optimization problem representation (`OptimizationProblem`) without implementing any scheduling or assignment solver.

```text
Raw CSVs (Phase 1)
  → Normalization, Policy & Validation (Phase 2)
  → SQLAlchemy / SQLite Database (Phase 3)
  → InstitutionalRepository (Session-scoped read)
  → Phase 4 Constraint Preparation (engine/constraints/)
  → OptimizationProblem (Phase 5 Scheduler Input)
```

Phase 4 never re-parses raw CSV files and never leaks SQLAlchemy sessions or ORM objects into the optimization model.

---

## 2. Module Responsibilities (`engine/constraints/`)

- [domain.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/constraints/domain.py): Solver-independent dataclasses (`StudentSpec`, `SubjectSpec`, `SlotSpec`, `RoomSpec`, `SeatSpec`, `PersonnelSpec`, `ConflictModel`, `SeatingModel`, `StaffingModel`, `EligibilityModel`, `ConstraintRegistry`, `FeasibilityReport`, `OptimizationProblem`).
- [conflicts.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/constraints/conflicts.py): Builds registration-driven `student_to_exams`, `exam_to_students`, symmetric loopless `exam_conflicts`, and `conflict_weights`.
- [seating.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/constraints/seating.py): Builds room capacities, room availability, composite `(room_id, seat_id)` layouts, room-bounded horizontal/vertical adjacency, departmental mixing metadata, dynamic TA counts (`ceil(exam_capacity / ta_students_per_assistant)`), and accessible ground-floor room/student mappings.
- [staffing.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/constraints/staffing.py): Classifies faculty vs TAs by `designation`, preserves `None` TA regular quotas, reads authoritative `personnel_availability`, cross-checks `personnel_unavailability` via Phase 2 `verify_unavailability_consistency()`, and captures reserve & sick-room parameters.
- [registry.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/constraints/registry.py): Formalizes all `19` mandatory hard constraints (`HC_01`–`HC_19`) and `7` soft objectives (`SO_01`–`SO_07`) with structured metadata.
- [feasibility.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/constraints/feasibility.py): Evaluates preliminary resource sufficiency across examination slots, rooms, faculty, TAs, accessibility, and sick-room coverage, reporting `DEFINITE_INFEASIBILITY`, `POTENTIAL_INFEASIBILITY`, `WARNING`, or `FEASIBILITY_NOT_PROVEN`.
- [builder.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/constraints/builder.py): Exposes `build_optimization_problem()`, `prepare_constraints()`, and `build_eligibility_model()`.

---

## 3. Constraint Summary Table

### Mandatory Hard Constraints (`19`)

| ID | Name | Entities | Policy Dependencies |
|---|---|---|---|
| `HC_01_SCHEDULE_EVERY_EXAM_ONCE` | Schedule Every Examination Exactly Once | `subjects`, `registrations`, `slots` | — |
| `HC_02_NO_STUDENT_OVERLAP` | No Overlapping Student Examinations | `students`, `registrations`, `subjects`, `slots` | — |
| `HC_03_VALID_EXAM_WINDOW_AND_SLOT_DURATION` | Valid Examination Slot Assignment | `subjects`, `exam_days`, `slots` | `exam_start_date`, `exam_calendar_days`, `allowed_weekdays`, `slots_per_day` |
| `HC_04_ROOM_AVAILABILITY` | Respect Authoritative Room Availability | `rooms`, `slots`, `room_availability` | — |
| `HC_05_ROOM_CAPACITY` | Respect Room Exam Capacity | `rooms`, `seats`, `students` | — |
| `HC_06_ROOM_DEPARTMENT_MIXING` | Minimum Departments Per Active Regular Room | `rooms`, `students`, `subjects` | `min_departments_per_regular_room` |
| `HC_07_SEAT_ADJACENCY_SEPARATION` | Adjacent Occupied Seats Differ by Department | `seats`, `rooms`, `students` | `adjacency` |
| `HC_08_UNIQUE_SEAT_PER_STUDENT` | Unique Valid Seat Per Student Per Exam | `registrations`, `seats`, `rooms` | — |
| `HC_09_FACULTY_PER_REGULAR_ROOM` | Faculty Coverage Per Active Regular Room | `rooms`, `personnel`, `slots` | `faculty_per_regular_room` |
| `HC_10_NO_SIMULTANEOUS_PERSONNEL_DUTIES` | At Most One Duty Per Person Per Slot | `personnel`, `slots` | — |
| `HC_11_FACULTY_AVAILABILITY` | Respect Authoritative Faculty Availability | `personnel`, `slots`, `personnel_availability` | — |
| `HC_12_FACULTY_QUOTAS` | Fulfill Individual Faculty Regular and Reserve Quotas | `personnel`, `rooms` | `sick_room_duty_counts_as_regular` |
| `HC_13_RESERVE_FACULTY_COVERAGE` | Active Slot Reserve Faculty Coverage | `personnel`, `slots`, `rooms` | `min_reserve_faculty_per_active_slot`, `max_reserve_faculty_per_active_slot`, `reserve_base` |
| `HC_14_TA_ROOM_REQUIREMENTS` | Room-Wise Teaching Assistant Staffing | `rooms`, `personnel`, `slots` | `ta_students_per_assistant`, `ta_per_sick_room` |
| `HC_15_TA_AVAILABILITY` | Respect Authoritative TA Availability | `personnel`, `slots`, `personnel_availability` | — |
| `HC_16_TA_WORKLOAD_FAIRNESS` | Teaching Assistant Workload Equity | `personnel` | `ta_max_workload_difference` |
| `HC_17_ACCESSIBLE_GROUND_FLOOR_ALLOCATION` | Ground-Floor Accessibility Compliance | `students`, `personnel`, `rooms` | `ground_floor_number` |
| `HC_18_SICK_ROOM_AVAILABILITY_AND_EXCLUSION` | Dedicated Sick Room Availability and Routine Exclusion | `rooms`, `slots`, `room_availability` | — |
| `HC_19_SICK_ROOM_FACULTY_COVERAGE` | Dedicated Sick-Room Faculty Coverage | `rooms`, `personnel`, `slots` | `faculty_per_sick_room`, `sick_room_duty_counts_as_regular` |

### Soft Objectives (`7`)

| ID | Name | Entities | Priority |
|---|---|---|---|
| `SO_01_MAXIMIZE_PREPARATION_GAPS` | Maximize Student Preparation Gaps | `students`, `subjects`, `slots` | `high` |
| `SO_02_IMPROVE_CLASSROOM_UTILIZATION` | Improve Active Classroom Utilization | `rooms`, `seats`, `registrations` | `medium` |
| `SO_03_MINIMIZE_ROOM_ACTIVATION` | Minimize Unnecessary Classroom Activation | `rooms`, `slots`, `personnel` | `medium` |
| `SO_04_MINIMIZE_CONSECUTIVE_FACULTY_DUTIES` | Minimize Consecutive or Clustered Faculty Duties | `personnel`, `slots`, `exam_days` | `medium` |
| `SO_05_DISTRIBUTE_DUTIES_FAIRLY` | Fair Duty Distribution Across Staff | `personnel` | `medium` |
| `SO_06_ROBUSTNESS_TO_AVAILABILITY_CHANGES` | Improve Schedule Robustness Against Perturbations | `rooms`, `personnel`, `slots` | `low` |
| `SO_07_SOLVER_EFFICIENCY_AND_INTERPRETABILITY` | Minimize Solve Time and Maintain Interpretable Schedules | `subjects`, `slots`, `rooms` | `low` |

---

## 4. V4 Preliminary Feasibility Findings

- **Overall Status:** `FEASIBILITY_NOT_PROVEN` (`0` definite infeasibilities, `0` potential infeasibilities, `1` warning).
- **Warning (`TIGHT_REGULAR_FACULTY_BUDGET`):** Faculty `regular_quota` totals `108` duties across `40` faculty, compared with `113` available regular room-slots plus up to `20` sick-room slots (`sick_room_duty_counts_as_regular = True`). Therefore, Phase 5 must select room activations within the `108` regular-duty budget rather than activating every available room in all `20` slots.
- **Note:** Passing preliminary aggregate and slot-level checks does not prove that a globally conflict-free, adjacency-valid, and quota-exact schedule exists; Phase 5 solver execution is required for constructive feasibility proof.

---

## 5. Consuming the Prepared Model in Phase 5

```python
from engine.constraints import build_optimization_problem

problem = build_optimization_problem(dataset_version="v4")
# Access solver-ready sets & mappings:
# - problem.subjects, problem.slots, problem.conflicts.exam_conflicts
# - problem.seating.seat_adjacency, problem.seating.room_seats
# - problem.staffing.regular_quotas, problem.staffing.slot_available_faculty
# - problem.eligibility.exam_eligible_slots, problem.constraints, problem.feasibility
```

---

## 6. Known Limitations & Assumptions

- Soft objective weights and any minimum preparation-gap target (`min_gap_slots`) are not present in V4 `policy.csv`; soft objectives are registered with priority levels so Phase 5 can configure weights dynamically.
- If `policy.ta_students_per_assistant` changes without re-exporting `rooms.csv`, Phase 4 uses `RoomSpec.policy_required_tas` (recomputed dynamically from `exam_capacity` and `PolicyConfig`) rather than the static `rooms.required_tas` column.

---

## 7. Running Phase 4 & Tests

```powershell
python -c "import json; from engine.constraints import build_optimization_problem; print(json.dumps(build_optimization_problem(dataset_version='v4').summary(), indent=2))"
python -m pytest -v engine/tests/
```
