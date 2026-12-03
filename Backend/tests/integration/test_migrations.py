import json
from pathlib import Path

from alembic.config import Config
from sqlalchemy import create_engine, inspect, text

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
        "schedule_validation_attempts",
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


def test_worker_and_validation_migrations_preserve_existing_schedule_data(
    tmp_path: Path,
) -> None:
    db_path = tmp_path / "populated_worker_migration.db"
    alembic_cfg = Config("alembic.ini")
    alembic_cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path}")

    command.upgrade(alembic_cfg, "b839d9d4e5ac")
    engine = create_engine(f"sqlite:///{db_path}")
    with engine.begin() as connection:
        connection.execute(
            text(
                """
                INSERT INTO semesters
                    (code, name, start_date, end_date, is_active, version, created_at, updated_at)
                VALUES
                    ('MIGRATION26', 'Migration Test', '2026-01-01', '2026-01-31',
                     1, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """
            )
        )
        connection.execute(
            text(
                """
                INSERT INTO rooms
                    (code, building, floor, rows, cols, regular_capacity, is_ground_floor,
                     is_accessible, is_sick_room, is_active, version, created_at, updated_at)
                VALUES
                    ('LEGACY-101', 'Main', 1, 2, 2, 3, 1, 1, 0, 1, 1,
                     CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """
            )
        )
        connection.execute(
            text(
                """
                INSERT INTO schedule_runs
                    (semester_id, random_seed, run_mode, repair_config_json, status,
                     current_stage, dataset_checksum, policy_snapshot_json,
                     stage_timings_json, infeasibility_findings_json, created_at, updated_at)
                VALUES
                    (1, 42, 'FULL', '{}', 'QUEUED', 'QUEUED', '', '{}', '{}', '[]',
                     CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """
            )
        )
        connection.execute(
            text(
                """
                INSERT INTO schedule_versions
                    (semester_id, run_id, version_number, run_mode, status, is_locked,
                     validation_status, validation_report_json, policy_snapshot_json,
                     dataset_checksum, created_at, updated_at)
                VALUES
                    (1, 1, 1, 'FULL', 'VALIDATED', 0, 'VALID', :report,
                     '{}', 'legacy-checksum', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                """
            ),
            {
                "report": json.dumps(
                    {
                        "is_valid": True,
                        "status": "VALID",
                        "violation_count": 0,
                        "violations": [],
                    }
                )
            },
        )
    engine.dispose()

    command.upgrade(alembic_cfg, "head")

    migrated_engine = create_engine(f"sqlite:///{db_path}")
    with migrated_engine.connect() as connection:
        migrated_run = connection.execute(
            text(
                """
                SELECT semester_id, random_seed, status, worker_lease_expires_at,
                       worker_attempts, dispatch_requested_at
                FROM schedule_runs
                WHERE id = 1
                """
            )
        ).one()
    assert tuple(migrated_run) == (1, 42, "QUEUED", None, 0, None)
    with migrated_engine.connect() as connection:
        migrated_attempt = connection.execute(
            text(
                """
                SELECT schedule_version_id, status, report_json
                FROM schedule_validation_attempts
                WHERE schedule_version_id = 1
                """
            )
        ).one()
        migrated_report = json.loads(migrated_attempt.report_json)
    assert migrated_attempt.schedule_version_id == 1
    assert migrated_attempt.status == "VALID"
    assert migrated_report["is_valid"] is True
    with migrated_engine.connect() as connection:
        migrated_room = connection.execute(
            text("SELECT regular_capacity, seat_layout_json FROM rooms WHERE id = 1")
        ).one()
        version_layout_snapshot = connection.execute(
            text("SELECT room_layout_snapshot_json FROM schedule_versions WHERE id = 1")
        ).scalar_one()
    assert tuple(migrated_room) == (3, None)
    assert json.loads(version_layout_snapshot) == {}
    migrated_engine.dispose()
