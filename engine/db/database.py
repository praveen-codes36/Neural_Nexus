"""Centralized SQLAlchemy 2.x database configuration and session management."""

from __future__ import annotations

from collections.abc import Callable, Iterator
from contextlib import contextmanager
import os
from pathlib import Path
from typing import Any

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session, sessionmaker

DEFAULT_SQLITE_PATH = Path(__file__).resolve().parents[1] / "data" / "examsync.db"

_cached_engines: dict[tuple[str, bool], Engine] = {}


def get_database_url(database_url: str | None = None) -> str:
    """Resolve database connection URL from argument, ``DATABASE_URL`` env, or default SQLite."""
    if database_url is not None and database_url.strip():
        return database_url.strip()
    env_url = os.getenv("DATABASE_URL")
    if env_url and env_url.strip():
        return env_url.strip()
    return f"sqlite:///{DEFAULT_SQLITE_PATH.as_posix()}"


def _configure_sqlite_foreign_keys(dbapi_connection: Any, _connection_record: Any) -> None:
    """Enable SQLite foreign-key constraint enforcement on every connection."""
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


def create_db_engine(
    database_url: str | None = None,
    *,
    echo: bool = False,
) -> Engine:
    """Create a configured SQLAlchemy Engine supporting SQLite and PostgreSQL."""
    resolved_url = get_database_url(database_url)
    url_obj = make_url(resolved_url)

    if url_obj.drivername.startswith("sqlite"):
        if url_obj.database and url_obj.database != ":memory:":
            Path(url_obj.database).expanduser().resolve().parent.mkdir(
                parents=True,
                exist_ok=True,
            )
        engine = create_engine(
            resolved_url,
            echo=echo,
            connect_args={"check_same_thread": False},
        )
        event.listen(engine, "connect", _configure_sqlite_foreign_keys)
        return engine

    return create_engine(resolved_url, echo=echo, pool_pre_ping=True)


def get_engine(
    database_url: str | None = None,
    *,
    echo: bool = False,
) -> Engine:
    """Return a cached SQLAlchemy Engine for ``database_url``."""
    resolved_url = get_database_url(database_url)
    cache_key = (resolved_url, echo)
    engine = _cached_engines.get(cache_key)
    if engine is None:
        engine = create_db_engine(resolved_url, echo=echo)
        _cached_engines[cache_key] = engine
    return engine


def create_session_factory(engine: Engine) -> sessionmaker[Session]:
    """Build a standard SQLAlchemy 2.x session factory bound to ``engine``."""
    return sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
        class_=Session,
    )


def get_session_factory(
    database_url: str | None = None,
    *,
    echo: bool = False,
) -> sessionmaker[Session]:
    """Return a session factory bound to the configured database engine."""
    return create_session_factory(get_engine(database_url, echo=echo))


@contextmanager
def session_scope(
    session_factory: sessionmaker[Session] | None = None,
) -> Iterator[Session]:
    """Transactional context manager that commits on success and rolls back on error."""
    factory = session_factory or get_session_factory()
    session = factory()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def create_get_db(
    session_factory: sessionmaker[Session],
) -> Callable[[], Iterator[Session]]:
    """Create a FastAPI-compatible ``get_db`` generator dependency for a session factory."""

    def _get_db() -> Iterator[Session]:
        session = session_factory()
        try:
            yield session
        finally:
            session.close()

    return _get_db


def get_db() -> Iterator[Session]:
    """FastAPI-compatible session dependency using the configured database URL."""
    session = get_session_factory()()
    try:
        yield session
    finally:
        session.close()
