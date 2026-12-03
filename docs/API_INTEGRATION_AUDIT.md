# ExamSync API Integration Audit

Audit scope: the checked-in FastAPI backend and React/TypeScript source, with endpoint
registration confirmed from the generated FastAPI OpenAPI document. Frontend tooling was
restored using the dependency baseline approved for this work; lint, tests, type-check, and
production build are available.

## Findings and root causes

| Priority | Feature | Status | Root cause | Affected code |
|---|---|---|---|---|
| P0 | Schedule read privacy | Fixed and tested for raw schedule routes | Version, run, validation, publish, and diff reads now restrict access to global-scope roles or department coordinators whose scope covers all departments in that semester. Student/faculty/TA roles must use their own portal routes. | `Backend/app/api/routers/scheduling.py`, `Backend/tests/integration/test_schedule_lifecycle.py` |
| P0 | Import job privacy | Fixed and tested | Global-scope roles can read jobs; other callers can read only jobs they uploaded. | `Backend/app/api/routers/imports.py`, `Backend/tests/security/test_import_export_audit.py` |
| P1 | Authenticated student/faculty/TA portals | Backend implemented; frontend incomplete | Own student profile/timetable and faculty/TA profile/duty-roster/room-seat endpoints exist. Room seat views reveal occupied coordinates only, not candidate names or accessibility flags. Frontend routes for authenticated portals and availability state are still missing. | `Backend/app/api/routers/portal.py`, `Backend/app/schemas/portal.py`, `Backend/tests/security/test_authenticated_portals.py`, `Frontend/src/App.tsx` |
| P1 | Dashboard statistics | Backend implemented; integration partial | `/dashboard/stats` now returns database-backed, department-filtered aggregate counts and schedule/validation/utilization state. The dashboard fetches backend metrics in Live API mode and suppresses seed analytics there. Further role-specific student/faculty statistics and frontend build verification remain incomplete. | `Backend/app/api/routers/dashboard.py`, `Backend/app/schemas/dashboard.py`, `Frontend/src/features/dashboard/DashboardPage.tsx`, `Frontend/src/services/apiClient.ts` |
| P1 | Durable schedule jobs | Implemented and tested | Schedule jobs are persisted before queue dispatch, executed by a Celery worker, and recovered by a periodic dispatcher. Atomic worker leases prevent duplicate execution; expired leases are retried and exhausted attempts are explicitly marked failed. Compose now includes persistent Redis, worker, dispatcher, and health dependencies. | `Backend/app/api/routers/scheduling.py`, `Backend/app/services/schedule_service.py`, `Backend/app/tasks.py`, `Backend/app/models/schedule.py`, `Backend/alembic/versions/c4c1627c9f1d_add_schedule_worker_leases.py`, `Backend/docker-compose.yml` |
| P1 | Room layout | Integrated in the Infrastructure UI | Backend persists explicit seat grids, exposes authenticated GET/PUT layout routes, updates usable capacity, rejects inconsistent grids, and uses usable/accessible coordinates in allocation, seating, and independent validation. New versions snapshot layouts. The Infrastructure UI loads rooms and persisted layouts, creates rooms, and saves layouts in Live API mode; legacy rooms with no saved layout remain explicitly unconfigured. | `Backend/app/models/resource.py`, `Backend/app/api/routers/resources.py`, `Backend/app/schemas/domain.py`, `Backend/app/solvers/ingest.py`, `Backend/app/solvers/room_solver.py`, `Backend/app/solvers/seating_solver.py`, `Backend/app/validators/independent_validator.py`, `Backend/app/services/schedule_service.py`, `Frontend/src/services/apiClient.ts`, `Frontend/src/features/infrastructure/InfrastructurePage.tsx`, `Frontend/src/features/infrastructure/RoomSeatEditor.tsx` |
| P1 | Policy UI integration | Mismatched | Backend provides per-semester `GET/PUT /policies/{semester_id}` and revisions; frontend requests `/policies/active`, `/draft`, `/publish`, and `/examinations/{id}/calendar`. The frontend `Policy` shape is not the backend `PolicyConfig` shape. Backend now forbids unknown top-level policy keys and validates seating-window pairs/order. | `Frontend/src/services/apiClient.ts`, `Frontend/src/types/domain.ts`, `Backend/app/api/routers/policies.py`, `Backend/app/schemas/domain.py` |
| P1 | Imports UI integration | Partially integrated | Live API import uploads backend-compatible CSV and reports persisted backend job results for students, courses, and registrations. Departments, faculty, and rooms are explicitly unsupported in the wizard's Live API path; the local preview still uses seed/reference data and backend validation is authoritative. | `Frontend/src/components/forms/ImportWizard.tsx`, `Frontend/src/services/apiClient.ts`, `Backend/app/api/routers/imports.py`, `Backend/app/imports/service.py` |
| P1 | Validation history | Backend implemented; frontend partially integrated | Every automatic, manual, and publish-time validation is stored as an attempt; publish revalidates and gates on the persisted attempt. For a schedule version generated in the current frontend session, the validation page calls the version-based validate/history endpoints and maps backend reports into the UI. Graph edges and categories not represented by the backend are not fabricated; selecting persisted versions after a reload is not yet wired. | `Backend/app/models/schedule.py`, `Backend/app/api/routers/scheduling.py`, `Backend/alembic/versions/e21fa507a021_record_schedule_validation_attempts.py`, `Frontend/src/services/domainServices.ts`, `Frontend/src/features/validation/ValidationPage.tsx` |
| P1 | Scenario/what-if | Mismatched | Backend runs asynchronous version-based scenarios and returns a job ID; the existing UI calls synchronous `/scenarios/repair` and expects an immediate `ScenarioRepairResponse`. Its scenario history is local component state. | `Backend/app/api/routers/scheduling.py`, `Backend/app/services/schedule_service.py`, `Frontend/src/services/domainServices.ts`, `Frontend/src/features/what-if/WhatIfPage.tsx` |
| P1 | Frontend build tooling | Restored and verified | Added the approved frontend manifest, TypeScript project config, Vite React/Tailwind plugins, and test script. Utility tests, lint, type-check, and production build can now run; build reports a non-fatal oversized-chunk warning. | `Frontend/package.json`, `Frontend/package-lock.json`, `Frontend/tsconfig.json`, `Frontend/vite.config.ts` |
| P2 | Domain CRUD adapters | Mismatched | Frontend methods have several incorrect paths/response assumptions: TA updates use `/teaching-assistants/{id}` rather than `/tas/{id}`; deletes expect JSON although backend returns 204; frontend list and create payload types use UI string IDs and extra attributes unlike backend integer IDs/Pydantic schemas. | `Frontend/src/services/apiClient.ts`, `Frontend/src/types/domain.ts`, `Backend/app/api/routers/academics.py`, `Backend/app/api/routers/resources.py` |
| P2 | Publishing integration | Partially integrated | The timetable page can publish a schedule version created in the current session using the backend version endpoint. The separate legacy helper still patches examination status at a nonexistent route. | `Backend/app/api/routers/scheduling.py`, `Frontend/src/features/timetable/TimetablePage.tsx`, `Frontend/src/services/apiClient.ts`, `Frontend/src/services/domainServices.ts` |
| P2 | Room display metadata | Misleading | Public lookup emits fixed wing and equipment values (`Center`, no power backup/CCTV) because the model has no corresponding fields. These are not database-backed facts. | `Backend/app/api/routers/portal.py`, `Backend/app/models/resource.py` |
| P2 | Validation completeness | Partially implemented | Validation attempts now persist, but physical room layouts and unavailable seat cells are not represented in the database, so validation cannot check those constraints. | `Backend/app/validators/independent_validator.py`, `Backend/app/models/resource.py`, `Backend/app/models/schedule.py` |

