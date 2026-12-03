# ExamSync Phase 3 — Database Design and Persistence

## 1. Database Technology Selection

- **Selected Stack:** **SQLAlchemy 2.x ORM** (`DeclarativeBase`, `Mapped`, `mapped_column`, typed `relationship`) over **SQLite** for local development and reproducible execution, with dialect-portable column types (`String`, `Integer`, `Boolean`, `Date`, `Time`) ready for future PostgreSQL deployment.
- **Why:**
  - Python 3.12 includes `sqlite3` out of the box with zero external server/Docker setup.
  - SQLAlchemy 2.x provides strict schema declarations, composite primary/foreign key enforcement, transactional safety, and clean separation from future FastAPI routes and Pydantic schemas (`model_validate(..., from_attributes=True)`).
  - SQLite foreign-key enforcement (`PRAGMA foreign_keys=ON`) is enabled automatically via a SQLAlchemy `connect` event listener in [database.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/db/database.py).

---

## 2. Database Configuration & Session Management

Centralized in [database.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/db/database.py):

- **Environment Variable:** `DATABASE_URL` (read dynamically via `get_database_url()`).
- **Default Local SQLite URL:** `sqlite:///.../engine/data/examsync.db` (resolved via `Path(__file__)`; `*.db` is excluded from Git by [.gitignore](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/.gitignore)).
- **PostgreSQL Switch:** Set `DATABASE_URL=postgresql+psycopg://user:pass@host:5432/examsync` without changing ORM models or repository code.
- **Session Management:**
  - `create_session_factory(engine)` configures `autoflush=False`, `autocommit=False`, `expire_on_commit=False`.
  - `session_scope()` provides transactional commit/rollback for scripts and engine runs.
  - `get_db()` and `create_get_db(session_factory)` yield a session and guarantee `session.close()` for FastAPI dependency injection.

---

## 3. Relational Schema & Entity Descriptions

All `14` institutional entities are defined in [models.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/db/models.py):

| Table | ORM Class | Primary Key | Foreign Keys | Key Constraints & Nullability |
|---|---|---|---|---|
| `departments` | `Department` | `department` | — | `student_count >= 0` (verified aggregate) |
| `cohorts` | `Cohort` | `(department, semester)` | `department -> departments.department` | `semester > 0`, `student_count >= 0` |
| `students` | `Student` | `student_id` | `department -> departments.department`; `(department, semester) -> cohorts.(department, semester)` | `requires_ground_floor` NOT NULL |
| `subjects` | `Subject` | `exam_id` | `department -> departments.department`; `(department, semester) -> cohorts.(department, semester)` | `duration_minutes > 0` |
| `registrations` | `Registration` | `(student_id, exam_id)` | `student_id -> students.student_id`; `exam_id -> subjects.exam_id` | Prevents duplicate registrations |
| `personnel` | `Personnel` | `person_id` | `department -> departments.department` | `regular_quota` **nullable** (`NULL` preserved for TAs; `>= 0` when present); `reserve_quota >= 0` |
| `exam_days` | `ExamDay` | `date` | — | Stores full calendar including `is_exam_day = False` |
| `slots` | `Slot` | `slot_id` | `date -> exam_days.date` | `UNIQUE(date, start_time)`, `start_time < end_time` |
| `personnel_availability` | `PersonnelAvailability` | `(person_id, slot_id)` | `person_id -> personnel.person_id`; `slot_id -> slots.slot_id` | Authoritative availability matrix |
| `personnel_unavailability` | `PersonnelUnavailability` | `(person_id, start_date, end_date, scope)` | `person_id -> personnel.person_id` | `start_date <= end_date`, `scope IN ('full_day', 'morning', 'afternoon')` |
| `rooms` | `Room` | `room_id` | — | `exam_capacity > 0`, `rows > 0`, `columns > 0`, `required_tas >= 0` |
| `seats` | `Seat` | `(room_id, seat_id)` | `room_id -> rooms.room_id` | `UNIQUE(room_id, row, column)`, `row >= 1`, `column >= 1` (`seat_id` is room-local) |
| `room_availability` | `RoomAvailability` | `(room_id, slot_id)` | `room_id -> rooms.room_id`; `slot_id -> slots.slot_id` | Authoritative room slot availability |
| `policy` | `PolicyEntry` | `parameter` | — | Raw `parameter -> value` pairs; typed parsing via `PolicyConfig` |

All foreign keys use `ON DELETE RESTRICT` so parent records cannot be deleted while referenced by dependent records.

---

