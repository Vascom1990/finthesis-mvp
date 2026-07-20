"""Shared pytest fixtures.

Sets a dummy DATABASE_URL before importing the app so module import doesn't fail;
no real database is touched because the tested endpoints don't use a DB session and
TestClient is not entered as a context manager (the lifespan create_all never runs).
"""

import os

os.environ.setdefault(
    "DATABASE_URL", "postgresql+psycopg2://test:test@localhost:5432/test"
)

import pytest
from fastapi.testclient import TestClient

import main


@pytest.fixture
def client():
    return TestClient(main.app)
