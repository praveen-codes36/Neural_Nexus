# ExamSync Phase 5 — Conflict-Free Examination Timetable Generation

## 1. Scheduling Problem Overview

Phase 5 consumes the solver-independent `OptimizationProblem` produced by Phase 4 (`engine/constraints/builder.py`) and generates a complete, student-conflict-free examination timetable that schedules every required examination into an eligible active session slot while optimizing student preparation gaps.

Room allocation, seating layouts, faculty invigilation, reserve staffing, and TA assignments are intentionally **not** imposed in Phase 5 and belong to subsequent resource-allocation phases.

---

## 2. Solver Selection

- **Selected Solver:** **Google OR-Tools CP-SAT** (`ortools.sat.python.cp_model`, installed `9.15.6755`).
- **Why:**
  - Native support for binary assignment variables (`x[e, s]`), exact cardinality constraints (`AddExactlyOne`), pairwise conflict exclusions, and integer preparation-gap objectives.
  - Deterministic configurable execution (`random_seed`, `num_search_workers`, `max_time_in_seconds`).
  - Explicit termination statuses (`OPTIMAL`, `FEASIBLE`, `INFEASIBLE`, `UNKNOWN`, `MODEL_INVALID`).

---

## 3. Mathematical Formulation

### Sets & Inputs (from Phase 4 `OptimizationProblem`)
- $E$: Set of required examinations (`problem.subjects`).
- $S$: Set of valid active examination slots ordered chronologically by $(\text{date}, \text{start\_time}, \text{end\_time}, \text{slot\_id})$ (`problem.slots`).
- $S_e \subseteq S$: Eligible slots for exam $e \in E$ (`problem.eligibility.exam_eligible_slots[e]`).
- $C \subseteq E \times E$: Symmetric, loopless student-conflict pairs $(e_1, e_2)$ with shared-student count $w_{e_1,e_2} \ge 1$ (`problem.conflicts.conflict_weights`).
- $t^{\text{start}}_s, t^{\text{end}}_s$: Slot start and end timestamps in integer minutes from the first active slot date.
- $\text{gap}(s_1, s_2) = \max(t^{\text{start}}_{s_2} - t^{\text{end}}_{s_1},\; t^{\text{start}}_{s_1} - t^{\text{end}}_{s_2})$ for non-identical slots $s_1 \ne s_2$.

### Decision Variables
$$x_{e, s} \in \{0, 1\} \quad \forall e \in E,\; s \in S_e$$
where $x_{e, s} = 1$ if examination $e$ is assigned to slot $s$, and $0$ otherwise.

### Hard Constraints
1. **Exactly-Once Assignment (`HC_01`):**
   $$\sum_{s \in S_e} x_{e, s} = 1 \quad \forall e \in E$$
2. **No Student Examination Overlap (`HC_02`):**
   $$x_{e_1, s} + x_{e_2, s} \le 1 \quad \forall (e_1, e_2) \in C,\; s \in S_{e_1} \cap S_{e_2}$$
   Plus time-overlap exclusion for distinct slots $(s_1, s_2)$ on the same date whose intervals overlap.
3. **Slot Eligibility & Window Validity (`HC_03`):**
   Only variables $x_{e, s}$ with $s \in S_e$ (active `exam_days` and slot duration $\ge$ `subject.duration_minutes`) are instantiated.

### Two-Stage Preparation-Gap Optimization Objective (`SO_01`)
1. **Stage 1 (Fairness — Max-Min Preparation Gap):**
   Using binary search bounded by the maximum student exam-load pigeonhole span, find the maximum achievable minimum gap $G^*$ across all conflicting pairs $(e_1, e_2) \in C$ such that:
   $$x_{e_1, s_1} + x_{e_2, s_2} \le 1 \quad \forall (e_1, e_2) \in C,\; \text{gap}(s_1, s_2) < G^*$$
   This prevents leaving any student cohort with back-to-back or same-day exams when a wider uniform separation exists.
