"""Endpoint tests. The provider layer is mocked, so yfinance is never called.
Most endpoints touch no database; the snapshot test uses an in-memory SQLite via a
`get_db` override."""

from datetime import date

from fastapi.testclient import TestClient

import main
import store
from db import get_db
from providers import yfinance_client


def test_get_history_returns_points(client, monkeypatch):
    monkeypatch.setattr(
        yfinance_client,
        "fetch_price_history",
        lambda ticker, period: [(date(2026, 1, 2), 150.0)],
    )

    response = client.get("/api/history/aapl", params={"period": "1M"})

    assert response.status_code == 200
    body = response.json()
    assert body["ticker"] == "AAPL"  # normalized to upper-case
    assert body["period"] == "1M"
    assert body["history"] == [{"time": "2026-01-02", "value": 150.0}]


def test_get_history_rejects_unknown_period(client):
    # The period is a validated enum, so a bogus range is a 422, not passed downstream.
    response = client.get("/api/history/aapl", params={"period": "1mo"})

    assert response.status_code == 422


def test_every_period_has_a_yfinance_mapping():
    # Guard against drift: every Period the API accepts must map to a yfinance token,
    # otherwise the token is forwarded as-is and the range silently 404s.
    unmapped = {p.value for p in main.Period} - set(yfinance_client._YF_PERIOD)
    assert not unmapped, f"Period tokens missing a yfinance mapping: {unmapped}"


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


def test_get_overview_returns_normalized(client, monkeypatch):
    monkeypatch.setattr(
        yfinance_client,
        "fetch_overview",
        lambda symbol: yfinance_client.Overview(
            name="Apple Inc.",
            exchange="NasdaqGS",
            sector="Technology",
            currency="USD",
            price=150.0,
            change=2.0,
            change_percent=1.35,
            day_low=147.0,
            day_high=151.0,
        ),
    )

    response = client.get("/api/overview/aapl")

    assert response.status_code == 200
    body = response.json()
    assert body["symbol"] == "AAPL"  # normalized to upper-case
    assert body["name"] == "Apple Inc."
    assert body["sector"] == "Technology"
    assert body["price"] == 150.0
    assert body["change"] == 2.0


def test_get_overview_unknown_symbol_returns_404(client, monkeypatch):
    monkeypatch.setattr(yfinance_client, "fetch_overview", lambda symbol: None)

    response = client.get("/api/overview/nope")

    assert response.status_code == 404
    assert "NOPE" in response.json()["detail"]


def test_snapshot_persists_price_via_store(monkeypatch, in_memory_sessionmaker):
    # Deliberately not using the `client` fixture: it stubs Base.metadata.create_all,
    # which would also no-op this test's in-memory table creation. A plain TestClient
    # (not entered as a context manager) never runs the lifespan, so no real DB is hit.
    monkeypatch.setattr(yfinance_client, "fetch_latest_price", lambda symbol: 150.0)
    test_client = TestClient(main.app)

    def override_get_db():
        db = in_memory_sessionmaker()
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
        verify = in_memory_sessionmaker()
        try:
            row = store.read_payload(verify, "AAPL", "price")
            assert row is not None
            assert row.source == "yfinance"
            assert row.data == {"price": 150.0}
        finally:
            verify.close()
    finally:
        main.app.dependency_overrides.clear()
