"""Safe, idempotent relational database schema initialization."""

from __future__ import annotations

from typing import Any

from sqlalchemy import Engine, inspect, text
from sqlalchemy.exc import SQLAlchemyError

from engine.db.database import get_engine
from engine.db.models import Base

SCHEMA_VERSION = "1.0.0"


class DatabaseInitializationError(RuntimeError):
    """Raised when database initialization or schema verification fails."""


def init_db(
    database_url: str | None = None,
    *,
    engine: Engine | None = None,
    echo: bool = False,
) -> dict[str, Any]:
    """Safely initialize all ExamSync tables without dropping existing data.

    Args:
        database_url: Optional SQLAlchemy database URL override.
        engine: Optional preconfigured SQLAlchemy Engine.
        echo: Whether to echo SQL statements if creating a new engine.

    Returns:
        Summary dictionary describing schema version, dialect, tables present,
        newly created tables, and foreign-key enforcement status.

    Raises:
        DatabaseInitializationError: If schema creation or verification fails.
    """
    target_engine = engine or get_engine(database_url, echo=echo)

    try:
        before_tables = set(inspect(target_engine).get_table_names())
        Base.metadata.create_all(bind=target_engine, checkfirst=True)
        after_tables = set(inspect(target_engine).get_table_names())

        expected_tables = set(Base.metadata.tables.keys())
        missing_tables = sorted(expected_tables - after_tables)
        if missing_tables:
            raise DatabaseInitializationError(
                f"Database initialization incomplete; missing tables: {missing_tables}"
            )

        fk_enforced: bool | None = None
        if target_engine.dialect.name == "sqlite":
            with target_engine.connect() as conn:
                fk_val = conn.execute(text("PRAGMA foreign_keys")).scalar()
                fk_enforced = bool(fk_val == 1)
                if not fk_enforced:
                    raise DatabaseInitializationError(
                        "SQLite foreign_keys PRAGMA is not enabled."
                    )

        return {
            "schema_version": SCHEMA_VERSION,
            "dialect": target_engine.dialect.name,
            "tables_present": sorted(after_tables),
            "table_count": len(after_tables),
            "newly_created_tables": sorted(after_tables - before_tables),
            "foreign_keys_enforced": fk_enforced,
        }
    except DatabaseInitializationError:
        raise
    except SQLAlchemyError as exc:
        raise DatabaseInitializationError(
            f"Failed to initialize database schema: {exc}"
        ) from exc
