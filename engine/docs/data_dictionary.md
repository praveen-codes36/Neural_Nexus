# ExamSync V4 — Data Dictionary

- **Dataset version:** `v4` (`Exam_Hackathon_Dataset_V4.zip`)
- **Total CSV tables:** `14` (`5,633` total rows, `53` total columns)
- **Supporting documentation file:** `README.txt` (`1,427` bytes)
- **Generated profile reference:** [dataset_profile.json](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/docs/dataset_profile.json)

---

## 1. `departments.csv`
- **Purpose:** Master list of academic departments and total enrolled student counts.
- **Row count:** `8`
- **Column count:** `2`
- **Candidate primary key:** `department` (note: `student_count` is accidentally unique across the 8 V4 departments, but is a numeric aggregate and must not be used as a primary key)
- **Foreign keys:** None
- **Null counts:** `0` across all columns
- **Duplicate rows:** `0`

| Column | Pandas Dtype | Semantic Type | Nulls | Unique | Representative Values | Description |
|---|---|---|---:|---:|---|---|
| `department` | `object` | `string` | 0 | 8 | `ME`, `CSE`, `ECE`, `EE`, `CE` | Short department code (`ME`, `CSE`, `ECE`, `EE`, `CE`, `IT`, `CH`, `BT`). |
| `student_count` | `int64` | `integer` | 0 | 8 | `83`, `113`, `81`, `75`, `70` (min `42`, max `113`) | Total students in the department (sums to `600`). |

- **Observations:** `student_count` exactly matches `COUNT(*)` per `department` in `students.csv` (0 mismatches). Treat as a derived summary column when mutating student records in future phases.

---

## 2. `cohorts.csv`
- **Purpose:** Department-by-semester student cohort breakdown and cohort headcounts.
- **Row count:** `32` (`8` departments × `4` odd semesters)
- **Column count:** `3`
- **Candidate primary key:** `(department, semester)` (note: `(department, student_count)` is accidentally unique in V4, but `student_count` is a numeric aggregate and must not be relied on as a primary key)
- **Foreign keys:** `department -> departments.department`
- **Null counts:** `0` across all columns
- **Duplicate rows:** `0`

| Column | Pandas Dtype | Semantic Type | Nulls | Unique | Representative Values | Description |
|---|---|---|---:|---:|---|---|
| `department` | `object` | `string` | 0 | 8 | `ME`, `CSE`, `ECE`, `EE`, `CE` | Department code. |
| `semester` | `int64` | `integer` | 0 | 4 | `1`, `3`, `5`, `7` | Academic semester number (only odd semesters `1, 3, 5, 7` appear in V4). |
| `student_count` | `int64` | `integer` | 0 | 20 | `24`, `21`, `18`, `20`, `32` (min `9`, max `32`) | Number of students in the `(department, semester)` cohort (sums to `600`). |

- **Observations:** `student_count` exactly matches `COUNT(*)` per `(department, semester)` in `students.csv`.

---

## 3. `students.csv`
- **Purpose:** Individual student roster with cohort membership and ground-floor accessibility requirement.
- **Row count:** `600`
- **Column count:** `4`
- **Candidate primary key:** `student_id`
- **Foreign keys:** `department -> departments.department`; `(department, semester) -> cohorts.(department, semester)`
- **Null counts:** `0` across all columns
- **Duplicate rows:** `0`

| Column | Pandas Dtype | Semantic Type | Nulls | Unique | Representative Values | Description |
|---|---|---|---:|---:|---|---|
| `student_id` | `object` | `string` | 0 | 600 | `ME1-001`, `ME1-002`, `ME1-003` | Unique student identifier prefixed by department and semester. |
| `department` | `object` | `string` | 0 | 8 | `ME`, `CSE`, `ECE`, `EE`, `CE` | Student's department code. |
| `semester` | `int64` | `integer` | 0 | 4 | `1`, `3`, `5`, `7` | Student's current semester. |
| `requires_ground_floor` | `int64` | `boolean_flag` | 0 | 2 | `0`, `1` | Accessibility flag (`1` = requires accessible ground-floor room; `35` students have `1`). |

- **Observations:** Exactly `35` of `600` students (`5.83%`) require ground-floor seating.

---

