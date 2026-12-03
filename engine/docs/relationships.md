# ExamSync V4 — Entity Relationships

All relationships below were empirically verified against the extracted V4 CSV files using `engine/data/inspection.py` (`inspect_foreign_keys`) and cross-table integrity checks.

---

## 1. Entities & Primary Keys

| Entity (Table) | Rows | Confirmed Natural / Primary Key | Accidentally Unique Columns in V4 (Not PKs) | Non-Unique `*_id` Columns |
|---|---:|---|---|---|
| `departments` | 8 | `department` | `student_count` | — |
| `cohorts` | 32 | `(department, semester)` | `(department, student_count)` | — |
| `students` | 600 | `student_id` | — | — |
| `subjects` | 161 | `exam_id` | `subject_name` | — |
| `registrations` | 3,016 | `(student_id, exam_id)` | — | `student_id`, `exam_id` |
| `personnel` | 63 | `person_id` | — | — |
| `personnel_availability` | 1,260 | `(person_id, slot_id)` | — | `person_id`, `slot_id` |
| `personnel_unavailability` | 46 | `(person_id, start_date, end_date, scope)` *(natural key)* | `(person_id, end_date)` | `person_id` |
| `rooms` | 7 | `room_id` | `exam_capacity`, `(rows, columns)` | — |
| `seats` | 250 | `(room_id, seat_id)` *(or `(room_id, row, column)`)* | — | `room_id`, `seat_id` |
| `room_availability` | 140 | `(room_id, slot_id)` | — | `room_id`, `slot_id` |
| `exam_days` | 14 | `date` | — | — |
| `slots` | 20 | `slot_id` *(natural alt: `(date, start_time)`)* | — | — |
| `policy` | 16 | `parameter` | — | — |

---

## 2. Verified Foreign Key Relationships (`15` Automated Checks — `0` Invalid References)

| Referencing Table | Referencing Column(s) | Referenced Table | Referenced Column(s) | Cardinality | Parent Coverage | Invalid Refs | Status |
|---|---|---|---|---|---:|---:|---|
| `cohorts` | `department` | `departments` | `department` | many-to-one | `8 / 8` (100%) | 0 | Confirmed |
| `students` | `department` | `departments` | `department` | many-to-one | `8 / 8` (100%) | 0 | Confirmed |
| `students` | `(department, semester)` | `cohorts` | `(department, semester)` | many-to-one | `32 / 32` (100%) | 0 | Confirmed |
| `subjects` | `department` | `departments` | `department` | many-to-one | `8 / 8` (100%) | 0 | Confirmed |
| `subjects` | `(department, semester)` | `cohorts` | `(department, semester)` | many-to-one | `32 / 32` (100%) | 0 | Confirmed |
| `registrations` | `student_id` | `students` | `student_id` | many-to-one | `600 / 600` (100%) | 0 | Confirmed |
| `registrations` | `exam_id` | `subjects` | `exam_id` | many-to-one | `161 / 161` (100%) | 0 | Confirmed |
| `personnel` | `department` | `departments` | `department` | many-to-one | `8 / 8` (100%) | 0 | Confirmed |
| `personnel_availability` | `person_id` | `personnel` | `person_id` | many-to-one | `63 / 63` (100%) | 0 | Confirmed |
| `personnel_availability` | `slot_id` | `slots` | `slot_id` | many-to-one | `20 / 20` (100%) | 0 | Confirmed |
| `personnel_unavailability` | `person_id` | `personnel` | `person_id` | many-to-one | `42 / 63` (66.67%) | 0 | Confirmed |
| `seats` | `room_id` | `rooms` | `room_id` | many-to-one | `7 / 7` (100%) | 0 | Confirmed |
| `room_availability` | `room_id` | `rooms` | `room_id` | many-to-one | `7 / 7` (100%) | 0 | Confirmed |
| `room_availability` | `slot_id` | `slots` | `slot_id` | many-to-one | `20 / 20` (100%) | 0 | Confirmed |
| `slots` | `date` | `exam_days` | `date` | many-to-one | `10 / 14` (71.43%) | 0 | Confirmed |

### Key Join Patterns
- **Student ↔ Exam (M:N via `registrations`):** Join `students.student_id = registrations.student_id` and `registrations.exam_id = subjects.exam_id`.
- **Cohort Consistency Check:** Join `registrations` → `students` and `subjects`, comparing `(students.department, students.semester)` against `(subjects.department, subjects.semester)`. Verified `0` mismatches in V4 (`3,016` rows = exact cohort × subject Cartesian product).
- **Room ↔ Seat (1:N):** Join exclusively on `rooms.room_id = seats.room_id`; identify a unique physical seat by `(room_id, seat_id)` or `(room_id, row, column)`.
- **Personnel ↔ Slot Availability (M:N via `personnel_availability`):** Join on `person_id` and `slot_id`.
- **Room ↔ Slot Availability (M:N via `room_availability`):** Join on `room_id` and `slot_id`.
- **Exam Calendar ↔ Slots (1:N):** Join `exam_days.date = slots.date` (only `is_exam_day == 1` rows appear in `slots.csv`).

