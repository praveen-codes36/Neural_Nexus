# EXAMSYNC
### Intelligent Examination Scheduling & Resource Management Platform

<p align="center">
  <strong>From Examination Chaos to a Verified, Resource-Aware Campus Plan.</strong>
</p>

<p align="center">
  Plan Intelligently · Allocate Fairly · Validate Independently · Publish Confidently
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-EdTech-2563EB?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Optimization-Google%20OR--Tools-16A34A?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Backend-FastAPI-009688?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Frontend-React-61DAFB?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Language-TypeScript-3178C6?style=for-the-badge" />
</p>

---

## The Vision

Universities coordinate thousands of students, hundreds of examinations, limited classrooms, faculty members, teaching assistants and accessibility requirements.

A single scheduling decision can affect the entire examination operation.

**ExamSync** is an intelligent examination operations platform designed to coordinate this complexity through constraint-based optimization, centralized institutional data management and independent validation.

Instead of treating examination management as a collection of disconnected spreadsheets, ExamSync approaches it as one interconnected resource-allocation problem.

<details>
<summary><strong>What does ExamSync coordinate?</strong></summary>

- Examination timetable generation
- Student conflict prevention
- Classroom and capacity allocation
- Individual student seating
- Department-based seating separation
- Faculty and reserve duty assignment
- Teaching assistant allocation
- Accessibility-aware planning
- Dedicated sick-room coverage
- Independent schedule validation
- Schedule publication and version management
- Scenario repair and operational reporting

</details>

---

## Table of Contents