## 4. `subjects.csv`
- **Purpose:** Core compulsory courses requiring examination scheduling.
- **Row count:** `161`
- **Column count:** `5`
- **Candidate primary key:** `exam_id` (note: `subject_name` is also unique across the 161 V4 placeholder rows, but is a descriptive label and must not be relied on as a primary key)
- **Foreign keys:** `department -> departments.department`; `(department, semester) -> cohorts.(department, semester)`
- **Null counts:** `0` across all columns
- **Duplicate rows:** `0`

| Column | Pandas Dtype | Semantic Type | Nulls | Unique | Representative Values | Description |
|---|---|---|---:|---:|---|---|
| `exam_id` | `object` | `string` | 0 | 161 | `ME101`, `ME102`, `ME103`, `ME104`, `ME105` | Unique exam/course identifier. |
| `department` | `object` | `string` | 0 | 8 | `ME`, `CSE`, `ECE`, `EE`, `CE` | Owning department code. |
| `semester` | `int64` | `integer` | 0 | 4 | `1`, `3`, `5`, `7` | Target semester of the compulsory course. |
| `subject_name` | `object` | `string` | 0 | 161 | `ME Semester 1 Core Course 1`, ... | Placeholder descriptive course name (`README.txt` confirms placeholder naming). |
| `duration_minutes` | `int64` | `integer` | 0 | 1 | `180` | Exam duration in minutes (constant `180` across all `161` V4 courses). |

- **Observations:** Each `(department, semester)` cohort has between `4` and `6` compulsory courses (`161` total across `32` cohorts). All courses share `180` minutes duration (matching the 3-hour slot length `09:00–12:00` and `14:00–17:00`).

---

## 5. `registrations.csv`
- **Purpose:** Student-to-exam enrollment mapping defining every exam sitting that must be scheduled.
- **Row count:** `3,016`
- **Column count:** `2`
- **Candidate primary key:** `(student_id, exam_id)` (neither `student_id` nor `exam_id` is unique alone)
- **Foreign keys:** `student_id -> students.student_id`; `exam_id -> subjects.exam_id`
- **Null counts:** `0` across all columns
- **Duplicate rows:** `0`

| Column | Pandas Dtype | Semantic Type | Nulls | Unique | Representative Values | Description |
|---|---|---|---:|---:|---|---|
| `student_id` | `object` | `string` | 0 | 600 | `ME1-001`, `ME1-002`, `ME1-003` | Registered student ID. |
| `exam_id` | `object` | `string` | 0 | 161 | `ME101`, `ME102`, `ME103` | Registered exam ID. |

- **Observations:** Covers `100%` of students (`600/600`) and `100%` of subjects (`161/161`), with `4` to `6` registrations per student. In V4, `registrations.csv` equals the exact Cartesian product of `students` and `subjects` matched on `(department, semester)` (`0` cross-department/cross-semester electives or backlogs).

---

## 6. `personnel.csv`
- **Purpose:** Faculty members and Teaching Assistants available for invigilation, sick-room, and reserve duties.
- **Row count:** `63` (`40` faculty + `23` teaching assistants)
- **Column count:** `6`
- **Candidate primary key:** `person_id`
- **Foreign keys:** `department -> departments.department`
- **Null counts:** `23` nulls in `regular_quota` (`36.5079%`); `0` in all other columns
- **Duplicate rows:** `0`

| Column | Pandas Dtype | Semantic Type | Nulls | Unique | Representative Values | Description |
|---|---|---|---:|---:|---|---|
| `person_id` | `object` | `string` | 0 | 63 | `F001`..`F040`, `TA01`..`TA23` | Unique personnel identifier (`F*` = faculty, `TA*` = teaching assistant). |
| `designation` | `object` | `string` | 0 | 4 | `Professor`, `Associate Professor`, `Assistant Professor`, `Teaching Assistant` | Academic/invigilation role (`12` Prof, `16` Assoc Prof, `12` Asst Prof, `23` TA). |
| `department` | `object` | `string` | 0 | 8 | `IT`, `EE`, `ECE`, `CSE`, `CH` | Affiliated department code. |
| `requires_ground_floor` | `int64` | `boolean_flag` | 0 | 2 | `0`, `1` | Accessibility flag (`5` total: `F015`, `F035`, `TA14`, `TA17`, `TA21`). |
| `regular_quota` | `float64` | `integer_with_nulls` | 23 | 3 | `1.0`, `3.0`, `4.0` | Mandatory regular duty quota for faculty (`1`, `3`, `4`); intentionally blank for all `23` TAs. |
| `reserve_quota` | `int64` | `integer` | 0 | 3 | `0`, `1`, `2` | Mandatory reserve duty quota (`0` for Professors/TAs, `1` for Assoc Prof, `2` for Asst Prof). |

