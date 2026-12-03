# ExamSync V4 — Dataset Inspection Report

## 1. Executive Summary

The supplied dataset archive (`Exam_Hackathon_Dataset_V4.zip`, SHA-256 `9ec90d87e8739d17c83c95385fe1da84c6cac04e1e359d7d5147ca4290270d82`) was extracted into `engine/data/raw/v4/` and inspected against `README.txt`, `policy.csv`, and the official problem statement (`ExamSync_Hackathon_Problem_Statement.pdf`).

Overall, the V4 dataset is **structurally clean and referentially sound**:
- All `15` expected files (`14` CSV tables + `README.txt`) are present and readable.
- Across `5,633` total rows (`53` columns), there are **0 duplicate rows** and **0 referential integrity violations** across all `15` verified foreign-key relationships.
- The only missing values (`23` cells in `personnel.regular_quota`) are **intentional** blanks on `Teaching Assistant` rows, as documented in `README.txt`.
- Key operational constraints were uncovered during inspection—most notably a tight regular faculty duty budget (`108` total regular duties vs. `20` sick-room slots + `113` available regular room-slots) and overlapping unavailability date ranges in `personnel_unavailability.csv`—that must be handled explicitly in Phase 2+ preprocessing and optimization.

---

## 2. File Inventory

| Filename | Type | Size (bytes) | Rows | Columns |
|---|---|---:|---:|---:|
| `cohorts.csv` | `csv` | 330 | 32 | 3 |
| `departments.csv` | `csv` | 85 | 8 | 2 |
| `exam_days.csv` | `csv` | 214 | 14 | 2 |
| `personnel.csv` | `csv` | 2,146 | 63 | 6 |
| `personnel_availability.csv` | `csv` | 15,149 | 1,260 | 3 |
| `personnel_unavailability.csv` | `csv` | 1,742 | 46 | 4 |
| `policy.csv` | `csv` | 477 | 16 | 2 |
| `README.txt` | `txt` | 1,427 | — | — |
| `registrations.csv` | `csv` | 47,286 | 3,016 | 2 |
| `room_availability.csv` | `csv` | 1,707 | 140 | 3 |
| `rooms.csv` | `csv` | 349 | 7 | 9 |
| `seats.csv` | `csv` | 3,540 | 250 | 4 |
| `slots.csv` | `csv` | 594 | 20 | 4 |
| `students.csv` | `csv` | 10,042 | 600 | 4 |
| `subjects.csv` | `csv` | 7,269 | 161 | 5 |
| **Total** | **15 files** | **92,497** | **5,633** | **53** |

---

## 3. Actual Dataset Statistics

- **Departments & Cohorts:** `8` departments (`ME`, `CSE`, `ECE`, `EE`, `CE`, `IT`, `CH`, `BT`) × `4` odd semesters (`1, 3, 5, 7`) = `32` cohorts.
- **Students & Registrations:** `600` students (`35` requiring ground-floor access), `161` compulsory courses (`4–6` per cohort, all `180` minutes), `3,016` registrations (`4–6` per student).
- **Rooms & Seating:** `6` regular rooms (`238` seats total across floors `0, 1, 2`) + `1` dedicated sick room (`SICK`, `12` seats on floor `0`). Ground-floor accessible regular capacity is `120` seats (`R101`: 24, `R102`: 36, `R103`: 60).
- **Personnel:** `40` faculty (`12` Professor, `16` Associate Professor, `12` Assistant Professor) + `23` Teaching Assistants (`63` total). Ground-floor access is required by `5` personnel (`F015`, `F035`, `TA14`, `TA17`, `TA21`).
- **Exam Calendar & Slots:** `14` calendar days (`2027-01-11` to `2027-01-24`), of which `10` weekdays (`Monday–Friday`) have `is_exam_day = 1` and `4` weekend days have `is_exam_day = 0`. `2` daily slots (`09:00–12:00`, `14:00–17:00`) yield `20` exam slots (`T01`–`T20`).
- **Availability:**
  - `room_availability`: `133` available / `7` unavailable room-slots (`SICK` is available `20/20`; regular rooms are available `113/120`).
  - `personnel_availability`: `1,122` available / `138` unavailable person-slots across `1,260` rows.

---

## 4. Schema, Duplicate, Missing-Value & Integrity Findings

### Classified Findings

#### `ERROR` (Confirmed Integrity Violations)
- **None.** `0` confirmed integrity errors were found in V4.

