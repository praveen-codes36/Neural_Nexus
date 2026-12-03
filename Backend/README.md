# ExamSync Backend

Institutional examination scheduling, resource allocation, and independent verification platform built with FastAPI, SQLAlchemy 2, Alembic, and Google OR-Tools CP-SAT.

## Setup (Local Development)

```bash
cd Backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

## Database Migrations

```bash
alembic upgrade head
```

## Running the API Server

```bash
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

- OpenAPI docs: `http://localhost:8000/api/v1/docs`
- Health check: `GET http://localhost:8000/api/v1/health`

## Running Tests & Linting

```bash
pytest
ruff check app tests
```

## Schedule Generation & Publishing

Schedule generation is exposed through `POST /api/v1/scheduling/jobs`. The API returns a
job ID; authenticated clients can poll its status or obtain a single-use event-stream ticket.
Successful runs persist assignments, run an independent validation, and become publishable
only when that validation passes. Publishing re-runs validation and locks the version.

Validated or published versions can be used as baselines for `POST
/api/v1/schedule-versions/{version_id}/repair` and `/what-if`. Scenario runs save their
constraints and a diff covering timetable, room, seat, faculty, and TA assignments. The current
worker uses FastAPI in-process background tasks; it is suitable for a single API process, not
a durable or multi-worker job queue. Production deployments needing restart recovery or
cross-worker execution should move these jobs to a persistent queue.

The public `POST /api/v1/public/seat-lookup` endpoint requires the student verification mode
configured for the semester and is rate limited. It returns assignments only from the published
schedule and audits lookups without storing the submitted roll number in the audit details.

## Docker Compose

```bash
docker compose up --build
```

## Traceability Checklist

| Requirement | Module(s) | Test(s) | Status |
|---|---|---|---|
| FastAPI app, config, CORS, security headers, error envelope | `app/main.py`, `app/core/config.py`, `app/core/middleware.py`, `app/core/exceptions.py` | `tests/unit/test_config.py`, `tests/integration/test_health.py` | Implemented (Phase 1) |
| SQLAlchemy 2 models & Alembic migrations (SQLite/PG) | `app/models/*`, `app/core/database.py`, `alembic/*` | `tests/integration/test_migrations.py` | Implemented (Phase 1) |
| Authentication, rotating refresh tokens, 3-layer AuthZ | `app/core/security.py`, `app/core/rate_limit.py`, `app/permissions/*`, `app/services/auth_service.py`, `app/services/user_service.py`, `app/api/dependencies/*`, `app/api/routers/auth.py`, `app/api/routers/users.py` | `tests/security/test_auth_tokens.py`, `tests/security/test_user_lifecycle_authz.py`, `tests/security/test_endpoint_policy_coverage.py` | Implemented (Phase 2) |
| Institutional domain CRUD & DB policies | `app/schemas/domain.py`, `app/repositories/domain_repo.py`, `app/services/domain_service.py`, `app/services/policy_service.py`, `app/api/routers/{departments,academics,resources,availability,policies}.py` | `tests/integration/test_domain_crud.py` | Implemented (Phase 3) |
| CSV/XLSX/PDF import/export & PII-safe audit trail | `app/imports/*`, `app/exports/*`, `app/audit/*`, `app/api/routers/{imports,exports,audit}.py` | `tests/security/test_import_export_audit.py` | Implemented (Phase 4) |
| Staged CP-SAT solver pipeline (Stages 0–6) | `app/solvers/{types,ingest,precheck,timetable_solver,room_solver,seating_solver,faculty_solver,ta_solver,pipeline}.py` | `tests/solver/test_solver_stages.py` | Implemented (Phase 5) |
| Independent validator (Stage 7) & publish gate | `app/validators/independent_validator.py`, `app/api/routers/scheduling.py` | `tests/integration/test_schedule_lifecycle.py`, solver tests | Implemented; continue expanding adversarial constraint coverage |
| Schedule lifecycle, SSE, repair & what-if diff | `app/models/schedule.py`, `app/services/schedule_service.py`, `app/api/routers/scheduling.py` | `tests/integration/test_schedule_lifecycle.py`, migration tests | Implemented; in-process worker is not durable/multi-worker |
| Public Find-My-Seat | `app/api/routers/portal.py` | `tests/security/test_public_seat_lookup.py` | Implemented |
| Authenticated user portals & dashboard statistics | Not implemented | Not implemented | Pending |
