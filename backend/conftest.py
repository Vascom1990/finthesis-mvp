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

import main  # noqa: E402


@pytest.fixture
def client(monkeypatch):
    # Neutralize the startup table creation so the tests never reach a database,
    # even if a test enters the client as a context manager (`with client:`),
    # which would otherwise trigger the lifespan against the dummy DATABASE_URL.
    monkeypatch.setattr(main.Base.metadata, "create_all", lambda *args, **kwargs: None)
    return TestClient(main.app)
