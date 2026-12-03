from collections.abc import Generator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings
from app.core.database import get_db
from app.core.rate_limit import limiter
from app.main import create_app
from app.models import Base


@pytest.fixture()
def test_db_session(tmp_path: Path) -> Generator[Session, None, None]:
    db_file = tmp_path / "test_examsync.db"
    engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
        future=True,
    )

    @event.listens_for(engine, "connect")
    def _set_sqlite_pragmas(dbapi_connection, _connection_record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(
        bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
    )
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


@pytest.fixture()
def client(test_db_session: Session) -> Generator[TestClient, None, None]:
    limiter.reset()
    test_settings = Settings(
        APP_ENV="test",
        DATABASE_URL="sqlite:///:memory:",
        CORS_ALLOWED_ORIGINS=["http://localhost:5173"],
    )
    app = create_app(custom_settings=test_settings)

    def override_get_db() -> Generator[Session, None, None]:
        try:
            yield test_db_session
        except Exception:
            test_db_session.rollback()
            raise

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
