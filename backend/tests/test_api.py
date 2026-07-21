"""Endpoint tests. The provider layer is mocked, so yfinance is never called.
Most endpoints touch no database; the snapshot test uses an in-memory SQLite via a
`get_db` override."""

from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import main
import store
from db import Base, get_db
from providers import yfinance_client


def test_get_history_returns_points(client, monkeypatch):
    monkeypatch.setattr(
        yfinance_client,
        "fetch_price_history",
        lambda ticker, period: [(date(2026, 1, 2), 150.0)],
    )

    response = client.get("/api/history/aapl", params={"period": "1mo"})

    assert response.status_code == 200
    body = response.json()
    assert body["ticker"] == "AAPL"  # normalized to upper-case
    assert body["period"] == "1mo"
    assert body["history"] == [{"time": "2026-01-02", "value": 150.0}]


def test_get_history_unknown_ticker_returns_404(client, monkeypatch):
    monkeypatch.setattr(yfinance_client, "fetch_price_history", lambda ticker, period: [])

    response = client.get("/api/history/nope")

    assert response.status_code == 404
    # The frontend surfaces this detail string, so keep the contract under test.
    assert "NOPE" in response.json()["detail"]


def test_search_maps_matches(client, monkeypatch):
    monkeypatch.setattr(
        yfinance_client,
        "search_symbols",
        lambda q: [yfinance_client.SymbolMatch("BTC-USD", "Bitcoin USD", "CCC", "CRYPTOCURRENCY")],
    )

    response = client.get("/api/search", params={"q": "bitcoin"})

    assert response.status_code == 200
    assert response.json() == [
        {"symbol": "BTC-USD", "name": "Bitcoin USD", "exchange": "CCC", "type": "CRYPTOCURRENCY"}
    ]


def test_search_downgrades_provider_error_to_empty(client, monkeypatch):
    def boom(q):
        raise RuntimeError("provider unavailable")

    monkeypatch.setattr(yfinance_client, "search_symbols", boom)

    response = client.get("/api/search", params={"q": "x"})

    assert response.status_code == 200
    assert response.json() == []


@pytest.fixture
def in_memory_db():
    # StaticPool keeps the single in-memory connection alive across sessions.
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    return sessionmaker(bind=engine)


def test_snapshot_persists_price_via_store(monkeypatch, in_memory_db):
    # Deliberately not using the `client` fixture: it stubs Base.metadata.create_all,
    # which would also no-op this test's in-memory table creation. A plain TestClient
    # (not entered as a context manager) never runs the lifespan, so no real DB is hit.
    monkeypatch.setattr(yfinance_client, "fetch_latest_price", lambda symbol: 150.0)
    test_client = TestClient(main.app)

    def override_get_db():
        db = in_memory_db()
        try:
            yield db
        finally:
            db.close()

    main.app.dependency_overrides[get_db] = override_get_db
    try:
        response = test_client.post("/api/price/aapl/snapshot")

        assert response.status_code == 200
        body = response.json()
        assert body["ticker"] == "AAPL"
        assert body["price"] == 150.0

        # The price was written through the normalized store.
        verify = in_memory_db()
        try:
            row = store.read_payload(verify, "AAPL", "price")
            assert row is not None
            assert row.source == "yfinance"
            assert row.data == {"price": 150.0}
        finally:
            verify.close()
    finally:
        main.app.dependency_overrides.clear()
