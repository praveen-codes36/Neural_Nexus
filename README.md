# ExamSync — Intelligent Examination Scheduling & Resource Management

> **From examination chaos to a verified, resource-aware campus plan.**
>
> ExamSync is an examination operations platform that coordinates the complete examination lifecycle: conflict-free timetable generation, classroom and seat allocation, faculty and teaching-assistant duties, accessibility, emergency coverage, validation, and operational reporting.

<p align="center">
  <strong>Plan intelligently · Allocate fairly · Validate independently · Publish confidently</strong>
</p>

---

## Table of Contents

- [1. The Problem](#1-the-problem)
- [2. Our Solution](#2-our-solution)
- [3. Dataset at a Glance](#3-dataset-at-a-glance)
- [4. Features](#4-features)
- [5. How ExamSync Works](#5-how-examsync-works)
- [6. Optimization and Constraint Model](#6-optimization-and-constraint-model)
- [7. Hackathon Evaluation Alignment](#8-hackathon-evaluation-alignment)
- [8. System Architecture](#9-system-architecture)
- [9. Technology Stack](#10-technology-stack)
- [10. Project Structure](#11-project-structure)
- [11. Local Setup and Run](#12-local-setup-and-run)
- [12. Loading the Hackathon Dataset into the Optimization Engine](#13-loading-the-hackathon-dataset-into-the-optimization-engine)
- [13. API and Developer Workflow](#14-api-and-developer-workflow)
- [14. Tests and Quality Checks](#15-tests-and-quality-checks)
- [15. Outputs and Reports](#16-outputs-and-reports)
- [16. Important Design Decisions](#17-important-design-decisions)
- [17. Current Scope and Known Integration Boundaries](#18-current-scope-and-known-integration-boundaries)
- [18. Troubleshooting](#19-troubleshooting)
- [19. Roadmap](#20-roadmap)

---

## 1. The Problem

A university examination is not just a list of courses and dates. It is a tightly coupled resource-allocation problem involving students, registrations, time slots, rooms, physical seats, faculty, teaching assistants, accessibility needs, and institutional policies.

Manual planning becomes fragile as soon as one input changes. A faculty member becomes unavailable, a room is taken out of service, a course duration changes, or a student needs an accessible ground-floor seat—and the committee may need to rebuild several connected schedules.

### What makes the problem difficult?

1. **Student timetable conflicts:** a student must never be assigned two examinations in overlapping sessions.
2. **Preparation time:** where possible, students should receive meaningful gaps between examinations rather than back-to-back assessments.
3. **Room capacity and availability:** every allocation must fit the room's actual seating capacity, physical layout, and slot availability.
4. **Department mixing:** every active regular classroom must contain students from at least two departments.
5. **Anti-cheating seating:** horizontally and vertically adjacent occupied seats must not contain students from the same department—even when those students belong to different semesters.
6. **Faculty workload rules:** invigilation duties depend on designation, individual quotas, availability, reserve requirements, and the rule that one person cannot perform simultaneous duties.
7. **Teaching assistant staffing:** room staffing depends on capacity, and workloads should be as evenly distributed as possible.
8. **Accessibility:** students and personnel who require ground-floor access must be allocated to suitable accessible locations.
9. **Emergency readiness:** a dedicated sick room must remain available and appropriately staffed during every active examination session.
10. **Changing constraints:** a useful system must report infeasibility or shortages instead of silently generating an invalid plan.

A timetable that violates a mandatory rule is not a successful timetable. The system must find a feasible plan first, optimize its quality second, and verify the result independently.

## 2. Our Solution

**ExamSync** turns institutional examination data and configurable policies into a coordinated, auditable examination plan.

The platform provides an interactive administrative workspace for managing institutional data and policies, generating schedules, inspecting allocations, reviewing validation findings, and exporting operational reports. Its optimization components use constraint programming rather than hard-coded timetable templates.

### The core idea

ExamSync separates the problem into manageable stages:

- Understand and validate the institutional data.
- Check whether the requested plan is plausibly feasible before expensive optimization.
- Schedule examinations without student conflicts.
- Allocate rooms and physical seats while enforcing room and department-separation rules.
- Assign faculty, reserve personnel, sick-room coverage, and teaching assistants.
- Independently verify the resulting assignments.
- Explain shortages and violations, and expose the quality metrics needed to compare plans.

This staged approach makes failures easier to diagnose: if a plan cannot be produced, the system can identify whether the bottleneck is the timetable, room capacity, accessible capacity, staff availability, quotas, or TA coverage.

## 3. Dataset at a Glance

The supplied **Exam Hackathon Dataset V4** is a synthetic institutional dataset. Its README describes the source tables and the rules that the supplied data is expected to satisfy.

| Dataset dimension | Supplied scale |
|---|---:|
| Students | 600 |
| Departments | 8 |
| Semesters | 4 |
| Core courses / examinations | 161 |
| Student registrations | 3,016 |
| Faculty | 40 |
| Teaching assistants | 23 |
| Regular classrooms | 6 |
| Dedicated sick room | 1 |
| Regular-room capacity | 238 seats |
| Sick-room capacity | 12 seats |
| Examination window | 14 calendar days |
| Available session slots | 20 |
| Institutional source tables | 14 CSV tables |

The dataset contains compulsory courses only: no elective or backlog examinations are included. Cohorts take 4–6 compulsory courses each. The CSV identifiers are join keys; in particular, `seat_id` is unique only within a room and must be interpreted together with `room_id`.

### Source tables

The V4 archive contains:

`departments.csv`, `cohorts.csv`, `students.csv`, `subjects.csv`, `registrations.csv`, `personnel.csv`, `personnel_availability.csv`, `personnel_unavailability.csv`, `rooms.csv`, `room_availability.csv`, `seats.csv`, `slots.csv`, `exam_days.csv`, and `policy.csv`.

The slot-by-slot availability matrices are authoritative for the supplied examination window. The date-range unavailability table is also provided as a consistency-checking source. TA quotas are intentionally blank in `personnel.csv`; TA fairness is expressed as a maximum workload difference of one duty. The sick room is excluded from ordinary classroom seating capacity and has its own coverage rules.

> **Important:** The supplied dataset is a test environment, not a hard-coded answer key. The solution is designed around input records and policy configuration; the expected timetable, seating plan, and duty roster must be generated from those inputs.

## 4. Features

### 4.1 Institutional data management

- Manage institution settings, departments, semesters, students, courses, and examination registrations.
- Manage faculty and teaching assistants, including designation, department, and availability information.
- Manage classroom inventory, capacity, floor, accessibility, seat dimensions, and room availability.
- Import supported tabular records and edit institutional data without changing solver source code.
- Use a deterministic development seed to explore the application without first configuring a backend database.

### 4.2 Examination scheduling

- Generate day-wise and session-wise examination timetables.
- Respect the configured examination window, active days, slots, and examination duration.
- Ensure every required examination is scheduled exactly once.
- Prevent same-student examinations from overlapping.
- Optimize preparation gaps between examinations where the constraints allow it.
- Balance examination load across available slots as a secondary objective.
- Surface solver status and infeasibility diagnostics rather than presenting a partial result as a valid final schedule.

### 4.3 Classroom allocation and seating

- Allocate examinations to rooms with sufficient available capacity.
- Respect room availability and physical seat layouts.
- Mix at least two departments in every active regular room.
- Prevent same-department students from occupying horizontally or vertically adjacent seats.
- Give each registered student a unique seat for each examination.
- Support accessible ground-floor room requirements.
- Provide room-level and seat-level visual inspection, including 2D seating layouts and 3D campus/classroom views in the frontend.

### 4.4 Faculty and reserve duties

- Assign one invigilating faculty member to each active regular classroom.
- Respect faculty availability and unavailability.
- Enforce designation-based regular and reserve quotas where configured.
- Prevent a faculty member from holding simultaneous duties in the same slot.
- Provide reserve coverage for active examination sessions.
- Assign dedicated faculty coverage to the sick room.
- Report workload distribution and duty patterns.

### 4.5 Teaching assistant allocation

- Derive TA demand from room capacity or actual room headcount according to the active policy.
- The V4 default is one TA per 20 seats, rounded up for regular rooms.
- Respect TA availability and prevent simultaneous assignments.
- Avoid assigning a TA to a slot in which that TA is also taking an examination, when the TA is linked to a student record.
- Minimize the maximum-minus-minimum workload spread and enforce the configured tolerance.

### 4.6 Accessibility and emergency readiness

- Allocate ground-floor-required students and personnel to accessible ground-floor locations.
- Keep the dedicated sick room separate from routine classroom capacity.
- Maintain sick-room staffing during active sessions.
- Account for reserve personnel and emergency coverage policies.

### 4.7 Validation, infeasibility, and reporting

- Run pre-feasibility checks for capacity, accessible capacity, slot count, and resource bounds.
- Validate timetable completeness and student conflict freedom.
- Validate room capacity, department mixing, seat uniqueness, and adjacency separation.
- Validate faculty and TA availability, duty exclusivity, coverage, quotas, and workload fairness.
- Block schedule publishing unless independent validation succeeds.
- Produce resource-utilization, workload, accessibility, validation, and shortage information.

### 4.8 Scenario repair and operational views

The backend includes schedule-version lifecycle operations, scenario repair, and what-if execution against a validated baseline. Scenario results retain the scenario constraints and a diff across timetable, room, seat, faculty, and TA assignments. The frontend includes dedicated views for preparation gaps, validation, what-if comparisons, reports, and student seat lookup.

---

## 5. How ExamSync Works

### 5.1 End-to-end workflow

```mermaid
flowchart TD
    A[Institutional data and policy inputs] --> B[Import / CRUD / normalization]
    B --> C[Data validation and relationship checks]
    C --> D[Pre-feasibility analysis]
    D -->|Definite shortage or invalid input| X[Explain findings and required corrections]
    D -->|Feasible candidate| E[Build solver-ready constraint model]
    E --> F[Stage 1: Examination timetable]
    F -->|No valid timetable| X
    F --> G[Stage 2: Classroom allocation]
    G -->|Room/capacity shortage| X
    G --> H[Stage 3: Physical seat assignment]
    H -->|Seating constraints fail| X
    H --> I[Stage 4: Faculty and reserve allocation]
    I -->|Faculty coverage/quota shortage| X
    I --> J[Stage 5: Teaching assistant allocation]
    J -->|TA shortage or imbalance| X
    J --> K[Independent validation]
    K -->|Validation fails| X
    K -->|All mandatory checks pass| L[Review, export and publish]
```

This diagram describes the logical workflow. The repository contains two solver implementations (described in [Current Scope and Known Integration Boundaries](#16-current-scope-and-known-integration-boundaries)): the FastAPI backend solver pipeline and the standalone `engine/` optimization pipeline. Both follow staged constraint-solving principles, but they are separate code paths today.

### 5.2 Timetable generation

1. Build a mapping from each student to their registered examinations.
2. Derive conflict pairs between examinations that share at least one student.
3. Determine which active slots are eligible for each examination based on slot duration and the configured calendar.
4. Create binary assignment decisions indicating whether examination `e` is assigned to slot `s`.
5. Enforce exactly-one assignment for every examination and prohibit conflicting examinations from occupying the same or overlapping time intervals.
6. Optimize preparation gaps and slot balance after mandatory constraints have been represented.
7. Independently validate the resulting timetable before it is treated as successful.

### 5.3 Resource allocation

Once a valid timetable exists, the resource-allocation stage works slot by slot:

1. Compute examination demand and room capacity requirements.
2. Select rooms that are available and large enough while respecting policy constraints.
3. Partition students across the selected rooms, including accessible and sick-room requirements.
4. Assign physical seats using room coordinates and department-neighbour constraints.
5. Assign faculty to active rooms, reserve faculty to active sessions, and dedicated coverage to the sick room.
6. Compute TA demand and distribute TA assignments fairly while respecting availability.
7. Verify the complete allocation independently and calculate utilization and fairness metrics.

### 5.4 What happens when no solution exists?

ExamSync does not treat a solver timeout, invalid model, or proven infeasibility as success. The system distinguishes solver outcomes and records structured findings. A shortage report should direct the coordinator toward the resource or policy that needs attention—for example, adding an accessible room, extending the exam window, adjusting a duty quota, or changing availability data. Mandatory constraints should not be silently relaxed just to produce a timetable.

---

## 6. Optimization and Constraint Model

ExamSync distinguishes **hard constraints** from **soft optimization objectives**.

### Hard constraints

| Area | Mandatory rule |
|---|---|
| Timetable | Every required examination is scheduled exactly once. |
| Student conflicts | No student has overlapping examinations. |
| Calendar | Only active, eligible slots with sufficient duration may be used. |
| Room availability | A room can only be used in slots when it is available. |
| Room capacity | Assigned students cannot exceed usable room capacity. |
| Department mixing | Every active regular room contains students from at least two departments. |
| Seat adjacency | Occupied horizontal/vertical neighbours must be from different departments. |
| Seat uniqueness | Every student receives one valid, unique seat per examination. |
| Faculty coverage | Each active regular room receives the required faculty coverage. |
| Duty exclusivity | A person cannot hold more than one duty in the same slot. |
| Staff availability | Faculty and TAs cannot be assigned when unavailable. |
| Faculty quotas | Individual regular and reserve duty quotas are respected according to policy. |
| Reserve coverage | Required reserve faculty are assigned during active sessions. |
| TA staffing | Every active room receives its required TA coverage. |
| TA fairness | TA workload spread remains within the configured tolerance. |
| Accessibility | Ground-floor requirements are satisfied by suitable accessible locations. |
| Sick room | The sick room remains available, excluded from routine seating, and appropriately staffed. |

The standalone constraint registry documents 19 mandatory constraint families and seven soft objectives. The backend pipeline also checks its staged solver outputs with an independent validator.

### Soft objectives

- Maximize student preparation gaps, especially the minimum gap across conflicting examination pairs.
- Improve classroom utilization.
- Minimize unnecessary room activation where compatible with mandatory quotas.
- Reduce consecutive or clustered faculty duties.
- Distribute faculty and TA duties fairly.
- Improve robustness to changes in staff and room availability.
- Keep solver execution practical and results interpretable.

### Solver approach

The optimization engine uses **Google OR-Tools CP-SAT**. Its binary/integer decision variables represent assignments; hard constraints define feasible schedules; objective terms guide the solver toward higher-quality feasible schedules.

In the standalone `engine/` timetable solver, preparation-gap optimization is staged: it first searches for the best achievable minimum gap, then improves weighted gaps and slot balance while preserving that minimum. The resource allocator then handles rooms, seating, and staffing without changing the timetable it receives.

In the FastAPI backend, the scheduling pipeline runs explicit stages for pre-check, timetable, room allocation, seating, faculty duties, and TA duties. The schedule lifecycle then performs independent validation before publication.

---

## 8. Hackathon Evaluation Alignment

The supplied problem statement weights correctness and optimization most heavily. ExamSync is organized around those priorities rather than treating the UI as the whole solution.

| Evaluation criterion | Weight | How the project addresses it |
|---|---:|---|
| Correctness and constraint satisfaction | 30% | Hard-constraint modeling, staged assignment, pre-feasibility checks, independent validation, and a publish gate. |
| Scheduling and optimization quality | 25% | CP-SAT timetable generation, preparation-gap optimization, room utilization, workload fairness, and targeted refinement in the standalone evaluation pipeline. |
| User interface and user experience | 15% | Route-based administrative workspace, data tables and forms, 2D/3D seating and campus views, dashboards, filters, and reports. |
| Generalizability and scalability | 10% | Configurable institutional data and policies, relational persistence, solver inputs built from records, and no hard-coded V4 timetable answer. |
| Robustness and infeasibility handling | 10% | Structured pre-check findings, solver statuses, independent validation, scenario repair/what-if support, and explicit resource-shortage reporting. |
| Innovation and implementation quality | 10% | Multi-stage constraint solving, adjacency-aware seating, accessible allocation, emergency sick-room coverage, fairness metrics, auditability, and scenario diffs. |

### Explicit policy defaults from the challenge

The challenge's designation table specifies these faculty duty quotas:

| Faculty designation | Regular duties | Reserve duties |
|---|---:|---:|
| Professor | 1 | 0 |
| Associate Professor | 3 | 1 |
| Assistant Professor | 4 | 2 |

The supplied V4 policy also uses one TA per 20 seats (rounded up), and permits a maximum TA workload difference of one duty. These are dataset defaults and should remain configurable rather than being treated as universal rules for every institution.

## 9. System Architecture

### 7.1 High-level system architecture

```mermaid
flowchart TB
    subgraph Client[Presentation Layer]
      UI[React + TypeScript SPA]
      STATE[Zustand stores]
      QUERY[TanStack Query]
      UI <--> STATE
      UI <--> QUERY
    end

    subgraph API[Application Layer]
      ROUTES[FastAPI REST API]
      AUTH[Authentication and RBAC]
      DOMAIN[Domain and policy services]
      IMPORT[CSV / XLSX import services]
      EXPORT[PDF / CSV / XLSX export services]
      LIFECYCLE[Schedule jobs, versions, repair and what-if]
    end

    subgraph SOLVER[Optimization Layer — Backend]
      PRE[Pre-feasibility checks]
      TT[Timetable CP-SAT]
      ROOM[Room allocation]
      SEAT[Seat allocation]
      FAC[Faculty and reserve allocation]
      TA[Teaching assistant allocation]
      VALID[Independent validator]
      PRE --> TT --> ROOM --> SEAT --> FAC --> TA --> VALID
    end

    subgraph STORAGE[Persistence Layer]
      DB[(SQLite for local / PostgreSQL for deployment)]
      AUDIT[Audit events and import records]
      VERSIONS[Schedule versions and assignments]
    end

    UI --> ROUTES
    ROUTES --> AUTH
    ROUTES --> DOMAIN
    ROUTES --> IMPORT
    ROUTES --> EXPORT
    ROUTES --> LIFECYCLE
    LIFECYCLE --> PRE
    AUTH --> DB
    DOMAIN --> DB
    IMPORT --> DB
    EXPORT --> DB
    LIFECYCLE <--> DB
    VALID --> VERSIONS
    ROUTES --> AUDIT
    AUDIT --> DB
```

### 7.2 Standalone optimization engine

The repository also contains a modular optimization and evaluation pipeline under `engine/`. It is designed as a separate, database-backed pipeline:

```mermaid
flowchart LR
    CSV[14 institutional CSV tables] --> LOAD[Load and inspect]
    LOAD --> NORMALIZE[Normalize and preprocess]
    NORMALIZE --> VALIDATE[Validate keys, relationships and policies]
    VALIDATE --> IMPORTDB[(SQLAlchemy institutional database)]
    IMPORTDB --> MODEL[Build OptimizationProblem]
    MODEL --> PH5[Phase 5: CP-SAT timetable]
    PH5 --> PH6[Phase 6: room, seat and staffing allocation]
    PH6 --> PH7[Phase 7: independent validation and quality evaluation]
    PH7 --> OUT[CSV and JSON reports]
```

### 7.3 Main backend responsibilities

| Component | Responsibility |
|---|---|
| `Backend/app/api/routers/` | HTTP endpoints for auth, academics, resources, availability, policies, imports, exports, audit, scheduling, and portal operations. |
| `Backend/app/services/` | Business workflows for users, institutional domain data, policies, and schedule lifecycle. |
| `Backend/app/models/` | SQLAlchemy persistence models. |
| `Backend/app/schemas/` | Request/response validation with Pydantic. |
| `Backend/app/solvers/` | CP-SAT solver stages and normalized solver input/output types. |
| `Backend/app/validators/` | Independent schedule validation before publishing. |
| `Backend/app/permissions/` and `Backend/app/api/dependencies/` | Role/permission definitions and endpoint authorization. |
| `Backend/app/imports/` and `Backend/app/exports/` | Safe tabular ingestion and generated report exports. |
| `Backend/app/audit/` | Audit event recording. |

### 7.4 Frontend responsibilities

The frontend is a route-based React application. Major feature areas include:

- Landing and authentication
- Dashboard and institutional setup
- Departments, semesters, students, courses, and registrations
- Faculty, teaching assistants, infrastructure, and policies
- Scheduling, timetable, seating, and duties
- Preparation-gap analysis and accessibility
- Validation, what-if scenarios, reports, and settings
- Public Find-My-Seat student portal

The UI uses reusable forms, data tables, import/export components, dialogs, toasts, route protection, and accessibility controls. Major routes are lazy-loaded to keep the initial application bundle focused.

---

## 10. Technology Stack

| Layer | Technologies | Usage |
|---|---|---|
| Frontend | React 19, TypeScript, Vite 8 | Single-page application and development server |
| Styling and UI | Tailwind CSS 4, custom components, Lucide React | Responsive interface, reusable components, icons |
| Routing | React Router 7 | Public and protected application routes |
| Client state | Zustand 5 | Authentication, institutional, resource, scheduling, and UI state |
| Server/cache state | TanStack Query 5 | Query lifecycle and asynchronous data coordination |
| Forms and validation | React Hook Form, Zod, `@hookform/resolvers` | Structured forms and client-side validation |
| Visualization | Recharts, Three.js, React Three Fiber, Drei, Framer Motion | Analytics, 3D campus/classroom scenes, and motion |
| Backend API | FastAPI, Uvicorn | REST API and interactive OpenAPI documentation |
| Backend schemas | Pydantic, pydantic-settings | Request validation and environment configuration |
| Optimization | Google OR-Tools CP-SAT | Constraint-based timetable and resource assignment |
| Persistence | SQLAlchemy 2, Alembic | ORM and database migrations |
| Local database | SQLite | Low-friction local development |
| Deployment database | PostgreSQL 16 | Containerized database service |
| Data processing | Pandas, NumPy/PyArrow dependencies, OpenPyXL | CSV/XLSX processing and normalized dataset handling |
| Exports | ReportLab, CSV utilities, OpenPyXL | PDF and tabular outputs |
| Security | Argon2, PyJWT, SlowAPI, `defusedxml` | Password hashing, tokens, rate limiting, safe input handling |
| Testing | Pytest, HTTPX, TypeScript compiler | Backend/engine tests and frontend type checking |
| Containerization | Docker, Docker Compose | Optional PostgreSQL + API local stack |

No generative-AI API key is required for the core timetable and resource optimization workflow described in this repository. The frontend environment example contains an optional Gemini key and hosting URL, but the local API connection is configured separately with `VITE_API_BASE_URL`.

---

## 11. Project Structure

```text
Neural_Nexus-main/
├── Backend/
│   ├── app/
│   │   ├── api/                 # FastAPI routers, dependencies and v1 router
│   │   ├── audit/               # Audit event logging
│   │   ├── core/                # Settings, DB, security, middleware, exceptions
│   │   ├── exports/             # PDF and tabular exports
│   │   ├── imports/             # CSV/XLSX parsing and validation
│   │   ├── models/              # SQLAlchemy models
│   │   ├── permissions/         # RBAC catalog and seeding
│   │   ├── repositories/        # Database access layer
│   │   ├── schemas/             # Pydantic schemas
│   │   ├── services/            # Domain, policy, auth and schedule services
│   │   ├── solvers/             # Backend CP-SAT pipeline stages
│   │   ├── validators/          # Independent schedule validator
│   │   └── main.py              # FastAPI application entry point
│   ├── alembic/                 # Database migrations
│   ├── tests/                   # API, integration, security and solver tests
│   ├── .env.example
│   ├── docker-compose.yml
│   ├── Dockerfile
│   ├── pyproject.toml
│   └── requirements.txt
│
├── Frontend/
│   ├── src/
│   │   ├── app/                 # Protected route handling
│   │   ├── components/          # Shared layout, UI, forms and data components
│   │   ├── features/             # Feature pages and feature-specific visualizations
│   │   ├── hooks/                # React hooks
│   │   ├── lib/                  # Query client and shared utilities
│   │   ├── services/             # API client and domain services
│   │   ├── store/                # Zustand state stores
│   │   ├── types/                # Shared TypeScript domain types
│   │   └── utils/                # Scheduling, policy, validation, analytics and exports
│   ├── .env.example
│   └── package.json
│
├── engine/
│   ├── data/                    # Dataset loading, normalization and validation
│   ├── db/                      # Standalone engine ORM, import and repositories
│   ├── constraints/             # Constraint registry and optimization model builder
│   ├── scheduling/              # Phase 5 CP-SAT timetable generation
│   ├── allocation/              # Phase 6 room, seat and staffing allocation
│   ├── evaluation/              # Phase 7 validation, metrics and robustness
│   ├── docs/                    # Data dictionary, constraints and phase reports
│   └── tests/                   # Engine unit and integration tests
│
├── requirements.txt             # Standalone engine dependencies
└── README.md
```

---

## 12. Local Setup and Run

### 10.1 Prerequisites

Install the following before starting:

- **Python 3.12 recommended** (the backend project declares Python 3.11+).
- **Node.js 20.19+ or 22.12+ recommended** for current Vite 8 tooling, with npm.
- **Git** (optional if you downloaded the source ZIP).
- **Docker Desktop** only if you want the PostgreSQL Docker Compose setup.

Use two terminals: one for the backend and one for the frontend.

### 10.2 Get the source code

```bash
git clone <YOUR_REPOSITORY_URL>
cd Neural_Nexus-main
```

If you downloaded the ZIP, extract it and open a terminal in the extracted `Neural_Nexus-main` directory. The commands below assume this repository root.

### 10.3 Start the backend (SQLite — easiest local setup)

SQLite is the default local database, so PostgreSQL and Docker are not required for this path.

**Windows PowerShell**

```powershell
cd Backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
Copy-Item .env.example .env
```

If PowerShell blocks activation for the current terminal, run:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

**macOS / Linux**

```bash
cd Backend
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
cp .env.example .env
```

#### Configure the backend environment

Open `Backend/.env` and make sure the local values include:

```dotenv
APP_ENV=development
DEBUG=false
API_V1_PREFIX=/api/v1
DATABASE_URL=sqlite:///./examsync.db
CORS_ALLOWED_ORIGINS=["http://localhost:3000","http://127.0.0.1:3000"]
JWT_SECRET_KEY=dev-only-change-me-in-production-at-least-32-chars
```

The frontend Vite server in this repository runs on port **3000**, so the CORS allow-list must include that origin. The checked-in backend example may contain older `5173` origins; update them as shown above for this project configuration.

#### Apply migrations and start the API

```bash
alembic upgrade head
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

The backend should now be available at:

- API base: `http://localhost:8000/api/v1`
- Swagger / OpenAPI: `http://localhost:8000/api/v1/docs`
- ReDoc: `http://localhost:8000/api/v1/redoc`
- Health check: `http://localhost:8000/api/v1/health`

Keep this terminal running.

### 10.4 Create the initial administrator (Live API mode)

The backend exposes a one-time bootstrap endpoint for the first `SUPER_ADMIN` account. After migrations and API startup, run this in a new terminal. Replace the example values with your own credentials; the password must contain at least 12 characters.

**PowerShell**

```powershell
$body = @{
  email = "admin@example.com"
  full_name = "ExamSync Administrator"
  password = "ChangeThisToA-Strong12CharPassword!"
} | ConvertTo-Json

Invoke-RestMethod `
  -Method Post `
  -Uri "http://localhost:8000/api/v1/auth/bootstrap" `
  -ContentType "application/json" `
  -Body $body
```

**macOS / Linux**

```bash
curl -X POST http://localhost:8000/api/v1/auth/bootstrap \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","full_name":"ExamSync Administrator","password":"ChangeThisToA-Strong12CharPassword!"}'
```

This endpoint is intended only for the initial bootstrap. Once the super-admin account exists, it cannot be used to create another initial administrator. Sign in through the frontend using the credentials you created.

### 10.5 Start the frontend

Open a **second terminal** at the repository root:

```bash
cd Frontend
npm install
```

Create the local environment file:

**Windows PowerShell**

```powershell
Copy-Item .env.example .env
```

**macOS / Linux**

```bash
cp .env.example .env
```

Set the API base URL in `Frontend/.env`:

```dotenv
VITE_API_BASE_URL=http://localhost:8000/api/v1
```

Then start Vite:

```bash
npm run dev
```

Open **http://localhost:3000** in your browser.

### 10.6 Choose the data adapter

The frontend supports two explicit data modes:

- **Development Seed:** uses deterministic synthetic data and the browser-side development adapter. It is useful for exploring the interface without backend authentication or database setup.
- **Live API:** sends requests to the FastAPI backend configured through `VITE_API_BASE_URL`. Use the administrator credentials created in the bootstrap step.

Choose the mode on the login screen or in Settings. For a full-stack demonstration, start both servers, choose **Live API**, and sign in. For a quick UI-only walkthrough, choose **Development Seed**.

> The seed adapter is a local development/demo path; it is not a substitute for persisted backend data. Do not interpret a browser-seed result as a database-backed, published institutional schedule.

### 10.7 Optional: run backend with Docker Compose and PostgreSQL

If Docker Desktop is installed and running, the backend directory contains a Compose stack with PostgreSQL 16 and the FastAPI API.

```bash
cd Backend
docker compose up --build
```

This starts PostgreSQL on port `5432`, applies Alembic migrations, and starts the API on port `8000`. Stop the stack with:

```bash
docker compose down
```

To remove the local database volume as well (this deletes the Compose database data):

```bash
docker compose down -v
```

Do not run the SQLite and Docker Compose API instances on the same port simultaneously.

### 10.8 Stop the application

- Stop Vite with `Ctrl + C` in the frontend terminal.
- Stop Uvicorn with `Ctrl + C` in the backend terminal.
- Deactivate a Python virtual environment with `deactivate`.

---

## 13. Loading the Hackathon Dataset into the Optimization Engine

The supplied V4 ZIP is a separate source artifact. Extract its 14 CSV files into a folder, for example `data/v4/` at the repository root. Do not put the ZIP file itself in the CSV loader directory.

```text
data/
└── v4/
    ├── departments.csv
    ├── cohorts.csv
    ├── students.csv
    ├── subjects.csv
    ├── registrations.csv
    ├── personnel.csv
    ├── personnel_availability.csv
    ├── personnel_unavailability.csv
    ├── rooms.csv
    ├── room_availability.csv
    ├── seats.csv
    ├── slots.csv
    ├── exam_days.csv
    └── policy.csv
```

Install the standalone engine dependencies from the repository root (this is separate from `Backend/requirements.txt`):

```bash
python -m venv .venv-engine
```

**Windows PowerShell**

```powershell
.\.venv-engine\Scripts\Activate.ps1
pip install -r requirements.txt
```

**macOS / Linux**

```bash
source .venv-engine/bin/activate
pip install -r requirements.txt
```

### 11.1 Validate, normalize, and import V4

Run the following from the **repository root**. This imports all 14 institutional tables into a separate SQLite database named `engine-v4.db` and refuses to silently overwrite existing data. Change `mode="replace"` only when you intentionally want to replace the engine database contents.

```python
from engine.data.preprocessing import preprocess_dataset
from engine.db.importer import import_processed_dataset

processed = preprocess_dataset(
    dataset_dir="data/v4",
    output_dir="engine/data/processed/v4",
    docs_dir="engine/docs",
)

print("Dataset valid:", processed.validation.is_valid)
print("Validation:", processed.validation.to_dict())

result = import_processed_dataset(
    processed,
    database_url="sqlite:///./engine-v4.db",
    mode="fail_if_exists",
)
print(result)
```

Save the snippet as a temporary Python script or run it in a Python REPL. The preprocessing stage loads the raw CSVs, normalizes field types and identifiers, checks required tables and relationships, parses policy records, and builds solver-ready mappings. It does not rewrite the original CSV files.

### 11.2 Run the complete standalone optimization pipeline

After importing V4, run this from the repository root with the same database URL:

```python
from engine.constraints import build_optimization_problem
from engine.evaluation import run_complete_system, export_final_reports

problem = build_optimization_problem(database_url="sqlite:///./engine-v4.db", dataset_version="v4")
print(problem.summary())

result = run_complete_system(problem, enable_targeted_refinement=True)
print("Success:", result.is_successful)
print("Overall status:", result.overall_status)
print("Timetable status:", result.timetable_status)
print("Allocation status:", result.allocation_status)
print("Validation:", result.validation.is_valid)

paths = export_final_reports(result, output_dir="engine/outputs/phase7-v4")
print(paths)
```

You can also run the engine test suite from the repository root:

```bash
python -m pytest -v engine/tests/
```

The standalone engine pipeline writes phase-specific artifacts under `engine/outputs/` when its exporters are invoked, and the final evaluation exporter writes a consolidated JSON report plus CSV validation and metric tables. See `engine/docs/` for the detailed data dictionary, constraint formulation, timetable-generation notes, allocation design, and validation reports.

> **Dataset/API distinction:** The backend's REST import endpoints currently accept individual `students`, `courses`, `registrations`, and `rooms` CSV/XLSX imports with the backend's API column schema. They are not a direct ZIP importer for all 14 V4 source tables. The standalone `engine/` importer is the repository component that knows how to preprocess and transactionally import the complete 14-table V4 dataset into its own schema.

---

## 14. API and Developer Workflow

### API documentation

With the backend running, use Swagger at `http://localhost:8000/api/v1/docs`. The API is versioned under `/api/v1`.

Major endpoint groups include:

| Area | Router / route group | Purpose |
|---|---|---|
| Health | `/health` | Liveness and database readiness |
| Authentication | `/auth` | Bootstrap, login, refresh, logout, current user, password changes |
| Users and roles | `/users`, `/roles` | User lifecycle and role/permission management |
| Departments | `/departments` | Department records |
| Academics | `/academics` | Semesters, students, courses, and registrations |
| Resources | `/resources` | Rooms, seats, faculty, and teaching assistants |
| Availability | `/availability` | Personnel and room availability |
| Policies | `/policies` | Institutional scheduling and staffing policies |
| Imports | `/imports` | Supported CSV/XLSX entity imports and import-job status |
| Exports | `/exports` | Generated timetable and allocation exports |
| Audit | `/audit` | Audit trail access |
| Scheduling | `/scheduling` and schedule-version routes | Schedule jobs, lifecycle, validation, publishing, repair and what-if |
| Student portal | `/public/seat-lookup` and portal routes | Published schedule seat lookup and authenticated portal operations |

Always use the live OpenAPI schema as the source of truth for request payloads, permissions, and exact route parameters.

### Backend schedule lifecycle

The backend README describes this lifecycle:

1. Submit `POST /api/v1/scheduling/jobs` to request schedule generation.
2. Receive a job ID and poll its status, or obtain a single-use event-stream ticket for progress events.
3. On a successful solver run, persist assignments and run independent validation.
4. Make a schedule version publishable only after validation passes.
5. Publishing runs validation again and locks the version.
6. Use a validated or published version as a baseline for repair and what-if scenario runs.

The current backend worker uses FastAPI in-process background tasks. This is appropriate for a single local API process, but it is not a durable multi-worker queue: production deployments that require restart recovery or multiple API workers should use a persistent job queue.

### Frontend development commands

From `Frontend/`:

```bash
npm run dev       # Vite development server on port 3000
npm run build     # Production build
npm run preview   # Preview the production build
npm run lint      # TypeScript type-check (tsc --noEmit)
```

---

## 15. Tests and Quality Checks

### Backend tests

From `Backend/` with its virtual environment active:

```bash
pytest
ruff check app tests
```

The backend test tree covers:

- Unit configuration checks
- Database migrations and health
- Institutional CRUD workflows
- Schedule lifecycle and independent validation
- CP-SAT solver stages
- Authentication tokens and user lifecycle authorization
- Endpoint permission coverage
- Import/export security and audit behavior
- Public seat-lookup security

### Standalone engine tests

From the repository root with engine dependencies installed:

```bash
python -m pytest -v engine/tests/
```

The engine suite covers dataset inspection, preprocessing, validators, database import, constraint construction, feasibility, timetable scheduling, resource allocation, and evaluation.

### Frontend type-check and production build

From `Frontend/`:

```bash
npm run lint
npm run build
```

A successful build confirms that the frontend compiles; it does not by itself prove that the backend is reachable or that a generated schedule satisfies every institutional constraint. Use the independent solver validation and integration tests for those guarantees.

---

## 16. Outputs and Reports

The system is designed to produce the following operational artifacts:

| Output | Contents |
|---|---|
| Examination timetable | Day-wise and session-wise schedule with course/exam identifiers, departments, semesters, dates, and times |
| Classroom allocation | Room-wise examinations, department composition, student counts, capacity, and occupancy |
| Student seating plan | Student ID, examination, room, seat ID, row, and column |
| Faculty duty roster | Regular invigilators, reserve duties, and sick-room assignments |
| TA duty roster | Room-level TA assignments and individual workload totals |
| Validation report | Mandatory checks, violation categories, findings, and explanations |
| Optimization metrics | Preparation gaps, utilization, workload fairness, solver timings, and quality measures |
| Scenario diff | Changes to timetable, room, seat, faculty, and TA assignments compared with a baseline |

The standalone engine has deterministic phase exporters. The resource-allocation phase writes room, seating, faculty, reserve, sick-room, TA, and summary artifacts under `engine/outputs/phase6/` by default. The final evaluation phase exports `final_report.json`, `validation_checks.csv`, and `optimization_metrics.csv`.

---

## 17. Important Design Decisions

### 15.1 Hard constraints are not traded for a prettier score

Mandatory correctness is a gate. Optimization objectives improve a valid plan but cannot justify a student clash, over-capacity room, invalid seat adjacency, or unavailable invigilator.

### 15.2 Staged solving improves explainability

Timetable, rooms, seats, faculty, and TAs are distinct but dependent subproblems. Staging makes the pipeline easier to test and helps locate the source of infeasibility.

### 15.3 Independent validation protects the publish boundary

The validator does not simply trust the solver's claimed result. It checks the generated assignments against the underlying institutional data and policies. In the backend lifecycle, validation is required before publishing and is run again at publish time.

### 15.4 Policy is data, not a hard-coded institution

The platform exposes policy configuration and the engine derives constraints from institutional records. The supplied V4 policy is a default test profile, not the only supported institution profile.

### 15.5 Determinism and traceability

The solver pipeline accepts a seed and records solver statuses, stage timings, dataset checksums/metadata, and structured findings. This helps reproduce runs and compare alternatives.

### 15.6 Separate demo mode and live API mode

The frontend makes the development seed adapter explicit rather than silently pretending that browser-local data is persisted backend data. This makes demos convenient while preserving a clear path to the live API.

---

## 18. Current Scope and Known Integration Boundaries

This section is intentionally explicit so evaluators and contributors can distinguish implemented repository components from future integration work.

1. **There are two solver code paths.** `Backend/app/solvers/` is the staged solver used by the FastAPI scheduling workflow. `engine/` is a separate, more extensively documented data/constraint/timetable/allocation/evaluation pipeline. They share the OR-Tools approach and domain rules, but they are not currently one shared Python package or one single runtime pipeline.
2. **The frontend has two data modes.** Development Seed runs against local synthetic state and a browser-side scheduling adapter. Live API mode uses the FastAPI base URL. The two modes should not be conflated when presenting persisted data or solver results.
3. **The backend ZIP importer is not the V4 full-dataset importer.** The REST importer supports individual students, courses, registrations, and rooms in its own schema. Full V4 ingestion is implemented by the standalone engine preprocessing/import modules.
4. **The backend README marks authenticated user portals and dashboard statistics as pending.** The frontend contains dashboard and portal screens, but the backend traceability table does not claim those server-side capabilities as complete.
5. **Backend schedule jobs are in-process.** They are not restart-safe or cross-worker durable until moved to a persistent queue.
6. **The backend's local CORS example may be stale.** The frontend Vite script uses port 3000. Configure backend CORS for `http://localhost:3000` and `http://127.0.0.1:3000` when running locally.
7. **The source dataset does not include a reference answer.** A successful result must be generated and validated; there is no supplied expected timetable or duty roster to compare against.

These boundaries do not reduce the value of the implemented modules; they clarify which path is being demonstrated and where future integration can make the product more cohesive.

---

## 19. Troubleshooting

### `npm ERR! enoent ... Frontend/package.json`

You are not in the `Frontend` directory or the ZIP has an extra outer folder. Run:

```powershell
cd path\to\Neural_Nexus-main\Frontend
Get-ChildItem package.json
npm install
```

The `package.json` is inside `Frontend/`, not at the repository root.

### `npm run dev` starts but the API is unreachable

1. Confirm the backend is running on port `8000`.
2. Open `http://localhost:8000/api/v1/health`.
3. Confirm `Frontend/.env` contains `VITE_API_BASE_URL=http://localhost:8000/api/v1`.
4. Restart Vite after changing `.env` values.
5. Confirm backend CORS includes the Vite origin on port `3000`.
6. In the UI, select **Live API** only when the backend is running; otherwise use **Development Seed** for a frontend-only demo.

### Browser reports a CORS error

Set this in `Backend/.env`:

```dotenv
CORS_ALLOWED_ORIGINS=["http://localhost:3000","http://127.0.0.1:3000"]
```

Restart Uvicorn after changing backend environment variables.

### Login fails in Live API mode

- Verify the backend health endpoint first.
- Create the first administrator using `/api/v1/auth/bootstrap` if the database is new.
- Use the exact email and password created during bootstrap.
- Check the API response in the browser network panel and the backend terminal for the actual error.

### Alembic cannot connect to the database

- For the SQLite path, verify `DATABASE_URL=sqlite:///./examsync.db` in `Backend/.env`.
- For Docker Compose, ensure Docker Desktop is running and the Compose database health check passes.
- Run `alembic upgrade head` from inside `Backend/` with the backend virtual environment active.

### OR-Tools installation fails

- Use a supported 64-bit Python version (Python 3.11+ is declared for the backend).
- Upgrade pip: `python -m pip install --upgrade pip`.
- Install dependencies in a clean virtual environment rather than mixing global Python packages.

### Engine cannot find the V4 dataset

- Extract the ZIP so the 14 CSV files are directly inside `data/v4/`.
- Ensure the path passed to `preprocess_dataset(dataset_dir=...)` points to that directory.
- Do not pass the ZIP path to the CSV loader.

### Solver returns infeasible or unknown

- Read the structured findings and stage status before changing policies.
- Check active slot count and examination duration eligibility.
- Check aggregate and per-slot room capacity, including accessible ground-floor capacity.
- Check room and personnel availability matrices.
- Check exact faculty quotas, reserve coverage, TA demand, and workload limits.
- Distinguish `INFEASIBLE` (no solution under the modeled constraints) from `UNKNOWN` (the solver did not prove a result within its configured limit).
- Do not publish a result unless independent validation passes.

---

## 20. Roadmap

Potential next steps to strengthen ExamSync as a deployable institutional product:

- Unify the standalone `engine/` pipeline and backend solver contracts behind a single shared optimization service.
- Add a durable worker queue for schedule jobs, retries, and restart recovery.
- Complete authenticated student/faculty portals and server-backed dashboard aggregates.
- Provide a first-class V4-style multi-table import wizard with schema mapping, preview, validation, and transactional import.
- Add downloadable, institution-branded timetable, seating, and duty-roster bundles.
- Add richer scenario comparison, explainable constraint diagnostics, and policy impact previews.
- Add deployment hardening, observability, backups, and load testing against larger institutional datasets.

---

## Acknowledgements

Built for the **ExamSync — Intelligent Examination Scheduling and Resource Management** hackathon challenge. The functional scope and mandatory constraints are based on the supplied ExamSync problem statement; the supplied V4 synthetic dataset provides the initial institutional test environment.

---

**ExamSync — A feasible timetable is only the beginning. A verified examination operation is the goal.**
