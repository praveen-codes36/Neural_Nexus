import time
from collections.abc import Callable

from app.solvers.faculty_solver import solve_faculty_duties
from app.solvers.precheck import run_prefeasibility_check
from app.solvers.room_solver import solve_rooms
from app.solvers.seating_solver import solve_seating
from app.solvers.ta_solver import solve_ta_duties
from app.solvers.timetable_solver import solve_timetable
from app.solvers.types import PipelineResult, SolverDataset


def run_solver_pipeline(
    dataset: SolverDataset,
    *,
    seed: int = 42,
    on_stage: Callable[[str, str], None] | None = None,
) -> PipelineResult:
    """Execute Stages 1–6 deterministically and return a structured PipelineResult."""
    result = PipelineResult(
        status="RUNNING",
        seed=seed,
        dataset_checksum=dataset.dataset_checksum,
    )

    def _notify(stage: str, msg: str) -> None:
        if on_stage is not None:
            on_stage(stage, msg)

    # Stage 1: Pre-feasibility
    _notify("PRECHECK", "Running mathematical pre-feasibility checks")
    t0 = time.perf_counter()
    precheck_findings = run_prefeasibility_check(dataset)
    result.stage_timings["PRECHECK"] = round(time.perf_counter() - t0, 4)
    if precheck_findings:
        result.status = "INFEASIBLE"
        result.findings = precheck_findings
        return result

    # Stage 2: Timetable
    _notify("TIMETABLE", "Solving exam timetable")
    t0 = time.perf_counter()
    exam_assignments, tt_status, tt_findings = solve_timetable(dataset, seed=seed)
    result.stage_timings["TIMETABLE"] = round(time.perf_counter() - t0, 4)
    result.solver_statuses["TIMETABLE"] = tt_status
    if exam_assignments is None:
        result.status = "INFEASIBLE"
        result.findings = tt_findings
        return result
    result.exam_assignments = exam_assignments

    # Stage 3: Room Allocation
    _notify("ROOM_ALLOCATION", "Allocating rooms and accessibility capacity")
    t0 = time.perf_counter()
    room_allocs, rm_status, rm_findings = solve_rooms(dataset, exam_assignments, seed=seed)
    result.stage_timings["ROOM_ALLOCATION"] = round(time.perf_counter() - t0, 4)
    result.solver_statuses["ROOM_ALLOCATION"] = rm_status
    if room_allocs is None:
        result.status = "INFEASIBLE"
        result.findings = rm_findings
        return result
    result.room_assignments = room_allocs

    # Stage 4: Seating Allocation
    _notify("SEATING", "Solving seat matrix with department adjacency separation")
    t0 = time.perf_counter()
    seats, st_status, st_findings = solve_seating(dataset, room_allocs, seed=seed)
    result.stage_timings["SEATING"] = round(time.perf_counter() - t0, 4)
    result.solver_statuses["SEATING"] = st_status
    if seats is None:
        result.status = "INFEASIBLE"
        result.findings = st_findings
        return result
    result.seat_assignments = seats

    # Stage 5: Faculty Duties
    _notify("FACULTY_ALLOCATION", "Assigning faculty invigilators and reserves")
    t0 = time.perf_counter()
    fac_duties, fac_status, fac_findings = solve_faculty_duties(dataset, room_allocs, seed=seed)
    result.stage_timings["FACULTY_ALLOCATION"] = round(time.perf_counter() - t0, 4)
    result.solver_statuses["FACULTY_ALLOCATION"] = fac_status
    if fac_duties is None:
        result.status = "INFEASIBLE"
        result.findings = fac_findings
        return result
    result.faculty_assignments = fac_duties

    # Stage 6: TA Duties
    _notify("TA_ALLOCATION", "Assigning teaching assistants")
    t0 = time.perf_counter()
    ta_duties, ta_status, ta_findings = solve_ta_duties(
        dataset, room_allocs, exam_assignments, seed=seed
    )
    result.stage_timings["TA_ALLOCATION"] = round(time.perf_counter() - t0, 4)
    result.solver_statuses["TA_ALLOCATION"] = ta_status
    if ta_duties is None:
        result.status = "INFEASIBLE"
        result.findings = ta_findings
        return result
    result.ta_assignments = ta_duties

    result.status = "SUCCEEDED"
    return result
