"""Endpoint tests. The provider layer is mocked, so yfinance is never called and
no database is touched."""

from datetime import date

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