2. **Stage 2 (Secondary Weighted Gap & Slot Balance):**
   Subject to $\text{gap} \ge G^*$, maximize:
   $$\sum_{(e_1, e_2) \in C} \alpha \cdot w_{e_1, e_2} \cdot \text{gap}_{e_1, e_2} \;-\; \sum_{(e_1, e_2) \in C} \beta \cdot w_{e_1, e_2} \cdot \mathbb{1}[\text{gap}_{e_1, e_2} < \tau_{\text{short}}] \;-\; \gamma \cdot \max_{s \in S} \sum_{e \in E} x_{e, s}$$
   where $\tau_{\text{short}}$ defaults to $180$ minutes (or policy `min_preferred_gap_minutes` if configured), and $\gamma$ softly balances exam counts across slots without imposing any hard room/slot capacity cap. Stage 1's best verified assignment is supplied to Stage 2 as a CP-SAT warm-start hint (`AddHint`).

---

## 4. Solver Configuration, Status Handling & Infeasibility

- **Configuration ([SolverConfig](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/scheduling/models.py)):**
  `max_time_seconds`, `num_search_workers`, `random_seed`, `optimize_gaps`, `min_preferred_gap_minutes`, `fairness_weight`, `average_gap_weight`, `short_gap_penalty_weight`, `balance_slots_weight`, `respect_preliminary_feasibility`, `log_search_progress`.
- **Statuses (`SolverStatus`):** Explicitly distinguishes `OPTIMAL`, `FEASIBLE`, `INFEASIBLE`, `UNKNOWN` (time-limit reached without solution), and `MODEL_INVALID`.
- **Infeasibility Handling:** Short-circuits cleanly on Phase 4 exam-slot definite infeasibilities (`EXAM_NO_ELIGIBLE_SLOT`, `STUDENT_SLOT_PIGEONHOLE_CONFLICT`, `NO_VALID_SLOTS`) and surfaces solver/model diagnostics without returning partial timetables as valid.

---

## 5. Independent Timetable Validation

[validate_timetable()](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/scheduling/validation.py) independently checks every generated schedule before setting `is_successful = True`:
1. Every required `exam_id` appears exactly once (`missing_exams == ()`, `duplicate_exams == ()`, `unexpected_exams == ()`).
2. Every assigned `slot_id` exists in `problem.slots` and belongs to `exam_eligible_slots[exam_id]`.
3. Every student's scheduled exams have zero same-slot or wall-clock overlaps.
4. All dates belong to active `exam_days`, and all metadata (`exam_name`, `department`, `semester`, `date`, `start_time`, `end_time`) matches the source records.

---

## 6. Timetable Output Format & Exports

`generate_exam_timetable()` returns [TimetableResult](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/scheduling/models.py) containing:
- `exam_schedule`: Chronologically sorted tuple of `ScheduledExam` records.
- `day_wise_timetable`: `date -> slot_id -> tuple[ScheduledExam, ...]`.
- `session_wise_timetable`: `slot_id -> tuple[ScheduledExam, ...]`.
- `summary_statistics`, `gap_statistics`, `diagnostics`, and `validation`.
- Deterministic exports via [exporter.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/scheduling/exporter.py):
  - `engine/outputs/phase5/exam_schedule.csv`
  - `engine/outputs/phase5/exam_timetable.json`

---

## 7. Execution & Phase 6 Interface

### Running Phase 5 & Exporting Artifacts
```powershell
python -c "from engine.constraints import build_optimization_problem; from engine.scheduling import generate_exam_timetable, export_timetable_artifacts; p = build_optimization_problem(dataset_version='v4'); res = generate_exam_timetable(p); print(res.status, res.is_successful, res.gap_statistics); print(export_timetable_artifacts(res))"
```

### Consuming Phase 5 Output in Phase 6 (Resource Allocation)
Phase 6 should accept `(problem: OptimizationProblem, timetable: TimetableResult)` (requiring `timetable.is_successful is True`) and read `timetable.exam_to_slot` / `timetable.session_wise_timetable` to allocate rooms, seats, faculty, reserves, and TAs per slot without modifying or re-solving the timetable assignment.
