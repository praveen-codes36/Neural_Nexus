from datetime import UTC, datetime, timedelta
from unittest.mock import Mock

import pytest
from sqlalchemy.orm import Session, sessionmaker

from app import tasks
from app.models.academic import Semester
from app.models.schedule import RunStatus, ScheduleRun
from app.services.schedule_service import (
    ScheduleDispatchError,
    dispatch_schedule_run,
    execute_schedule_run,
)


def test_worker_claims_expired_run_once_and_ignores_active_lease(
    test_db_session: Session,
) -> None:
    now = datetime.now(UTC)
    semester = Semester(
        code="WORKER26",
        name="Worker Test Semester",
        start_date=now.date(),
        end_date=(now + timedelta(days=30)).date(),
    )
    test_db_session.add(semester)
    test_db_session.flush()
    run = ScheduleRun(
        semester_id=semester.id,
        random_seed=42,
        status=RunStatus.RUNNING.value,
        current_stage="SOLVER",
        worker_attempts=1,
        worker_lease_expires_at=now + timedelta(minutes=5),
    )
    test_db_session.add(run)
    test_db_session.commit()
    run_id = run.id
    bind = test_db_session.get_bind()

    execute_schedule_run(bind, run_id)
    test_db_session.refresh(run)
    assert run.status == RunStatus.RUNNING.value
    assert run.worker_attempts == 1

    run.worker_lease_expires_at = now - timedelta(seconds=1)
    test_db_session.commit()
    execute_schedule_run(bind, run_id)
    test_db_session.refresh(run)
    assert run.worker_attempts == 2
    assert run.status == RunStatus.INFEASIBLE.value
    assert run.worker_lease_expires_at is None


def test_dispatcher_recovers_pending_runs_and_exhausts_stale_runs(
    test_db_session: Session,
    monkeypatch,
) -> None:
    now = datetime.now(UTC)
    semester = Semester(
        code="DISPATCH26",
        name="Dispatcher Test Semester",
        start_date=now.date(),
        end_date=(now + timedelta(days=30)).date(),
    )
    test_db_session.add(semester)
    test_db_session.flush()
    queued = ScheduleRun(semester_id=semester.id, random_seed=1)
    stale = ScheduleRun(
        semester_id=semester.id,
        random_seed=2,
        status=RunStatus.RUNNING.value,
        current_stage="SOLVER",
        worker_attempts=1,
        worker_lease_expires_at=now - timedelta(minutes=1),
    )
    cancelled = ScheduleRun(
        semester_id=semester.id,
        random_seed=3,
        status=RunStatus.RUNNING.value,
        current_stage="CANCEL_REQUESTED",
        worker_lease_expires_at=now - timedelta(minutes=1),
    )
    exhausted = ScheduleRun(
        semester_id=semester.id,
        random_seed=4,
        status=RunStatus.RUNNING.value,
        current_stage="SOLVER",
        worker_attempts=3,
        worker_lease_expires_at=now - timedelta(minutes=1),
    )
    active = ScheduleRun(
        semester_id=semester.id,
        random_seed=5,
        status=RunStatus.RUNNING.value,
        current_stage="SOLVER",
        worker_attempts=1,
        worker_lease_expires_at=now + timedelta(minutes=5),
    )
    test_db_session.add_all([queued, stale, cancelled, exhausted, active])
    test_db_session.commit()
    queued_id, stale_id = queued.id, stale.id
    test_factory = sessionmaker(
        bind=test_db_session.get_bind(),
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )
    enqueue = Mock()
    monkeypatch.setattr(tasks, "SessionLocal", test_factory)
    monkeypatch.setattr(tasks.execute_schedule_run_task, "apply_async", enqueue)

    dispatched_count = tasks.dispatch_pending_schedule_runs()

    assert dispatched_count == 2
    assert {entry.kwargs["args"][0] for entry in enqueue.call_args_list} == {queued_id, stale_id}
    test_db_session.refresh(queued)
    test_db_session.refresh(stale)
    test_db_session.refresh(cancelled)
    test_db_session.refresh(exhausted)
    test_db_session.refresh(active)
    assert queued.dispatch_requested_at is not None
    assert stale.dispatch_requested_at is not None
    assert cancelled.status == RunStatus.CANCELLED.value
    assert exhausted.status == RunStatus.FAILED.value
    assert exhausted.infeasibility_findings_json[0]["code"] == (
        "WORKER_RECOVERY_ATTEMPTS_EXHAUSTED"
    )
    assert active.dispatch_requested_at is None


def test_dispatch_failure_keeps_persisted_run_recoverable(
    test_db_session: Session,
    monkeypatch,
) -> None:
    semester = Semester(
        code="BROKER26",
        name="Broker Test Semester",
        start_date=datetime.now(UTC).date(),
        end_date=(datetime.now(UTC) + timedelta(days=30)).date(),
    )
    test_db_session.add(semester)
    test_db_session.flush()
    run = ScheduleRun(semester_id=semester.id, random_seed=42)
    test_db_session.add(run)
    test_db_session.commit()
    run_id = run.id
    monkeypatch.setattr(
        tasks.execute_schedule_run_task,
        "apply_async",
        Mock(side_effect=ConnectionError("broker unavailable")),
    )

    with pytest.raises(ScheduleDispatchError):
        dispatch_schedule_run(test_db_session, run)

    test_db_session.refresh(run)
    assert test_db_session.get(ScheduleRun, run_id) is not None
    assert run.status == RunStatus.QUEUED.value
    assert run.dispatch_requested_at is None