#### `WARNING` (Potential Issues Requiring Attention in Phase 2+)
1. **`[WARNING]` Nullable Integer Coercion (`personnel.regular_quota`):**
   - `23` `Teaching Assistant` rows have blank `regular_quota` (`36.51%` of rows), causing pandas to parse the column as `float64` (`1.0`, `3.0`, `4.0`, `NaN`). Phase 2 preprocessing must use nullable integer handling or designation-aware validation rather than casting directly to `int64`.
2. **`[WARNING]` Non-Globally-Unique `seat_id` (`seats.csv`):**
   - `seat_id` has only `60` distinct values (`1-1`..`6-10`) across `250` rows. Always key seats by `(room_id, seat_id)` or `(room_id, row, column)`.
3. **`[WARNING]` Overlapping / Nested Intervals, Weekend Dates & Availability Authority (`personnel_unavailability.csv` vs `personnel_availability.csv`):**
   - `TA08` (`2027-01-20..24` & `2027-01-22..23`) and `TA19` (`2027-01-22..24` & `2027-01-22..22`) contain nested intervals.
   - Multiple rows span or fall exclusively on inactive weekend dates (`2027-01-16`, `2027-01-17`, `2027-01-23`, `2027-01-24`).
   - `personnel_availability.csv` **remains authoritative** for the supplied examination window; `personnel_unavailability.csv` must be used only as an **independent consistency check** rather than an automatic replacement (only explicit examination-window changes trigger rebuilding slots and availability matrices).
4. **`[WARNING]` Derived / Denormalized Columns (`departments.student_count`, `cohorts.student_count`, `rooms.required_tas`):**
   - `student_count` in `departments.csv` and `cohorts.csv` duplicates `students.csv` counts.
   - `rooms.required_tas` equals `ceil(exam_capacity / 20)` for regular rooms and `0` for `SICK`, encoding V4 `policy.csv` defaults directly inside `rooms.csv`. Future phases must recompute TA requirements dynamically from active policy settings if `ta_students_per_assistant` changes.
5. **`[WARNING]` Tight Regular Faculty Duty Budget (`108` duties vs `113` regular + `20` sick room-slots):**
   - Faculty `regular_quota` sums to `108` duties (`12×1 + 16×3 + 12×4`), and `policy.csv` specifies `sick_room_duty_counts_as_regular = 1`.
   - If all `20` slots are active, sick-room staffing consumes `20` regular duties, leaving `88` regular duties for regular rooms (out of `113` available regular room-slots). Therefore, **not all available regular rooms can be activated in every slot**—room activation must align with the `108` regular-duty budget.
   - Reserve faculty quotas sum to `40` (`16×1 + 12×2`), allowing an average of `2.0` reserve faculty per slot across `20` active slots (within `min=1, max=3`).

#### `INFO` (Verified Observations)
1. **`[INFO]` Zero Duplicate Rows:** `0` full-row duplicates and `0` primary-key duplicates across all `14` tables.
2. **`[INFO]` 100% Referential Integrity:** All `15` tested foreign-key relationships passed with `0` invalid references (`engine/docs/dataset_profile.json`).
3. **`[INFO]` Exact Cohort-Course Registrations:** `registrations.csv` (`3,016` rows) matches `students ⋈ subjects` on `(department, semester)` with `0` cross-cohort registrations (`0` electives/backlogs).
4. **`[INFO]` Availability Matrix Authority & Consistency Check:** `personnel_availability.csv` is authoritative for the supplied window; independently expanding `personnel_unavailability.csv` against `slots.csv` matches all `138` unavailable slots in `personnel_availability.csv` with `0` discrepancies.
5. **`[INFO]` Ground-Floor Accessibility Capacity:** `35` students and `5` personnel (`2` faculty: `F015`, `F035`; `3` TAs: `TA14`, `TA17`, `TA21`) require `floor == 0`; accessible regular capacity is `120` seats per slot (`R101`, `R102`, `R103`).

---

## 5. Official Policy Findings & Source Cross-Check

All `16` rows of `policy.csv` were cross-checked against `README.txt` and `ExamSync_Hackathon_Problem_Statement.pdf`:

