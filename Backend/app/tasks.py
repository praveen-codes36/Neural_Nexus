from datetime import UTC, datetime, timedelta

from celery import Celery
from sqlalchemy import and_, or_, select

from app.core.config import get_settings
from app.core.database import SessionLocal, engine
from app.models.schedule import RunStatus, ScheduleRun

settings = get_settings()
celery_app = Celery(
    "examsync",
    broker=settings.CELERY_BROKER_URL,
    backend=settings.CELERY_RESULT_BACKEND,
)
celery_app.conf.update(
    accept_content=["json"],
    task_serializer="json",
    result_serializer="json",
    task_track_started=True,
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,
    task_time_limit=660,
    task_soft_time_limit=630,
    broker_transport_options={"visibility_timeout": 1800},
    result_backend_transport_options={"visibility_timeout": 1800},
    result_expires=3600,
    task_default_queue="schedule-runs",
    beat_schedule={
        "recover-pending-schedule-runs": {
            "task": "examsync.dispatch_pending_schedule_runs",
            "schedule": 30.0,
        }
    },
)

DISPATCH_COOLDOWN_SECONDS = 60
MAX_WORKER_ATTEMPTS = 3


@celery_app.task(
    name="examsync.execute_schedule_run",
    bind=True,
    acks_late=True,
    reject_on_worker_lost=True,
)
def execute_schedule_run_task(self, run_id: int) -> None:
    from app.services.schedule_service import execute_schedule_run

    execute_schedule_run(engine, run_id)


@celery_app.task(name="examsync.dispatch_pending_schedule_runs")
def dispatch_pending_schedule_runs() -> int:
    now = datetime.now(UTC)
    dispatch_before = now - timedelta(seconds=DISPATCH_COOLDOWN_SECONDS)
    with SessionLocal() as db:
        candidates = db.scalars(
            select(ScheduleRun)
            .where(
                or_(
                    and_(
                        ScheduleRun.status == RunStatus.QUEUED.value,
                        or_(
                            ScheduleRun.dispatch_requested_at.is_(None),
                            ScheduleRun.dispatch_requested_at <= dispatch_before,
                        ),
                    ),
                    and_(
                        ScheduleRun.status == RunStatus.RUNNING.value,
                        or_(
                            ScheduleRun.worker_lease_expires_at.is_(None),
                            ScheduleRun.worker_lease_expires_at <= now,
                        ),
                        or_(
                            ScheduleRun.dispatch_requested_at.is_(None),
                            ScheduleRun.dispatch_requested_at <= dispatch_before,
                        ),
                    ),
                )
            )
            .order_by(ScheduleRun.created_at)
            .limit(100)
        ).all()
        run_ids: list[int] = []
        for run in candidates:
            if run.current_stage == "CANCEL_REQUESTED":
                run.status = RunStatus.CANCELLED.value
                run.current_stage = "CANCELLED"
                run.completed_at = now
                run.worker_lease_expires_at = None
                run.dispatch_requested_at = None
            elif run.worker_attempts >= MAX_WORKER_ATTEMPTS:
                run.status = RunStatus.FAILED.value
                run.current_stage = "FAILED"
                run.completed_at = now
                run.worker_lease_expires_at = None
                run.dispatch_requested_at = None
                run.infeasibility_findings_json = [
                    {
                        "stage": "WORKER",
                        "code": "WORKER_RECOVERY_ATTEMPTS_EXHAUSTED",
                        "message": (
                            "The schedule worker failed to complete after repeated "
                            "recovery attempts."
                        ),
                        "details": {"attempts": run.worker_attempts},
                    }
                ]
            else:
                run.dispatch_requested_at = now
                run_ids.append(run.id)
        db.commit()

    for run_id in run_ids:
        execute_schedule_run_task.apply_async(args=[run_id], queue="schedule-runs")
    return len(run_ids)