## Priority repair plan

1. **Close authorization leaks first:** scope schedule read/result/version/diff/validation access; add own-record checks for any portal access; scope import-job retrieval to the uploader or an authorized coordinator/admin.
2. **Implement and test backend fundamentals:** role-aware stats, initial authenticated own-profile/student timetable/faculty and TA duty endpoints, persistent validation attempts, and room layout persistence/solver/validation support are implemented. Finish Live API room-layout loading/mapping and department-scoped utilization edge-case coverage.
3. **Align frontend integrations:** change service adapters to match real backend paths and schemas for policy, rooms, imports, validation, scenarios, and publish; do not make unsupported flows appear successful.
4. **Durable jobs:** implemented using Celery/Redis, transactional run records, worker leases, stale-run recovery, cancellation recovery, attempt limits, health checks, and integration tests. The solver algorithms remain unchanged.
5. **Frontend verification:** lint, tests, type-check, and production build are restored; continue to address the non-fatal bundle-size warning separately from API contract gaps.
6. **Run migration upgrade tests against both empty and populated copies, then the backend suite and route security checks.**

## Migration and data-loss risks

- Room seat-grid persistence uses a nullable forward-migrated layout field. Existing `regular_capacity` values are preserved and existing rooms remain explicitly “layout not configured”; no usable seat coordinates are invented. Schedule versions snapshot configured coordinates so later layout edits do not change historical validation behavior.
- Validation attempt persistence is implemented with a forward migration and a single legacy attempt per version with a non-empty existing report. The attempt reuses the version timestamps and leaves the historical validator identity unknown.
- Durable queue infrastructure and recovery are implemented with a forward migration. Existing queued rows are dispatched, expired running rows are reclaimed only after lease expiry, and atomic claims prevent duplicate solver execution/version creation. Repeated recovery exhaustion or a worker crash during cancellation is persisted as a terminal status.
- The existing optimistic-locking migration adds non-null columns and needs testing on populated databases; current migration tests cover a fresh SQLite database. Do not downgrade or reset a live database as a repair.
- Historical schedule assignments reference mutable rooms/resources. A room-layout change must not rewrite old schedule versions; version snapshots or immutable layout revisions are required before historical layout rendering can be guaranteed.

## Frontend dependency recovery result

The approved frontend dependency baseline is now recorded in `Frontend/package.json` and
`Frontend/package-lock.json`. `tsconfig.json`, `vite.config.ts`, and a test script were added to
restore lint, type-check, test, and production-build workflows. The production build completes,
with a non-fatal warning about oversized chunks.

## Latest verification

- Frontend TypeScript lint: passed.
- Frontend utility tests: 34 passed.
- Frontend production build: passed; Vite reports oversized chunks (largest approximately 933 kB).
- Backend tests: 46 passed, including migration and schedule lifecycle tests.
- Backend Ruff lint: passed. Formatting check passed for the changed schedule serializer and lifecycle test; the repository-wide formatter check still reports pre-existing differences in unrelated files.
- Docker-backed Redis/worker/API recovery was not exercised in this environment.