| Rule Area | Policy Parameter / Value in `policy.csv` | Confirmed in `README.txt` & Problem Statement |
|---|---|---|
| Exam window | `exam_start_date = 2027-01-11`, `exam_calendar_days = 14`, `allowed_weekdays = Monday-Friday`, `slots_per_day = 2` | Yes — 2-week default window, 10 active weekdays, 2 daily slots (`09:00–12:00`, `14:00–17:00`). |
| Scheduling | *(implicit core scheduling rules)* | Yes (`README.txt` & PDF) — schedule every registration (`3,016`) exactly once, no student clashes, maximize preparation gaps where feasible. |
| Regular room staffing | `faculty_per_regular_room = 1` | Yes — exactly 1 faculty per active regular room; no duties in inactive slots; max 1 duty per person per slot. |
| Classroom mixing & adjacency | `min_departments_per_regular_room = 2`, `adjacency = horizontal_and_vertical` | Yes — every active regular room must host ≥2 departments; horizontally/vertically adjacent seats cannot share the same student department (regardless of semester); diagonal adjacency is allowed. |
| Faculty quotas | *(stored per person in `personnel.csv`)* | Yes — Professor (`1` regular, `0` reserve), Associate Professor (`3` regular, `1` reserve), Assistant Professor (`4` regular, `2` reserve). |
| Sick room & reserves | `faculty_per_sick_room = 1`, `ta_per_sick_room = 0`, `sick_room_duty_counts_as_regular = 1`, `reserve_base = SICK`, `min_reserve_faculty_per_active_slot = 1`, `max_reserve_faculty_per_active_slot = 3` | Yes — sick room excluded from regular seating, staffed by 1 faculty during active slots (counted as regular duty), 0 TAs, 1–3 reserve faculty stationed at `SICK` per active slot. |
| TA staffing & fairness | `ta_students_per_assistant = 20`, `ta_max_workload_difference = 1` | Yes — `ceil(room_capacity / 20)` per active regular room; sick room exempt; TA quotas intentionally blank; max workload spread `<= 1`. |
| Accessibility | `ground_floor_number = 0` | Yes — students and personnel (including TAs) with `requires_ground_floor = 1` must be assigned to accessible floor `0` rooms (`rooms.accessible == 1`). |
| Availability rules | *(enforced via `personnel_availability.csv`, `personnel_unavailability.csv`, `room_availability.csv`)* | Yes — availability matrices are authoritative for the window; unavailability dates are inclusive; scopes supported: `full_day`, `morning`, `afternoon`; changing window requires rebuilding slots and availability. |

---

## 6. Readiness for Phase 2 & Unresolved Ambiguities

### Readiness Assessment
- **Ready for Phase 2 (Data Preprocessing & Normalization):** All CSV schemas, keys, data types, nulls, relationships, and policy parameters are verified and profiled in `engine/docs/dataset_profile.json`.

### Unresolved Ambiguities to Clarify Before/During Phase 2+
1. **Reserve Duty Requirement — Exact Quota vs. Active Slot Bounds:**
   - `README.txt` states *"exact individual quotas"* and *"Reserve coverage 1-3 per active slot"*. With `40` total reserve duties and `20` slots, if fewer than `20` slots are active (say `12` slots), `12 × 3 = 36 < 40`, making exact fulfillment of all `40` reserve quotas incompatible with `max_reserve_faculty_per_active_slot = 3` unless at least `14` slots are active (`14 × 3 = 42 >= 40`). Confirm exact slot-activation implications in Phase 3/4 constraint modeling.
2. **Sick-Room Accessibility & Ground-Floor Faculty:**
   - `SICK` is on `floor = 0` (`accessible = 1`). Clarify whether a ground-floor-restricted faculty member (`F015`, `F035`) may be assigned to `SICK` regular/reserve duty as well as `R101`–`R103`, and whether `reserve_base = SICK` implies reserve faculty also require accessible ground-floor placement (which `SICK` satisfies).
3. **TA Capacity Calculation Base (`exam_capacity` vs. occupied seats):**
   - `README.txt` states *"Room capacity determines TA count ceil(capacity/20)"*, matching `rooms.required_tas` and the problem statement (*"classroom seating capacity"*), whereas `policy.csv` names the parameter `ta_students_per_assistant = 20`. Confirm that room `exam_capacity` (not actual occupied seat count) governs TA staffing when rooms are partially filled.
4. **Placeholder Course Names & Future Variable Durations:**
   - All V4 `duration_minutes` are `180` and `subject_name` values are placeholders. Phase 2+ models should continue treating `duration_minutes` and `slots` durations dynamically rather than assuming 180-minute uniformity.