---

## 3. Additional Verified & Unconfirmed / Derived Relationships

1. **`personnel_unavailability.(start_date, end_date)` → `exam_days.date` (Confirmed Date-Window Bound):**
   - All `start_date` and `end_date` values across the `46` rows exist in `exam_days.date` (`2027-01-11`..`2027-01-24`), including weekend non-exam dates (`is_exam_day = 0`).
   - `personnel_availability.csv` remains the **authoritative** slot-level matrix for the supplied examination window. `personnel_unavailability.csv` serves as an **independent consistency check** (expanding its intervals across `slots.csv` matches the `138` unavailable `(person_id, slot_id)` entries in `personnel_availability.csv` with `0` discrepancies), rather than an automatic replacement.
2. **`policy.csv` (Standalone Configuration Table):**
   - No foreign-key column links `policy.csv` to other tables, though its values govern `exam_days.csv`, `slots.csv`, `personnel.regular_quota`, `personnel.reserve_quota`, `rooms.required_tas`, and `rooms.accessible`.
3. **Derived / Denormalized Aggregates (Not True Source-of-Truth Keys):**
   - `departments.student_count` and `cohorts.student_count` are aggregates derived from `students.csv`.
   - `rooms.required_tas` is derived from `rooms.exam_capacity`, `rooms.room_type`, and `policy.csv` (`ta_students_per_assistant=20`, `ta_per_sick_room=0`).
   - `rooms.accessible` aligns `1:1` with `rooms.floor == 0` (`ground_floor_number=0`).

---

## 4. Entity-Relationship Diagram

```mermaid
erDiagram
    DEPARTMENTS ||--o{ COHORTS : "has"
    DEPARTMENTS ||--o{ STUDENTS : "enrolls"
    DEPARTMENTS ||--o{ SUBJECTS : "offers"
    DEPARTMENTS ||--o{ PERSONNEL : "employs"
    COHORTS ||--o{ STUDENTS : "groups (department, semester)"
    COHORTS ||--o{ SUBJECTS : "takes (department, semester)"
    STUDENTS ||--o{ REGISTRATIONS : "registers"
    SUBJECTS ||--o{ REGISTRATIONS : "examined_in"
    PERSONNEL ||--o{ PERSONNEL_AVAILABILITY : "has_slot_status"
    PERSONNEL ||--o{ PERSONNEL_UNAVAILABILITY : "declares_absence"
    SLOTS ||--o{ PERSONNEL_AVAILABILITY : "for_slot"
    EXAM_DAYS ||--o{ SLOTS : "schedules"
    ROOMS ||--o{ SEATS : "contains"
    ROOMS ||--o{ ROOM_AVAILABILITY : "has_slot_status"
    SLOTS ||--o{ ROOM_AVAILABILITY : "for_slot"

    DEPARTMENTS {
        string department PK
        int student_count
    }
    COHORTS {
        string department PK,FK
        int semester PK
        int student_count
    }
    STUDENTS {
        string student_id PK
        string department FK "Composite FK -> cohorts(department, semester) & FK -> departments(department)"
        int semester FK "Composite FK -> cohorts(department, semester)"
        int requires_ground_floor
    }
    SUBJECTS {
        string exam_id PK
        string department FK "Composite FK -> cohorts(department, semester) & FK -> departments(department)"
        int semester FK "Composite FK -> cohorts(department, semester)"
        string subject_name
        int duration_minutes
    }
    REGISTRATIONS {
        string student_id PK,FK
        string exam_id PK,FK
    }
    PERSONNEL {
        string person_id PK
        string designation
        string department FK
        int requires_ground_floor
        float regular_quota
        int reserve_quota
    }
    PERSONNEL_AVAILABILITY {
        string person_id PK,FK
        string slot_id PK,FK
        int available
    }
    PERSONNEL_UNAVAILABILITY {
        string person_id PK,FK "Composite natural key + FK -> personnel(person_id)"
        date start_date PK "Composite natural key"
        date end_date PK "Composite natural key"
        string scope PK "Composite natural key"
    }
    ROOMS {
        string room_id PK
        string building
        int floor
        int exam_capacity
        int rows
        int columns
        int accessible
        string room_type
        int required_tas
    }
    SEATS {
        string room_id PK,FK
        string seat_id PK
        int row
        int column
    }
    ROOM_AVAILABILITY {
        string room_id PK,FK
        string slot_id PK,FK
        int available
    }
    EXAM_DAYS {
        date date PK
        int is_exam_day
    }
    SLOTS {
        string slot_id PK
        date date FK
        time start_time
        time end_time
    }
    POLICY {
        string parameter PK
        string value
    }
```