- [01. The Problem](#01-the-problem)
- [02. The ExamSync Solution](#02-the-examsync-solution)
- [03. Dataset at a Glance](#03-dataset-at-a-glance)
- [04. Platform Capabilities](#04-platform-capabilities)
- [05. How ExamSync Works](#05-how-examsync-works)
- [06. Optimization Engine](#06-optimization-engine)
- [07. System Architecture](#07-system-architecture)
- [08. Technology Stack](#08-technology-stack)
- [09. User Roles and Access Control](#09-user-roles-and-access-control)
- [10. Interactive Campus Visualization](#10-interactive-campus-visualization)
- [11. Project Structure](#11-project-structure)
- [12. Getting Started](#12-getting-started)
- [13. Running the Optimization Engine](#13-running-the-optimization-engine)
- [14. API and Developer Workflow](#14-api-and-developer-workflow)
- [15. Testing and Quality Assurance](#15-testing-and-quality-assurance)
- [16. Reports and Outputs](#16-reports-and-outputs)
- [17. Engineering Principles](#17-engineering-principles)
- [18. Current Scope and Integration Boundaries](#18-current-scope-and-integration-boundaries)
- [19. Roadmap](#19-roadmap)
- [20. Acknowledgements](#20-acknowledgements)

---

# 01. The Problem

An examination timetable is not simply a list of courses, dates and classrooms.

It is a tightly coupled optimization problem involving:

| Resource | Scheduling challenge |
|---|---|
| Students | Prevent overlapping examinations |
| Courses | Assign eligible examination slots |
| Classrooms | Respect capacity and availability |
| Physical seats | Prevent prohibited adjacent seating |
| Departments | Enforce department-mixing requirements |
| Faculty | Respect availability and duty quotas |
| Teaching Assistants | Meet staffing requirements fairly |
| Accessibility | Allocate suitable accessible locations |
| Emergency facilities | Maintain sick-room availability and coverage |
| Institutional policies | Coordinate multiple mandatory rules |

### Why traditional planning becomes difficult

A faculty member becomes unavailable. A classroom is taken out of service. An examination duration changes. A student requires a ground-floor seat.

One modification can affect multiple connected assignments.

Manual scheduling becomes increasingly difficult to maintain, verify and update as institutional complexity grows.

**The fundamental challenge is not just finding a timetable. It is finding a feasible, coordinated and independently verifiable examination plan.**

---

# 02. The ExamSync Solution

ExamSync transforms institutional examination data and configurable policies into a coordinated examination plan.

Its architecture separates the overall problem into interconnected stages:

1. Institutional data ingestion and validation.
2. Pre-feasibility analysis.
3. Conflict-free timetable generation.
4. Classroom allocation.
5. Physical seat assignment.
6. Faculty and reserve allocation.
7. Teaching assistant allocation.
8. Independent schedule validation.
9. Review, reporting and publication.

### The central design principle

<p align="center">
  <strong>Feasibility First. Optimization Second. Independent Validation Always.</strong>
</p>

A high-quality schedule must satisfy every mandatory constraint before its optimization score becomes relevant.

If the available resources cannot satisfy the constraints, ExamSync should report the bottleneck rather than silently produce an invalid plan.

---

# 03. Dataset at a Glance

ExamSync's initial evaluation environment uses the supplied **Exam Hackathon Dataset V4**, a synthetic institutional dataset.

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
| Institutional source tables | 14 CSV files |

### Dataset characteristics

- Compulsory courses only.
- No elective or backlog examinations.
- Cohorts take approximately 4–6 compulsory courses.
- Availability matrices define slot-level availability.
- TA workload fairness uses a maximum workload difference of one duty.
- The sick room is excluded from ordinary classroom seating capacity.
- Seat identifiers are interpreted together with their room identifiers.

### Source tables

`departments.csv`, `cohorts.csv`, `students.csv`, `subjects.csv`, `registrations.csv`, `personnel.csv`, `personnel_availability.csv`, `personnel_unavailability.csv`, `rooms.csv`, `room_availability.csv`, `seats.csv`, `slots.csv`, `exam_days.csv` and `policy.csv`.

> The supplied dataset is a test environment, not a hard-coded answer key. Timetables and resource assignments are generated from input records and policy configuration.

---

# 04. Platform Capabilities

## 4.1 Institutional Data Management

- Manage departments, semesters, students, courses and registrations.
- Maintain faculty and teaching assistant records.
- Manage classroom capacity, floors, accessibility and physical seating layouts.
- Configure personnel and room availability.
- Import supported CSV and Excel records.
- Maintain institutional policies independently of solver source code.

## 4.2 Intelligent Examination Scheduling

- Generate day-wise and session-wise examination timetables.
- Schedule every required examination exactly once.
- Prevent overlapping examinations for students.
- Respect examination windows and duration requirements.
- Optimize preparation gaps between examinations.
- Balance examination load across eligible slots.
- Expose solver status and infeasibility findings.

## 4.3 Classroom and Seat Allocation

- Allocate rooms based on actual usable capacity.
- Respect room availability and physical seat layouts.
- Ensure every active regular room contains students from at least two departments.
- Prevent horizontally and vertically adjacent occupied seats from containing students from the same department.
- Assign a unique physical seat to each registered student for each examination.
- Support accessible ground-floor allocation.
- Provide room-level and seat-level visualization.

## 4.4 Faculty and Reserve Allocation

- Assign required invigilators to active regular classrooms.
- Respect faculty availability and designation-based quotas.
- Prevent simultaneous duties.
- Allocate reserve faculty according to institutional policy.
- Provide dedicated sick-room coverage.
- Report individual workload distribution.

## 4.5 Teaching Assistant Allocation

- Calculate TA demand from configured staffing policies.
- Apply the V4 default of one TA per 20 seats, rounded up.
- Respect TA availability.
- Prevent simultaneous assignments.
- Avoid assigning a TA during their own examination when linked to a student record.
- Minimize workload imbalance within the configured tolerance.

## 4.6 Accessibility and Emergency Coverage

- Respect ground-floor accessibility requirements.
- Allocate appropriate accessible classrooms.
- Keep dedicated emergency facilities separate from regular classroom capacity.
- Maintain sick-room coverage during active examination sessions.

## 4.7 Validation and Operational Reporting

- Pre-feasibility checks.
- Timetable completeness validation.
- Student conflict validation.
- Room-capacity validation.
- Seat uniqueness and adjacency validation.
- Faculty and TA duty validation.
- Accessibility checks.
- Workload fairness checks.
- Validation findings and resource-shortage reports.
- Controlled schedule publication.

## 4.8 Scenario Repair

The platform includes schedule-version lifecycle and scenario-oriented workflows.

Changes such as room unavailability, faculty unavailability or policy modifications can be evaluated against a baseline.

A repair proposal can be reviewed through its assignment differences and validation results before a replacement schedule is published.

---

# 05. How ExamSync Works

## End-to-End Scheduling Pipeline

```mermaid
flowchart TD
    A["Institutional Data + Policies"] --> B["Import and Normalize"]
    B --> C["Data Validation"]
    C --> D["Pre-Feasibility Analysis"]

    D -->|"Invalid input / shortage"| X["Explain Findings"]

    D -->|"Candidate feasible"| E["Build Constraint Model"]

    E --> F["1. Timetable Generation"]
    F --> G["2. Classroom Allocation"]
    G --> H["3. Seat Assignment"]
    H --> I["4. Faculty and Reserve Duties"]
    I --> J["5. TA Allocation"]

    J --> K["Independent Validation"]

    K -->|"Validation Failed"| X
    K -->|"All mandatory checks pass"| L["Coordinator Review"]

    L --> M["Publish Validated Schedule"]
```

### Stage 1 — Data Preparation

Institutional data is imported, normalized and checked for missing relationships, invalid identifiers and inconsistent records.

### Stage 2 — Pre-Feasibility

The system evaluates resource bounds, examination slots, accessible capacity, room availability, staffing and other known constraints before optimization.

### Stage 3 — Timetable Generation

The optimization engine assigns examinations to eligible time slots while preventing student conflicts.

### Stage 4 — Classroom Allocation

Examinations are assigned to available rooms while respecting usable capacity and accessibility requirements.

### Stage 5 — Physical Seating

Students receive unique seats, with department-based adjacency restrictions applied to occupied neighbouring seats.

### Stage 6 — Staff Allocation

Faculty, reserve personnel and teaching assistants are assigned according to availability, coverage, quota and fairness rules.

### Stage 7 — Independent Validation

The resulting plan is checked independently against mandatory constraints.

### Stage 8 — Review and Publication

The coordinator reviews the schedule, validation findings and operational reports. Publication is permitted only after mandatory validation succeeds.

## What happens if no solution exists?

ExamSync distinguishes between different solver outcomes:

- `OPTIMAL`: An optimal solution was found for the modeled objective.
- `FEASIBLE`: A valid solution was found, but optimality was not proven.
- `INFEASIBLE`: No solution exists under the modeled constraints.
- `UNKNOWN`: The solver did not establish feasibility or infeasibility within its configured limits.
- `MODEL_INVALID`: The optimization model itself is invalid.

The system should not present an unsuccessful or unvalidated result as a successful published schedule.

---

# 06. Optimization Engine

ExamSync uses **Google OR-Tools CP-SAT**, a constraint-programming solver for combinatorial optimization problems.

Instead of relying on predefined timetable templates, the engine constructs decision variables, mandatory constraints and optimization objectives from institutional data and policies.

## 6.1 Decision Variables

Let:

\[
x_{c,s} =
\begin{cases}
1 & \text{if course }c\text{ is assigned to slot }s\\
0 & \text{otherwise}
\end{cases}
\]

Every required course must be scheduled exactly once:

\[
\sum_{s \in S}x_{c,s}=1
\]

If two courses share students, they cannot occupy the same examination slot:

\[
x_{c_1,s}+x_{c_2,s}\leq 1
\]

These constraints form part of the timetable model.

## 6.2 Hard Constraints vs Soft Objectives

| Hard constraints | Soft objectives |
|---|---|
| No student clashes | Maximize preparation gaps |
| Every examination scheduled once | Improve room utilization |
| Room capacity respected | Reduce unnecessary room activation |
| Room availability respected | Reduce clustered faculty duties |
| Unique student seats | Balance staff workloads |
| Department adjacency rules | Improve slot balance |
| Faculty availability | Improve operational robustness |
| TA coverage | Improve fairness |
| Accessibility requirements | Improve schedule quality |

Hard constraints define whether a solution is valid.

Soft objectives help determine which valid solution is preferable.

## 6.3 Multi-Stage Optimization

```mermaid
flowchart TD
    A["Institutional Constraints"] --> B["CP-SAT Timetable Model"]
    B --> C["Find Feasible Timetable"]
    C --> D["Optimize Preparation Gaps"]
    D --> E["Room Allocation"]
    E --> F["Seat Allocation"]
    F --> G["Faculty Allocation"]
    G --> H["TA Allocation"]
    H --> I["Independent Validation"]
    I --> J["Quality Metrics and Reports"]
```

In the standalone engine, timetable preparation-gap optimization uses staged objectives: first seeking the best achievable minimum gap, then improving weighted gaps and slot balance while preserving that minimum.

The resource allocator handles rooms, seating and staffing after receiving the timetable.

The FastAPI backend also has its own staged solver pipeline. These are separate code paths at present.

## 6.4 Institutional Policy Defaults

The V4 challenge profile defines the following faculty duty quotas:

| Faculty designation | Regular duties | Reserve duties |
|---|---:|---:|
| Professor | 1 | 0 |
| Associate Professor | 3 | 1 |
| Assistant Professor | 4 | 2 |

Additional V4 defaults:

- One TA per 20 seats, rounded up.
- Maximum TA workload difference of one duty.

These values are configurable policy defaults, not universal rules for every institution.

---

# 07. System Architecture

ExamSync separates presentation, application logic, optimization and persistence into distinct architectural layers.

## 7.1 High-Level Architecture

```mermaid
flowchart TB

    subgraph FRONTEND["PRESENTATION LAYER"]
        UI["React + TypeScript"]
        STATE["Zustand"]
        QUERY["TanStack Query"]
        THREE["Three.js / React Three Fiber"]
    end

    subgraph BACKEND["APPLICATION LAYER"]
        API["FastAPI REST API"]
        AUTH["Authentication + RBAC"]
        SERVICES["Domain Services"]
        IMPORT["Import Services"]
        EXPORT["Export Services"]
        LIFECYCLE["Schedule Lifecycle"]
    end

    subgraph ENGINE["OPTIMIZATION LAYER"]
        PRE["Pre-Feasibility"]
        TIME["Timetable Solver"]
        ROOM["Room Allocation"]
        SEAT["Seat Allocation"]
        STAFF["Faculty + TA Allocation"]
        VALID["Independent Validator"]

        PRE --> TIME
        TIME --> ROOM
        ROOM --> SEAT
        SEAT --> STAFF
        STAFF --> VALID
    end

    subgraph DATA["PERSISTENCE LAYER"]
        DB[("SQLite / PostgreSQL")]
        AUDIT["Audit Records"]
        VERSIONS["Schedule Versions"]
    end

    UI <--> API
    STATE <--> UI
    QUERY <--> UI
    THREE <--> UI

    API --> AUTH
    AUTH --> SERVICES
    SERVICES --> DB
    API --> IMPORT
    API --> EXPORT
    API --> LIFECYCLE

    LIFECYCLE --> PRE
    LIFECYCLE <--> DB
    VALID --> VERSIONS
    VERSIONS --> DB
    API --> AUDIT
    AUDIT --> DB
```

## 7.2 Backend and Standalone Engine

The repository contains two optimization code paths:

**FastAPI backend solver**

- Integrated with backend scheduling lifecycle operations.
- Executes staged timetable and resource allocation.
- Uses independent validation before publication.

**Standalone `engine/` pipeline**

- Loads the complete V4 dataset.
- Normalizes institutional records.
- Builds an optimization problem.
- Executes timetable generation and resource allocation.
- Produces independent validation and evaluation reports.

They use the same overall constraint-optimization approach, but are not yet a single shared runtime pipeline.

## 7.3 Backend Responsibilities

| Module | Responsibility |
|---|---|
| `api/routers/` | REST API endpoints |
| `models/` | SQLAlchemy database models |
| `schemas/` | Pydantic request and response schemas |
| `services/` | Business logic and workflows |
| `repositories/` | Database access |
| `solvers/` | CP-SAT scheduling stages |
| `validators/` | Independent schedule validation |
| `permissions/` | Role and permission definitions |
| `imports/` | CSV and XLSX ingestion |
| `exports/` | PDF and tabular reports |
| `audit/` | Audit event recording |

---

# 08. Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| Frontend | React 19 | Component-based UI |
| Language | TypeScript | Type safety |
| Build tooling | Vite | Development and production builds |
| Styling | Tailwind CSS 4 | Responsive design |
| Routing | React Router 7 | Application navigation |
| Client state | Zustand 5 | Application state |
| Server state | TanStack Query 5 | API data coordination |
| Forms | React Hook Form + Zod | Form management and validation |
| 3D visualization | Three.js, React Three Fiber, Drei | Campus and classroom visualization |
| Animation | Framer Motion | UI transitions |
| Charts | Recharts | Analytics and reporting |
| Backend | Python + FastAPI | REST APIs and business logic |
| Validation | Pydantic v2 | API schema validation |
| ORM | SQLAlchemy 2 | Database operations |
| Migrations | Alembic | Schema versioning |
| Optimization | Google OR-Tools CP-SAT | Constraint solving |
| Local database | SQLite | Local development |
| Deployment database | PostgreSQL 16 | Relational persistence |
| Data processing | Pandas, NumPy, OpenPyXL | Dataset ingestion |
| Authentication | Argon2, JWT | Password hashing and tokens |
| Testing | Pytest, HTTPX | Backend and API testing |
| Containerization | Docker, Docker Compose | Development environment |

**Important:** The core scheduling and allocation workflow is based on mathematical constraint optimization. It does not require a generative-AI API to generate timetables.

---

# 09. User Roles and Access Control

ExamSync is designed around role-based access control (RBAC).

| Role | Main responsibility |
|---|---|
| SUPER_ADMIN | Institutional administration and access configuration |
| COORDINATOR | Examination planning, validation and publication |
| DEPT_COORDINATOR | Authorized department-level operations |
| FACULTY | Assigned examination duties |
| TEACHING_ASSISTANT | Assigned TA duties |
| STUDENT | Personal published examination and seat information |
| AUDITOR | Authorized read-only inspection |
| PUBLIC | Access to explicitly public information and permitted lookup functions |

### Security model

Authentication verifies identity.

Authorization determines which actions and records that identity can access.

Permissions must be enforced by the backend, not merely by hiding buttons in the frontend.

The intended model includes ownership checks, department scope, role permissions and schedule-state restrictions.

---

# 10. Interactive Campus Visualization

ExamSync includes frontend experiences for examining rooms and seating layouts, including 2D and 3D visualization capabilities.

The 3D visualization layer uses:

- Three.js
- React Three Fiber
- Drei

### Intended visual navigation

```mermaid
flowchart LR
    A["Campus Building"] --> B["Select Floor"]
    B --> C["Select Examination Room"]
    C --> D["Inspect Seating Layout"]
    D --> E["Find Assigned Seat"]
```

### Visualization capabilities

- Building and floor navigation.
- Examination-room identification.
- Classroom layout inspection.
- Seat arrangement visualization.
- Accessibility-area representation.
- Room occupancy information.

The 3D layer is a visual representation of examination infrastructure; allocation decisions remain governed by backend data and scheduling constraints.

---

# 11. Project Structure

```text
Neural_Nexus-main/
│
├── Backend/
│   ├── app/
│   │   ├── api/
│   │   ├── audit/
│   │   ├── core/
│   │   ├── exports/
│   │   ├── imports/
│   │   ├── models/
│   │   ├── permissions/
│   │   ├── repositories/
│   │   ├── schemas/
│   │   ├── services/
│   │   ├── solvers/
│   │   ├── validators/
│   │   └── main.py
│   │
│   ├── alembic/
│   ├── tests/
│   ├── Dockerfile
│   ├── docker-compose.yml
│   ├── pyproject.toml
│   └── requirements.txt
│
├── Frontend/
│   ├── src/
│   │   ├── app/
│   │   ├── components/
│   │   ├── features/
│   │   ├── hooks/
│   │   ├── lib/
│   │   ├── services/
│   │   ├── store/
│   │   ├── types/
│   │   └── utils/
│   │
│   ├── .env.example
│   └── package.json
│
├── engine/
│   ├── data/
│   ├── db/
│   ├── constraints/
│   ├── scheduling/
│   ├── allocation/
│   ├── evaluation/
│   ├── docs/
│   └── tests/
│
├── requirements.txt
└── README.md
```

---

# 12. Getting Started

## Prerequisites

- Python 3.11 or newer.
- Python 3.12 recommended.
- Node.js 20.19+ or 22.12+ recommended.
- npm.
- Git.
- Docker Desktop (optional).

## 12.1 Clone the repository

```bash
git clone <YOUR_REPOSITORY_URL>
cd Neural_Nexus-main
```

## 12.2 Start the backend

From the repository root:

```bash
cd Backend

python3.12 -m venv .venv
source .venv/bin/activate

python -m pip install --upgrade pip
pip install -r requirements.txt

cp .env.example .env
```

On Windows PowerShell, use:

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1

python -m pip install --upgrade pip
pip install -r requirements.txt

Copy-Item .env.example .env
```

Configure the local environment in `Backend/.env`:

```dotenv
APP_ENV=development
DEBUG=false
API_V1_PREFIX=/api/v1

DATABASE_URL=sqlite:///./examsync.db

CORS_ALLOWED_ORIGINS=["http://localhost:3000","http://127.0.0.1:3000"]

JWT_SECRET_KEY=replace-with-a-strong-secret-of-at-least-32-characters
```

Apply migrations:

```bash
alembic upgrade head
```

Start FastAPI:

```bash
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Backend endpoints:

| Resource | URL |
|---|---|
| API base | `http://localhost:8000/api/v1` |
| Swagger | `http://localhost:8000/api/v1/docs` |
| ReDoc | `http://localhost:8000/api/v1/redoc` |
| Health check | `http://localhost:8000/api/v1/health` |

## 12.3 Create the initial administrator

The backend exposes a one-time bootstrap endpoint for creating the initial SUPER_ADMIN.

Use your own credentials.

```bash
curl -X POST http://localhost:8000/api/v1/auth/bootstrap \
  -H "Content-Type: application/json" \
  -d '{
    "email": "admin@example.com",
    "full_name": "ExamSync Administrator",
    "password": "ReplaceThisWithAStrongPassword123!"
  }'
```

Use the credentials you created to sign in through the frontend.

## 12.4 Start the frontend

Open a second terminal:

```bash
cd Frontend

npm install
```

Create the environment file:

```bash
cp .env.example .env
```

Configure:

```dotenv
VITE_API_BASE_URL=http://localhost:8000/api/v1
```

Start Vite:

```bash
npm run dev
```

Open:

**http://localhost:3000**

## 12.5 Development Seed and Live API Modes

The frontend supports two data modes:

| Mode | Purpose |
|---|---|
| Development Seed | Explore the interface using deterministic synthetic browser-side data |
| Live API | Communicate with the FastAPI backend |

Use Live API for backend-connected demonstrations.

Use Development Seed for UI-only exploration.

These modes should not be confused when demonstrating database persistence or real backend-generated scheduling results.

## 12.6 Optional PostgreSQL with Docker

From `Backend/`:

```bash
docker compose up --build
```

Stop the stack:

```bash
docker compose down
```

To remove the Compose database volume as well:

```bash
docker compose down -v
```

**Warning:** Removing the volume deletes the database data stored in it.

---

# 13. Running the Optimization Engine

The standalone `engine/` pipeline supports preprocessing and importing the complete V4 dataset.

Extract the 14 source CSV files into:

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

Install the standalone engine dependencies from the repository root:

```bash
python -m venv .venv-engine
source .venv-engine/bin/activate

pip install -r requirements.txt
```

On Windows:

```powershell
python -m venv .venv-engine
.\.venv-engine\Scripts\Activate.ps1

pip install -r requirements.txt
```

## 13.1 Preprocess and import the dataset

```python
from engine.data.preprocessing import preprocess_dataset
from engine.db.importer import import_processed_dataset

processed = preprocess_dataset(
    dataset_dir="data/v4",
    output_dir="engine/data/processed/v4",
    docs_dir="engine/docs",
)

print("Dataset valid:", processed.validation.is_valid)
print(processed.validation.to_dict())

result = import_processed_dataset(
    processed,
    database_url="sqlite:///./engine-v4.db",
    mode="fail_if_exists",
)

print(result)
```

This process normalizes the source data, validates relationships and imports the processed dataset into the standalone engine database.

## 13.2 Execute the optimization pipeline

```python
from engine.constraints import build_optimization_problem
from engine.evaluation import run_complete_system, export_final_reports

problem = build_optimization_problem(
    database_url="sqlite:///./engine-v4.db",
    dataset_version="v4",
)

print(problem.summary())

result = run_complete_system(
    problem,
    enable_targeted_refinement=True,
)

print("Success:", result.is_successful)
print("Overall status:", result.overall_status)
print("Timetable status:", result.timetable_status)
print("Allocation status:", result.allocation_status)
print("Validation:", result.validation.is_valid)

paths = export_final_reports(
    result,
    output_dir="engine/outputs/phase7-v4",
)

print(paths)
```

Run engine tests:

```bash
python -m pytest -v engine/tests/
```

> **Important:** The full 14-table V4 importer belongs to the standalone engine. The backend REST import endpoints currently support individual entity imports and are not a direct ZIP importer for all V4 source tables.

---

# 14. API and Developer Workflow

The FastAPI backend exposes versioned endpoints under:

```text
/api/v1
```

Major endpoint groups:

| Endpoint group | Purpose |
|---|---|
| `/health` | Application health |
| `/auth` | Authentication and session operations |
| `/users` | User management |
| `/roles` | Roles and permissions |
| `/departments` | Department management |
| `/academics` | Semesters, students, courses and registrations |
| `/resources` | Rooms, seats, faculty and TAs |
| `/availability` | Room and personnel availability |
| `/policies` | Institutional policy management |
| `/imports` | Supported CSV/XLSX imports |
| `/exports` | Generated reports |
| `/audit` | Audit information |
| `/scheduling` | Scheduling and schedule lifecycle |
| `/public/seat-lookup` | Permitted public seat lookup |

Always consult the running OpenAPI documentation for the authoritative request schemas, route parameters and permissions.

## Schedule Lifecycle

```mermaid
sequenceDiagram
    participant C as Coordinator
    participant F as React Frontend
    participant A as FastAPI
    participant S as Solver Pipeline
    participant V as Validator
    participant D as Database

    C->>F: Request schedule generation
    F->>A: Submit scheduling job
    A->>D: Create schedule run
    A->>S: Execute scheduling pipeline
    S->>D: Persist candidate assignments
    S->>V: Validate candidate
    V->>D: Save validation findings
    A-->>F: Return job status
    F-->>C: Show progress and results

    C->>F: Review and publish
    F->>A: Publish request
    A->>V: Validate again
    V-->>A: Validation result
    A->>D: Publish eligible version
    A-->>F: Publication response
```

**Current implementation boundary:** Schedule jobs currently use FastAPI in-process background tasks. This supports the local execution path but does not provide durable restart recovery or distributed multi-worker job execution.

---

# 15. Testing and Quality Assurance

ExamSync uses separate testing paths for the backend, standalone engine and frontend.

## Backend

From `Backend/`:

```bash
pytest
ruff check app tests
```

Test coverage includes:

- API and domain operations.
- Authentication and authorization.
- Database operations and migrations.
- Scheduling lifecycle.
- Solver stages.
- Independent validation.
- Import/export behavior.
- Audit operations.
- Public seat-lookup security.

## Standalone Engine

From the repository root:

```bash
python -m pytest -v engine/tests/
```

Coverage includes:

- Dataset preprocessing.
- Relationship validation.
- Database imports.
- Constraint construction.
- Feasibility checks.
- Timetable generation.
- Resource allocation.
- Evaluation and reporting.

## Frontend

From `Frontend/`:

```bash
npm run lint
npm run build
```

A successful frontend build establishes compilation, not end-to-end integration or schedule correctness. Those require integration and validation tests.

---

# 16. Reports and Outputs

ExamSync is designed to generate operational artifacts that help coordinators inspect and communicate examination arrangements.

| Report | Information |
|---|---|
| Examination timetable | Day-wise and session-wise examination assignments |
| Classroom allocation | Room occupancy, capacity and department composition |
| Student seating plan | Student, examination, room and seat information |
| Faculty duty roster | Invigilator, reserve and sick-room assignments |
| TA duty roster | Room-level assignments and workload totals |
| Validation report | Mandatory checks, findings and violations |
| Optimization metrics | Preparation gaps, utilization and workload fairness |
| Scenario comparison | Differences from a baseline schedule |

The standalone engine includes phase-specific exporters and a consolidated evaluation report.

Typical outputs include:

```text
engine/outputs/
├── phase6/
└── phase7-v4/
    ├── final_report.json
    ├── validation_checks.csv
    └── optimization_metrics.csv
```

Exact generated files depend on the selected exporter and execution configuration.

---

# 17. Engineering Principles

ExamSync is built around six important engineering principles.

### 1. Correctness Before Optimization

A high optimization score cannot justify a student clash, an over-capacity room or an unavailable invigilator.

### 2. Independent Validation

The validator checks the candidate schedule against underlying institutional data and mandatory policies instead of simply trusting solver output.

### 3. Staged Optimization

Breaking timetable generation, room allocation, seating and staffing into stages improves modularity, testing and diagnosis.

### 4. Policy-Driven Design

Institutional rules should be configurable data, not assumptions embedded permanently in source code.

### 5. Traceability and Reproducibility

Solver statuses, execution information, structured findings and version history help compare and inspect scheduling runs.

### 6. Clear Separation of Demo and Live Data

Development Seed mode is explicitly separated from Live API mode to avoid presenting browser-side demo data as persisted institutional records.

---

# 18. Current Scope and Integration Boundaries

Technical transparency is an important part of this project.

The repository contains working modules and also has integration boundaries that should be understood before deployment.

| Area | Current scope |
|---|---|
| Backend optimization | Staged FastAPI solver pipeline |
| Standalone engine | Separate V4 preprocessing, optimization and evaluation pipeline |
| Frontend data modes | Development Seed and Live API |
| Full V4 ingestion | Supported by standalone engine importer |
| Backend entity imports | Individual supported CSV/XLSX imports |
| Dashboard aggregates | Some server-backed statistics remain pending |
| Authenticated portals | Some server-side portal operations remain pending |
| Schedule jobs | In-process FastAPI background tasks |
| Distributed execution | Requires a durable job-queue integration |
| Scenario workflows | Backend and frontend contract alignment remains an integration area |

### Important integration notes

1. The standalone engine and FastAPI solver are separate code paths.
2. Development Seed and Live API must not be presented as the same execution environment.
3. Full V4 dataset import is not the same as backend entity-level import.
4. Frontend dashboard and portal screens do not automatically imply that all corresponding backend endpoints are implemented.
5. In-process background jobs are not equivalent to a persistent distributed job queue.
6. A successful solver execution must still pass independent validation before publication.

These boundaries provide a clear basis for future engineering improvements.

---

# 19. Roadmap

ExamSync can evolve into a more comprehensive institutional examination-management platform through the following improvements.

- [ ] Unify the standalone optimization engine and FastAPI solver contracts.
- [ ] Integrate durable background workers and job recovery.
- [ ] Complete authenticated student, faculty and TA portals.
- [ ] Complete server-backed dashboard aggregates.
- [ ] Develop a first-class multi-table institutional import wizard.
- [ ] Improve scenario comparison and explainable constraint diagnostics.
- [ ] Introduce richer institutional analytics and monitoring.
- [ ] Expand multi-campus support.
- [ ] Improve deployment hardening, backup and recovery.
- [ ] Conduct larger-scale performance and load testing.

---

# 20. Acknowledgements

Built for the **ExamSync — Intelligent Examination Scheduling and Resource Management** hackathon challenge.

The project's functional scope and mandatory constraints are based on the supplied examination problem statement. The Exam Hackathon Dataset V4 provides the initial synthetic institutional test environment.

---

<p align="center">
  <h2>EXAMSYNC</h2>
  <strong>A feasible timetable is only the beginning.</strong>
  <br/>
  A verified examination operation is the goal.
  <br/><br/>
  <em>Plan Intelligently. Allocate Fairly. Validate Independently.</em>
</p>

<p align="center">
  Built to make examination management smarter, more transparent and more reliable.
</p>
