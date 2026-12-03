# ExamSync Phase 2 — Preprocessing and Normalization Report

## 1. Phase 2 Architecture

Phase 2 extends the existing `engine/data/` package while reusing Phase 1's discovery, loading, and foreign-key inspection utilities (`engine/data/loader.py`, `engine/data/inspection.py`) without duplicating functionality or altering raw data:

- [loader.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/data/loader.py): Existing Phase 1 CSV discovery and loading (`discover_dataset_files()`, `load_csv()`, `load_all_csvs()`).
- [inspection.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/data/inspection.py): Existing Phase 1 schema, key, and foreign-key inspection (`inspect_foreign_keys()`).
- [normalization.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/data/normalization.py): Schema-aware deterministic column normalization (identifiers, integers, nullable `Int64`, strict booleans, `datetime.date`, `datetime.time`, trimmed strings).
- [policy.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/data/policy.py): Typed policy parser (`load_policy()`, `PolicyConfig`, `PolicyParameter`) supporting `int`, `float`, `bool`, `date`, `time`, `list`, and `str`.
- [validators.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/data/validators.py): Cross-table structural, referential, cohort, availability, date/time, seat-identity, unavailability-consistency, and derived-aggregate validators.
- [mappings.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/data/mappings.py): Optimization-ready dictionary and set lookup builder (`build_optimization_mappings()`, `OptimizationMappings`).
- [preprocessing.py](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/data/preprocessing.py): End-to-end orchestration (`load_raw_dataset()`, `preprocess_dataset()`, `export_processed_artifacts()`, `ProcessedDataset`).

---

## 2. Loading Workflow

1. `load_raw_dataset(dataset_dir)` calls `discover_dataset_files(dataset_dir, extensions=(".csv",), expected_files=...)` to verify all `14` required CSV tables exist.
2. Each table is read via `load_csv(path, dtype=get_table_read_dtypes(table_name))`, passing explicit `string` dtypes for identifier columns (`student_id`, `department`, `exam_id`, `person_id`, `room_id`, `seat_id`, `slot_id`, plus `policy.parameter` and `policy.value`) so numeric-looking IDs or leading zeros are never coerced to integers.
3. Missing directories, missing required tables, or malformed CSVs raise `DatasetFileNotFoundError` or `MalformedCSVError` without silently skipping files or mutating raw inputs.

---

## 3. Normalization Rules

| Category | Columns Normalized | Target Type | Validation Behavior |
|---|---|---|---|
| **Identifiers** | `student_id`, `department`, `exam_id`, `person_id`, `room_id`, `seat_id`, `slot_id` | `string` | Trimmed whitespace, case preserved, nulls/empty rejected (`DataNormalizationError`). |
| **Non-null integers** | `semester`, `student_count`, `duration_minutes`, `exam_capacity`, `rows`, `columns`, `row`, `column`, `floor`, `reserve_quota`, `required_tas` | `int64` | Rejects booleans, fractional values (e.g. `3.5`), malformed strings, and nulls. |
| **Nullable integers** | `personnel.regular_quota` | `Int64` | Preserves `<NA>` without coercing to `0` or dropping rows; validates non-null entries as integers. |
| **Booleans** | `students.requires_ground_floor`, `personnel.requires_ground_floor`, `rooms.accessible`, `exam_days.is_exam_day`, `personnel_availability.available`, `room_availability.available` | `bool` | Accepts `{0, 1, True, False, "0", "1", "true", "false", "yes", "no"}`; rejects nulls and invalid tokens. |
| **Dates** | `exam_days.date`, `slots.date`, `personnel_unavailability.start_date`, `personnel_unavailability.end_date` | `datetime.date` (`object`) | Strict ISO `YYYY-MM-DD` validation (`datetime.date.fromisoformat`). |
| **Times** | `slots.start_time`, `slots.end_time` | `datetime.time` (`object`) | Strict `HH:MM[:SS]` validation (`datetime.time.fromisoformat`). |
| **Strings** | `subjects.subject_name`, `personnel.designation`, `personnel_unavailability.scope`, `rooms.building`, `rooms.room_type`, `policy.parameter`, `policy.value` | `string` | Leading/trailing whitespace trimmed, spelling/case preserved, empty strings rejected. |

