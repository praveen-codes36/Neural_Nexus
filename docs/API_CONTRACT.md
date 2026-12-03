# ExamSync API Contract (Current Backend and Frontend Usage)

Base path: `/api/v1`. Authenticated requests use `Authorization: Bearer <access_token>`.
Login/refresh also use the `examsync_refresh` HttpOnly cookie. JSON endpoints return the standard
backend error envelope on failure; list endpoints return `{items,total,page,page_size}`. `204`
responses have no JSON body.

This document records the actual contract in the repository, including known frontend requests
that do not currently resolve to a backend route. It is not a declaration that all features are
integrated.

## Frontend-used endpoints

| Frontend method/path | Authentication / permission | Request | Actual backend contract / status |
|---|---|---|---|
| `POST /auth/login` | Public, rate-limited | `{email,password}` | `TokenResponse`; sets refresh cookie. Working. |
| `POST /auth/refresh` | Refresh cookie or token | Optional `{refresh_token}` | `TokenResponse`; rotates cookie. Working. |
| `GET /auth/me` | Bearer token | None | `UserSummary`. Working. |
| `POST /auth/logout` | Bearer token | Optional refresh token/revoke-all flag | `204`; clears refresh cookie. Working. |
| `GET /health` | Public | None | Health response. Working. |
| `GET /dashboard/stats` | Bearer; `stats:read`; global scope or DEPT_COORDINATOR scope | Optional `semester_id` | Typed database-backed counts, schedule status, latest-run status, validation summary, and allocation utilization. Current counts use actual database records. |
| `GET /departments` | Bearer; `departments:read` | `page`, `page_size`, `search`, `is_active` | Paginated `DepartmentResponse`. Frontend expects string IDs and extra UI fields; adapter mapping is incomplete. |
| `POST /departments` | Bearer; `departments:manage` | Backend requires `{code,name}` | `DepartmentResponse`; UI object has extra fields and string ID. |
| `PATCH /departments/{department_id}` | Bearer; `departments:manage` | `{name?,is_active?,version}` | `DepartmentResponse`. |
| `DELETE /departments/{id}` | — | — | No backend route. Frontend request method expects a JSON result. |
| `GET /semesters` | Bearer; `academics:read` | `page`, `page_size`, `search`, `is_active` | Paginated `SemesterResponse`; frontend filters by UI fields not all accepted by backend. |
| `POST /semesters` | Bearer; `academics:manage` | `{code,name,start_date,end_date}` | `SemesterResponse`; UI carries additional fields. |
| `PATCH /semesters/{semester_id}` | Bearer; `academics:manage` | `{name?,start_date?,end_date?,is_active?,version}` | `SemesterResponse`. Frontend adapter update is absent. |
| `GET /students` | Bearer; `academics:read` | Pagination plus `semester_id`, `department_id`, `search`, `is_active` | Paginated `StudentResponse`; sensitive attributes are permission-masked. Frontend does not call it. |
| `POST /students` | Bearer; `academics:manage` | Backend `StudentCreate` | `StudentResponse`; frontend UI shape differs. |
| `PATCH /students/{id}` | Bearer; `academics:manage` | Backend `StudentUpdate` including optimistic `version` | `StudentResponse`. |
| `DELETE /students/{id}` | Bearer; `academics:manage` | None | `204`; frontend expects `{deleted,id}`. |
| `GET/POST/PATCH/DELETE /courses...` | Bearer; `academics:read/manage` | Backend `Course*` schemas | Existing GET/POST/PATCH/DELETE; frontend fields differ, deletes return `204`. |
| `GET/POST /registrations` | Bearer; `academics:read/manage` | Backend `RegistrationCreate` | Paginated GET / typed POST. Frontend verification and delete routes are missing on backend. |
| `GET/POST/PATCH/DELETE /rooms...` | Bearer; `resources:read/manage` | Backend `Room*` schemas | CRUD exists. Room list lacks layout-seat data. Delete returns `204`. |
| `GET/PUT /rooms/{id}/layout` | Bearer; `resources:read/manage` | PUT `{rows,columns,seats}` | GET returns `configured:false` and no synthetic coordinates for legacy rooms. PUT requires one unique record per grid cell; updates usable capacity. The solver and validator use configured usable/accessibility coordinates, while new versions snapshot their layouts. Infrastructure UI loads and saves layouts in Live API mode. |
| `GET/POST/PATCH /faculty...` | Bearer; `resources:read/manage` | Backend `Faculty*` schemas | Routes exist; frontend expects UI names/email/availability fields that do not map directly. |
| `GET/POST/PATCH /tas...` | Bearer; `resources:read/manage` | Backend `TA*` schemas | Backend path is `/tas`; frontend update path is `/teaching-assistants/{id}`. |
| `GET/POST/PATCH /exam-days`, `/exam-slots` | Bearer; `resources:read/manage` | Backend exam-day/slot schemas | Routes exist; frontend calendar UI uses examination IDs and richer fields instead. |
| `GET/POST /availability` | Bearer; `availability:submit` or review permission | Backend `AvailabilityCreate` | Own request submission supported; list is scoped by service. Frontend not wired. |
| `GET/PUT /policies/{semester_id}` | Bearer; `policies:read/write` | `PolicyConfig*` with optimistic version | Backend contract. Frontend policy editor still uses the incompatible `/policies/active`, `/policies/draft`, `/policies/publish`, and `/examinations/{id}/calendar` routes. |
| `GET /policies/{semester_id}/revisions` | Bearer; `policies:read` | None | Snapshot-based revision list. Frontend still expects `/policies/versions`. |
| `POST /imports/{entity_type}` | Bearer; `imports:write` | Multipart field `file` containing CSV/XLSX | Returns `ImportJobResponse`. The frontend wizard submits backend-compatible CSV and displays the persisted job result for students, courses, and registrations; departments, faculty, and rooms are not available in its Live API import flow. |
| `GET /imports/{job_id}` | Bearer; `imports:write` | None | `ImportJobResponse`; global-scope roles can read all jobs, other callers only jobs they uploaded. |
| `GET /exports/{entity_type}?format=csv` | Bearer; `exports:read` | Query format | Binary response with attachment headers. |
| `GET /audit/logs` | Bearer; `audit:read` | Filters and pagination | Paginated `AuditLogResponse`. |
| `POST /scheduling/jobs` | Bearer; `schedules:run` | `{semesterId,randomSeed}` | `202 {jobId,initialStatus}`. Run records are persisted before dispatch to Celery/Redis; test mode executes synchronously. A dispatch failure returns `503` while leaving the persisted run recoverable by the periodic dispatcher. |
| `GET /scheduling/jobs/{job_id}` | Bearer; `schedules:read` | None | `SolverStatusSnapshot`; global roles or department coordinators covering every department in the semester. Student/faculty/TA roles use owner-bound portal APIs. |
| `GET /scheduling/jobs/{job_id}/result` | Bearer; `schedules:read` | None | Serialized schedule result with the same fail-closed semester scope restriction; includes `scheduleVersionId` and `scheduleVersionStatus` for downstream validation and publishing. |
| `POST /scheduling/jobs/{id}/cancel` | Bearer; `schedules:run` | None | Cancellation snapshot. |
| `POST /scheduling/jobs/{id}/events-ticket` then `GET /scheduling/jobs/{id}/events?ticket=...` | Ticketed SSE after authenticated ticket request | Single-use ticket | SSE stream reads persisted run state. |
| `POST /schedule-versions/{id}/validate` | Bearer; `schedules:validate` | None | Independently validates and persists a validation attempt and latest version summary. |
| `GET /schedule-versions/{id}/validation` | Bearer; `schedules:read` | None | Latest persisted validation report, with legacy version-report fallback. |
| `GET /schedule-versions/{id}/validations` | Bearer; `schedules:read` | `page`, `page_size` | Paginated validation attempts, newest first. |
| `POST /schedule-versions/{id}/publish` | Bearer; `schedules:publish` | None | Revalidates, persists that attempt, gates publishing on its validity, locks, and archives the previous version. The timetable page calls this for a version generated in the current frontend session. |
| `PATCH /examinations/{id}/status` | Frontend helper | `{status}` | **No backend route.** |
| `POST /examinations/{id}/validate` | Legacy frontend helper | None | **No backend route.** The validation page now uses `/schedule-versions/{version_id}/validate`. |
| `GET /examinations/{id}/validations` | Legacy frontend helper | None | **No backend route.** The validation page now reads history keyed by schedule-version ID at `/schedule-versions/{id}/validations`. |
| `POST /scenarios/repair` | Frontend what-if service | `{examinationId,disruption}` | **No backend route.** What-if remains mismatched: backend uses version-based `/repair` and `/what-if`, returning an async job handle. |
| `POST /public/seat-lookup` | Public, rate-limited | `{rollNumber,institutionCode?,dateOfBirth?,verificationCode?}` | Verification-gated lookup of published seat data. Working for the public UI. |
| `GET /portal/student/profile` | Bearer; `portal:student` | None | Authenticated account's linked active student profile; no client-supplied student ID is accepted. |
| `GET /portal/student/timetable` | Bearer; `portal:student` | None | Own published timetable/seat entries; returns an empty `exams` array and null version when none is published. |
| `GET /portal/faculty/profile` | Bearer; `portal:faculty` | None | Own linked faculty profile. |
| `GET /portal/faculty/duties` | Bearer; `portal:faculty` | None | Own duties from published schedule versions. |
| `GET /portal/faculty/duties/{assignment_id}/seating` | Bearer; `portal:faculty`; assignment ownership and configured seating-window checks | None | Occupied seat coordinates only; no student names or accessibility flags. |
| `GET /portal/ta/profile` | Bearer; `portal:ta` | None | Own linked TA profile. |
| `GET /portal/ta/duties` | Bearer; `portal:ta` | None | Own duties from published schedule versions. |
| `GET /portal/ta/duties/{assignment_id}/seating` | Bearer; `portal:ta`; assignment ownership and configured seating-window checks | None | Occupied seat coordinates only; no student names or accessibility flags. |
| `GET /institution` | Frontend client | None | **No backend route.** |

## Actual backend-only routes

- `GET /schedule-versions?semester_id=&page=&page_size=`
- `GET /schedule-versions/{version_id}`
- `POST /schedule-versions/{version_id}/validate`
- `GET /schedule-versions/{version_id}/validation`
- `POST /schedule-versions/{version_id}/repair`
- `POST /schedule-versions/{version_id}/what-if`
- `PATCH /schedule-versions/{version_id}/lock`
- `GET /schedule-versions/{version_id}/diff`
- `GET /schedule-diffs/{diff_id}`
- `GET /roles`, `PUT /roles/{role_name}/permissions`
- `GET/POST/PATCH /users...`, plus password reset and session revocation.

All schedule routes must enforce object and department scope before returning assignment-level data.
The API currently permits full schedule data only to global-scope roles and department
coordinators whose scope covers all departments represented in the semester. Student, faculty,
and TA users must use the owner-bound portal endpoints.