- **Observations:**
  - `regular_quota` is coerced to `float64` by pandas due to `23` intentional `NaN` values on `Teaching Assistant` rows (`README.txt`: *"TA quotas blank intentionally; workload difference <=1"*).
  - Total faculty `regular_quota` sum = `108`; total `reserve_quota` sum = `40`.

---

## 7. `personnel_availability.csv`
- **Purpose:** Authoritative slot-by-slot availability matrix for all personnel across the configured exam slots.
- **Row count:** `1,260` (`63` personnel × `20` slots)
- **Column count:** `3`
- **Candidate primary key:** `(person_id, slot_id)` (`person_id` and `slot_id` are not individually unique)
- **Foreign keys:** `person_id -> personnel.person_id`; `slot_id -> slots.slot_id`
- **Null counts:** `0` across all columns
- **Duplicate rows:** `0`

| Column | Pandas Dtype | Semantic Type | Nulls | Unique | Representative Values | Description |
|---|---|---|---:|---:|---|---|
| `person_id` | `object` | `string` | 0 | 63 | `F001`..`TA23` | Personnel ID. |
| `slot_id` | `object` | `string` | 0 | 20 | `T01`..`T20` | Exam slot ID. |
| `available` | `int64` | `boolean_flag` | 0 | 2 | `1`, `0` | `1` if available for duty in the slot (`1,122` rows), `0` if unavailable (`138` rows). |

- **Observations:** Complete `63 × 20` matrix and the **authoritative** personnel availability source for the supplied examination window. Its `138` unavailable `(person_id, slot_id)` pairs independently match `personnel_unavailability.csv` with `100%` precision (`0` discrepancies).

---

## 8. `personnel_unavailability.csv`
- **Purpose:** Date-range and session-scope unavailability declarations for personnel (used as an independent consistency check against `personnel_availability.csv` for the supplied window).
- **Row count:** `46` (covering `42` distinct `person_id` values)
- **Column count:** `4`
- **Candidate primary key:** `(person_id, start_date, end_date, scope)` *(natural composite key; `(person_id, end_date)` is only accidentally unique in V4 and must not be used as a primary key)*
- **Foreign keys:** `person_id -> personnel.person_id` (dates `start_date`, `end_date` fall within `exam_days.date`)
- **Null counts:** `0` across all columns
- **Duplicate rows:** `0`

| Column | Pandas Dtype | Semantic Type | Nulls | Unique | Representative Values | Description |
|---|---|---|---:|---:|---|---|
| `person_id` | `object` | `string` | 0 | 42 | `F003`, `F004`, `F006`, `F007`, `F008` | Personnel ID (`21` personnel have no unavailability rows). |
| `start_date` | `object` | `date` | 0 | 12 | `2027-01-22`, `2027-01-16`, ... | Inclusive start date (`YYYY-MM-DD`, min `2027-01-11`). |
| `end_date` | `object` | `date` | 0 | 13 | `2027-01-22`, `2027-01-17`, ... | Inclusive end date (`YYYY-MM-DD`, max `2027-01-24`). |
| `scope` | `object` | `string` | 0 | 2 | `full_day`, `afternoon` | Session scope (`43` `full_day`, `3` `afternoon`; `morning` is supported by policy/README but absent in V4 rows). |

- **Observations:**
  - `4` personnel (`F006`, `TA08`, `TA19`, `TA23`) have `2` rows each.
  - `TA08` and `TA19` contain strictly nested/overlapping intervals (e.g., `TA08`: `2027-01-20..24` and `2027-01-22..23`).
  - Several entries lie partially or wholly on inactive weekend days (`2027-01-16`, `2027-01-17`, `2027-01-23`, `2027-01-24`).

---