Row counts before and after normalization are verified equal across all `14` tables (`5,633` rows total).

---

## 4. Nullable Quota Handling

- In `personnel.csv`, all `23` `Teaching Assistant` rows intentionally leave `regular_quota` blank (while all `40` faculty rows specify `1`, `3`, or `4`).
- `normalize_integer_series(..., nullable=True)` converts `personnel.regular_quota` to pandas nullable `Int64`, preserving all `23` `<NA>` values.
- `personnel_quotas` validation verifies that `0` non-TA faculty rows have null `regular_quota` and surfaces the `23` preserved TA nulls as an informational warning (`WARNING`).
- `OptimizationMappings.personnel_regular_quota` stores `None` for TAs and `int` for faculty.

---

## 5. Policy Parsing

`load_policy()` parses all `16` rows of `policy.csv` into `PolicyConfig` containing `PolicyParameter(name, raw_value, value, value_type)` records:

- Supports `int`, `float`, `bool`, `date`, `time`, `list` (comma-separated), and `str`.
- Preserves original parameter name, raw string value, typed parsed value, and parsed type name.
- Raises `PolicyParseError` on missing required parameters, duplicate parameter names, null/empty keys or values, unsupported types, or invalid numeric/date/time values.
- No V4 values are hardcoded into scheduling/validation logic; all rules read from `PolicyConfig`.

---

## 6. Validation Rules

`validate_dataset()` runs `11` structured checks recorded in [validation_report.json](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/docs/validation_report.json):

1. `required_columns`: All `14` required tables and expected columns present.
2. `primary_keys`: Non-null uniqueness for all `14` primary keys (including composite keys `(department, semester)`, `(student_id, exam_id)`, `(person_id, slot_id)`, `(person_id, start_date, end_date, scope)`, `(room_id, seat_id)`, `(room_id, slot_id)`).
3. `foreign_keys`: All `15` documented single-column and composite foreign keys checked via `inspect_foreign_keys()`.
4. `registrations` (includes `cohort_consistency`): Every `(student_id, exam_id)` pair is unique, resolves to valid student/subject records, and matches `(student.department, student.semester) == (subject.department, subject.semester)` (`0` mismatches across `3,016` registrations).
5. `availability`: Authoritative `personnel_availability` (`1,260` rows) and `room_availability` (`140` rows) reference valid entities/slots with valid boolean flags.
6. `date_ranges`: `slots.date` never falls on inactive (`is_exam_day == False`) dates, `start_time < end_time`, `start_date <= end_date`, supported scopes (`full_day`, `morning`, `afternoon`), and overlapping/nested intervals are detected.
7. `seat_identity`: Composite `(room_id, seat_id)` and `(room_id, row, column)` uniqueness, coordinate bounds `1..rows` × `1..columns`, and exact room capacity match (`250` seats total).
8. `policy`: Required parameters, numeric bounds (`> 0` or `>= 0`), `min_reserve <= max_reserve`, calendar alignment (`exam_start_date`, `exam_calendar_days`), and `reserve_base` room existence.
9. `unavailability_consistency`: Independent slot-expansion consistency check (see Section 7).
10. `derived_aggregates`: Independent recalculation checks (see Section 8).
11. `personnel_quotas`: Non-TA faculty completeness and intentional TA null preservation (`108` regular duties, `40` reserve duties).

---

## 7. Unavailability Consistency Verification

`verify_unavailability_consistency()` expands every `personnel_unavailability` row across inclusive `[start_date, end_date]` against `slots.csv`:
- `full_day`: all slots on matching dates.
- `morning`: slots with `start_time < 12:00`.
- `afternoon`: slots with `start_time >= 12:00`.
- Dates without slots (weekends) are ignored; overlapping/nested intervals combine via union semantics.
- On V4: `expected_unavailable_count = 138`, `actual_unavailable_count = 138`, `mismatch_count = 0` (`is_consistent = true`).
- `personnel_availability.csv` remains the **authoritative** matrix for the supplied examination window and is never overwritten.

