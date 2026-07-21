"""Shared pytest fixtures.

Sets a dummy DATABASE_URL before importing the app so module import doesn't fail;
no real database is touched because the tested endpoints don't use a DB session and
the `client` fixture stubs out the lifespan's `create_all` (see below).
"""

import os

# Must run before `main` is imported, which reads DATABASE_URL at module load.
os.environ.setdefault(
    "DATABASE_URL", "postgresql+psycopg2://test:test@localhost:5432/test"
)

import pytest  # noqa: E402  (imports follow the env setup above by design)
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

import main  # noqa: E402
import store  # noqa: E402,F401  (registers CachedPayload on Base.metadata for create_all)
from db import Base  # noqa: E402


@pytest.fixture
def client(monkeypatch):
    # Neutralize the startup table creation so the tests never reach a database,
    # even if a test enters the client as a context manager (`with client:`),
    # which would otherwise trigger the lifespan against the dummy DATABASE_URL.
    monkeypatch.setattr(main.Base.metadata, "create_all", lambda *args, **kwargs: None)
    return TestClient(main.app)


@pytest.fixture
def in_memory_sessionmaker():
    """A sessionmaker bound to a fresh in-memory SQLite DB with all tables created.

    StaticPool keeps the single in-memory connection alive across sessions, so a
    session created for a request and another for verification see the same data.
    """
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    return sessionmaker(bind=engine)


@pytest.fixture
def session(in_memory_sessionmaker):
    """A single session against a fresh in-memory DB, closed on teardown."""
    db = in_memory_sessionmaker()
    try:
        yield db
    finally:
        db.close()