## 9. `rooms.csv`
- **Purpose:** Classroom and sick-room physical inventory, layout dimensions, accessibility, and TA staffing requirement.
- **Row count:** `7` (`6` regular classrooms + `1` sick room)
- **Column count:** `9`
- **Candidate primary key:** `room_id` (note: `exam_capacity` and `(rows, columns)` are accidentally unique across these 7 V4 rooms, but are physical attributes and must not be used as primary keys)
- **Foreign keys:** None
- **Null counts:** `0` across all columns
- **Duplicate rows:** `0`

| Column | Pandas Dtype | Semantic Type | Nulls | Unique | Representative Values | Description |
|---|---|---|---:|---:|---|---|
| `room_id` | `object` | `string` | 0 | 7 | `R101`, `R102`, `R103`, `R201`, `R202`, `R301`, `SICK` | Unique room identifier. |
| `building` | `object` | `string` | 0 | 1 | `Academic A` | Building name (all rooms are in `Academic A`). |
| `floor` | `int64` | `integer` | 0 | 3 | `0`, `1`, `2` | Floor index (`0` = ground floor). |
| `exam_capacity` | `int64` | `integer` | 0 | 7 | `24`, `36`, `60`, `30`, `40`, `48`, `12` | Maximum seating capacity (`238` across 6 regular rooms; `12` in `SICK`). |
| `rows` | `int64` | `integer` | 0 | 4 | `4`, `6`, `5`, `3` | Seat grid row count. |
| `columns` | `int64` | `integer` | 0 | 4 | `6`, `10`, `8`, `4` | Seat grid column count. |
| `accessible` | `int64` | `boolean_flag` | 0 | 2 | `1`, `0` | Ground-floor accessibility flag (`1` for `R101`, `R102`, `R103`, `SICK`, all on `floor=0`). |
| `room_type` | `object` | `string` | 0 | 2 | `regular`, `sick` | Room role (`6` `regular`, `1` `sick`). |
| `required_tas` | `int64` | `integer` | 0 | 3 | `2`, `3`, `0` | Precomputed TA count (`ceil(exam_capacity / 20)` for regular rooms; `0` for `SICK`). |

- **Observations:** `exam_capacity == rows * columns` for every room, and matches the seat count in `seats.csv`. `required_tas` is policy-dependent (`ta_students_per_assistant=20`, `ta_per_sick_room=0`) and should be recomputed from active policy in later phases when policy changes.

---

## 10. `seats.csv`
- **Purpose:** Individual seat coordinates within each room's rectangular grid.
- **Row count:** `250` (`238` regular seats + `12` sick-room seats)
- **Column count:** `4`
- **Candidate primary key:** `(room_id, seat_id)` (alternatively `(room_id, row, column)`)
- **Foreign keys:** `room_id -> rooms.room_id`
- **Null counts:** `0` across all columns
- **Duplicate rows:** `0`

| Column | Pandas Dtype | Semantic Type | Nulls | Unique | Representative Values | Description |
|---|---|---|---:|---:|---|---|
| `room_id` | `object` | `string` | 0 | 7 | `R101`, `R102`, `R103`, `R201` | Room identifier. |
| `seat_id` | `object` | `string` | 0 | 60 | `1-1`, `1-2`, `1-3`, `1-4`, `1-5` | Room-local seat identifier (`row-column`). **NOT globally unique.** |
| `row` | `int64` | `integer` | 0 | 6 | `1`..`6` | 1-indexed row coordinate within the room. |
| `column` | `int64` | `integer` | 0 | 10 | `1`..`10` | 1-indexed column coordinate within the room. |

- **Observations:** `seat_id` only has `60` unique values across `250` rows and must always be qualified by `room_id`. Every room has seats covering `1..rows` × `1..columns` with no gaps.

---

## 11. `room_availability.csv`
- **Purpose:** Slot-by-slot availability matrix for every room across all exam slots.
- **Row count:** `140` (`7` rooms × `20` slots)
- **Column count:** `3`
- **Candidate primary key:** `(room_id, slot_id)` (`room_id` and `slot_id` are not individually unique)
- **Foreign keys:** `room_id -> rooms.room_id`; `slot_id -> slots.slot_id`
- **Null counts:** `0` across all columns
- **Duplicate rows:** `0`

