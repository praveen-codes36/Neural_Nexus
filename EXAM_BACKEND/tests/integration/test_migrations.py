from pathlib import Path

from alembic.config import Config
from sqlalchemy import create_engine, inspect

from alembic import command


def test_alembic_upgrade_and_downgrade_sqlite(tmp_path: Path) -> None:
    db_path = tmp_path / "migration_test.db"
    alembic_cfg = Config("alembic.ini")
    alembic_cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path}")

    command.upgrade(alembic_cfg, "head")

    engine = create_engine(f"sqlite:///{db_path}")
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())

    expected_tables = {
        "users",
        "roles",
        "permissions",
        "role_permissions",
        "user_department_scopes",
        "refresh_sessions",
        "login_attempts",
        "departments",
        "semesters",
        "courses",
        "students",
        "registrations",
        "rooms",
        "exam_days",
        "exam_slots",
        "faculty_profiles",
        "ta_profiles",
        "availability_requests",
        "policy_configs",
        "policy_revisions",
        "schedule_runs",
        "schedule_versions",
        "exam_assignments",
        "room_assignments",
        "seat_assignments",
        "faculty_assignments",
        "ta_assignments",
        "schedule_diffs",
        "sse_tickets",
        "audit_logs",
        "import_jobs",
    }
    assert expected_tables.issubset(tables)
    engine.dispose()

    command.downgrade(alembic_cfg, "base")
    engine_after = create_engine(f"sqlite:///{db_path}")
    tables_after = set(inspect(engine_after).get_table_names())
    assert "users" not in tables_after
    engine_after.dispose()