---

## 8. Derived Aggregate Checks

`validate_derived_aggregates()` independently verifies without mutating source columns:
- **Department `student_count`:** `8/8` departments match `students.csv` counts (`0` discrepancies).
- **Cohort `student_count`:** `32/32` cohorts match `students.csv` counts (`0` discrepancies).
- **Room `required_tas`:** `7/7` rooms match `ceil(exam_capacity / 20)` (`regular`) and `0` (`sick`) (`0` discrepancies).
- **Room `accessible`:** `7/7` rooms match `floor == ground_floor_number (0)` (`0` discrepancies).

---

## 9. Optimization-Ready Mappings

`build_optimization_mappings()` produces indexed dictionaries/sets (`OptimizationMappings`):
- **Student/Exam:** `student_to_exams` (`600`), `exam_to_students` (`161`), `exam_to_departments` (`161`), `exam_to_semesters` (`161`).
- **Personnel:** `personnel_by_id` (`63`), `personnel_by_designation` (`4` designations), `personnel_availability_map` (`1,260`), `personnel_regular_quota` (`63`, `None` for TAs), `personnel_reserve_quota` (`63`).
- **Rooms/Seats:** `rooms_by_id` (`7`), `room_seats` (`250` seats grouped across `7` rooms ordered by `(row, column, seat_id)`), `room_availability_map` (`140`), `room_accessibility` (`7`), `room_capacity` (`7`).
- **Calendar:** `slots_by_id` (`20`), `slots_by_date` (`10` dates), `exam_days` (`10` active dates), `calendar_days` (`14` total calendar days).

---

## 10. Generated Artifacts

Generated inside `engine/data/processed/` (excluded from Git via `.gitignore`) and `engine/docs/`:
- `engine/data/processed/tables/*.parquet` (`14` normalized Parquet tables preserving `string`, `int64`, `Int64`, `bool`, `datetime.date`, and `datetime.time` types)
- `engine/data/processed/policy.json`
- `engine/data/processed/validation_report.json`
- `engine/data/processed/metadata.json`
- [validation_report.json](file:///c:/Users/ADYA%20TRIPATHI/OneDrive/Desktop/Neural_Nexus/engine/docs/validation_report.json)

---

## 11. Errors and Warnings (V4 Run Summary)

- **Checks:** `11` total, `11` passed, `0` failed (`0` errors, `4` warnings).
- **Warnings:**
  1. `date_ranges`: `2` overlapping/nested unavailability interval pairs (`TA08`, `TA19`); union semantics applied.
  2. `date_ranges`: `5` unavailability rows span only inactive weekend dates (`2027-01-16`, `2027-01-17`).
  3. `seat_identity`: `190` seat rows share `seat_id` labels across different rooms (expected; always key seats by `(room_id, seat_id)`).
  4. `personnel_quotas`: `23` intentional null `regular_quota` values preserved on `Teaching Assistant` rows.

---

## 12. Known Limitations

- Phase 2 validates data structure, consistency, and derived columns, but does not assess optimization feasibility (e.g., whether `108` regular faculty duties suffice for room activation across `161` courses, which belongs to Phase 3+ constraint modeling and solving).
- `rooms.required_tas` in `rooms.csv` reflects the V4 `policy.csv` defaults; if future runs alter `ta_students_per_assistant` without updating `rooms.csv`, `validate_derived_aggregates()` will flag the mismatch so the coordinator/downstream phase computes TA demand directly from policy.

---

## 13. Instructions to Execute Preprocessing

```powershell
python -c "from pathlib import Path; from engine.data.preprocessing import preprocess_dataset; res = preprocess_dataset(Path('engine/data/raw/v4'), output_dir=Path('engine/data/processed'), docs_dir=Path('engine/docs')); print(res.metadata['validation_summary'])"
```