| Column | Pandas Dtype | Semantic Type | Nulls | Unique | Representative Values | Description |
|---|---|---|---:|---:|---|---|
| `room_id` | `object` | `string` | 0 | 7 | `R101`..`SICK` | Room identifier. |
| `slot_id` | `object` | `string` | 0 | 20 | `T01`..`T20` | Slot identifier. |
| `available` | `int64` | `boolean_flag` | 0 | 2 | `1`, `0` | `1` if available (`133` rows), `0` if unavailable (`7` rows). |

- **Observations:** `SICK` is available (`1`) across all `20` slots (`20/20`). Regular rooms have `7` unavailable `(room_id, slot_id)` pairs (`113/120` regular room-slots available).

---

## 12. `exam_days.csv`
- **Purpose:** Calendar window definition marking which dates are active examination days.
- **Row count:** `14` (`2027-01-11` through `2027-01-24`)
- **Column count:** `2`
- **Candidate primary key:** `date`
- **Foreign keys:** None
- **Null counts:** `0` across all columns
- **Duplicate rows:** `0`

| Column | Pandas Dtype | Semantic Type | Nulls | Unique | Representative Values | Description |
|---|---|---|---:|---:|---|---|
| `date` | `object` | `date` | 0 | 14 | `2027-01-11`..`2027-01-15` | Calendar date (`YYYY-MM-DD`). |
| `is_exam_day` | `int64` | `boolean_flag` | 0 | 2 | `1`, `0` | `1` for active Mon–Fri exam days (`10` days), `0` for weekend non-exam days (`4` days: Jan 16, 17, 23, 24). |

- **Observations:** Exactly matches `policy.csv` (`exam_start_date=2027-01-11`, `exam_calendar_days=14`, `allowed_weekdays=Monday-Friday`).

---

## 13. `slots.csv`
- **Purpose:** Discrete examination session slots mapped to active exam dates and start/end times.
- **Row count:** `20` (`10` active exam days × `2` slots/day)
- **Column count:** `4`
- **Candidate primary key:** `slot_id` (also `(date, start_time)` and `(date, end_time)`)
- **Foreign keys:** `date -> exam_days.date`
- **Null counts:** `0` across all columns
- **Duplicate rows:** `0`

| Column | Pandas Dtype | Semantic Type | Nulls | Unique | Representative Values | Description |
|---|---|---|---:|---:|---|---|
| `slot_id` | `object` | `string` | 0 | 20 | `T01`..`T20` | Unique chronological slot ID. |
| `date` | `object` | `date` | 0 | 10 | `2027-01-11`..`2027-01-22` | Exam date (`YYYY-MM-DD`). |
| `start_time` | `object` | `time` | 0 | 2 | `09:00`, `14:00` | Slot start time (`HH:MM`). |
| `end_time` | `object` | `time` | 0 | 2 | `12:00`, `17:00` | Slot end time (`HH:MM`). |

- **Observations:** `slots.date` covers all `10` dates with `is_exam_day == 1` and `0` dates with `is_exam_day == 0`. Morning slots run `09:00–12:00` (`180` min) and afternoon slots run `14:00–17:00` (`180` min).

---

## 14. `policy.csv`
- **Purpose:** Institutional scheduling, seating, staffing, and accessibility configuration parameters.
- **Row count:** `16`
- **Column count:** `2`
- **Candidate primary key:** `parameter`
- **Foreign keys:** None
- **Null counts:** `0` across all columns
- **Duplicate rows:** `0`

| Column | Pandas Dtype | Semantic Type | Nulls | Unique | Representative Values | Description |
|---|---|---|---:|---:|---|---|
| `parameter` | `object` | `string` | 0 | 16 | `exam_start_date`, `exam_calendar_days`, `allowed_weekdays`, `slots_per_day`, `faculty_per_regular_room` | Configuration parameter name. |
| `value` | `object` | `string` | 0 | 10 | `2027-01-11`, `14`, `Monday-Friday`, `2`, `1` | Parameter value stored as string (contains dates, integers, and string tokens). |

- **Observations:** All `16` parameter-value pairs are non-null and uniquely keyed by `parameter`. Values require typed parsing in later phases (`int`, `date`, `str`).