## 4. Implemented Entity-Relationship Diagram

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
    EXAM_DAYS ||--o{ SLOTS : "schedules"
    SLOTS ||--o{ PERSONNEL_AVAILABILITY : "for_slot"
    SLOTS ||--o{ ROOM_AVAILABILITY : "for_slot"
    ROOMS ||--o{ SEATS : "contains"
    ROOMS ||--o{ ROOM_AVAILABILITY : "has_slot_status"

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
        string department FK
        int semester FK
        bool requires_ground_floor
    }
    SUBJECTS {
        string exam_id PK
        string department FK
        int semester FK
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
        bool requires_ground_floor
        int regular_quota "Nullable for TAs"
        int reserve_quota
    }
    EXAM_DAYS {
        date date PK
        bool is_exam_day
    }
    SLOTS {
        string slot_id PK
        date date FK
        time start_time
        time end_time
    }
    PERSONNEL_AVAILABILITY {
        string person_id PK,FK
        string slot_id PK,FK
        bool available
    }
    PERSONNEL_UNAVAILABILITY {
        string person_id PK,FK
        date start_date PK
        date end_date PK
        string scope PK
    }
    ROOMS {
        string room_id PK
        string building
        int floor
        int exam_capacity
        int rows
        int columns
        bool accessible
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
        bool available
    }
    POLICY {
        string parameter PK
        string value
    }
```

---

## 5. Indexing Decisions

Explicit secondary indexes were added only where leading primary-key or unique indexes do not already cover the access pattern:

- `ix_students_department`, `ix_students_semester`: cohort/department filtering and ground-floor batch lookups.
- `ix_subjects_department`, `ix_subjects_semester`: department/semester exam queries.
- `ix_registrations_exam_id`: reverse lookup of students enrolled in a given `exam_id` (leading `student_id` is already covered by PK `(student_id, exam_id)`).
- `ix_personnel_designation`, `ix_personnel_department`: role-based duty roster lookups (Professor / Associate / Assistant / TA).
- `ix_personnel_availability_slot_id`: slot-wise available staff queries (leading `person_id` is already covered by PK `(person_id, slot_id)`).
- `ix_room_availability_slot_id`: slot-wise available room queries (leading `room_id` is already covered by PK `(room_id, slot_id)`).
- `ix_slots_date`: daily schedule lookups.
- *Omitted redundant indexes:* `cohorts.department`, `seats.room_id`, and `personnel_unavailability.person_id` are already leading columns of their composite primary keys.

---

## 6. Database Initialization & Phase 2 Import Flow

1. **Initialization ([init_db.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/db/init_db.py)):** `init_db()` runs `Base.metadata.create_all(bind=engine, checkfirst=True)` and verifies all `14` tables plus SQLite `PRAGMA foreign_keys=ON`. Calling `init_db()` repeatedly never deletes existing rows.
2. **Import Pipeline ([importer.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/db/importer.py)):**
   `Raw CSV` → `Phase 1 Loader` → `Phase 2 Normalization & Validation (preprocess_dataset)` → `ProcessedDataset` → `import_processed_dataset()` → `SQLite / SQL DB`.
3. **Topological Insertion & Transactions:**
   - Parent tables are inserted before child tables (`departments` → `cohorts` → `students`/`subjects` → `registrations`, `personnel` → `exam_days` → `slots` → `personnel_availability`/`personnel_unavailability`, `rooms` → `seats`/`room_availability`, `policy`).
   - All inserts run inside a single `session_scope()` transaction; any integrity error triggers an immediate rollback leaving zero partial records.
   - Row counts for every table are verified via `SELECT COUNT(*)` prior to commit.
4. **Idempotency Modes:**
   - `fail_if_exists` *(default)*: prevents accidental overwriting of existing institutional data by raising `ImportConflictError`.
   - `skip_if_unchanged`: skips with `status="skipped_unchanged"` if DB contents match `ProcessedDataset` identically, or raises `ImportConflictError` if data changed.
   - `replace`: explicitly deletes existing rows in reverse FK order and re-imports atomically within one transaction.

---

## 7. Repository Layer & Future FastAPI Compatibility

[InstitutionalRepository](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/db/repositories/institutional.py) accepts an active SQLAlchemy `Session` and exposes typed queries across all `14` tables without coupling to FastAPI or leaking SQL strings into optimization code.

### Illustrative Future FastAPI Integration (Documentation Only)

```python
from fastapi import Depends
from sqlalchemy.orm import Session

from engine.db.database import get_db
from engine.db.repositories import InstitutionalRepository

# Future FastAPI route example (not created in Phase 3):
def list_department_students(department: str, db: Session = Depends(get_db)):
    repo = InstitutionalRepository(db)
    return [student.to_dict() for student in repo.list_students(department=department)]
```

---

## 8. Usage Commands

### Initialize the database
```powershell
python -c "from engine.db import init_db; print(init_db())"
```

### Preprocess and import the V4 dataset (initial load or explicit refresh)
```powershell
python -c "from engine.db import import_dataset_from_dir; _, res = import_dataset_from_dir(mode='replace'); print(res)"
```

### Verify imported database counts and policy via repository
```powershell
python -c "from engine.db import session_scope, InstitutionalRepository;
with session_scope() as s:
    repo = InstitutionalRepository(s)
    print('Students:', len(repo.list_students()), 'Subjects:', len(repo.list_subjects()), 'Policy:', repo.get_policy_config().value('exam_start_date'))"
```

### Run all automated tests (Phase 1, Phase 2, and Phase 3)
```powershell
python -m pytest -v engine/tests/
```
