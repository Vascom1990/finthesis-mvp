"""Unit tests for the yfinance provider client, with yfinance mocked out (no network)."""

from providers import yfinance_client


class FakeSearch:
    """Stand-in for yf.Search: exposes a .quotes list like the real object."""

    quotes = [
        {"symbol": "GOOG", "shortname": "Alphabet Inc.", "exchange": "NMS", "quoteType": "EQUITY"},
        {"longname": "No Symbol Co."},  # dropped: no symbol
        {"symbol": "GOOGL", "longname": "Alphabet Inc. Class A", "exchange": "NMS", "quoteType": "EQUITY"},
    ]

    def __init__(self, query, max_results=7):
        self.query = query
        self.max_results = max_results


def test_search_symbols_maps_and_filters(monkeypatch):
    monkeypatch.setattr(yfinance_client.yf, "Search", FakeSearch)

    matches = yfinance_client.search_symbols("google")

    assert [m.symbol for m in matches] == ["GOOG", "GOOGL"]  # entry without a symbol dropped
    assert matches[0].name == "Alphabet Inc."
    assert matches[0].exchange == "NMS"
    assert matches[0].type == "EQUITY"
    # Falls back to longname when shortname is absent.
    assert matches[1].name == "Alphabet Inc. Class A"


def test_search_symbols_blank_query_skips_provider(monkeypatch):
    def fail(*args, **kwargs):
        raise AssertionError("provider should not be called for a blank query")

    monkeypatch.setattr(yfinance_client.yf, "Search", fail)

    assert yfinance_client.search_symbols("   ") == []


def test_search_symbols_provider_error_is_best_effort(monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("yahoo down")

    monkeypatch.setattr(yfinance_client.yf, "Search", boom)

    # Best-effort: a provider failure degrades to an empty result, never raises.
    assert yfinance_client.search_symbols("google") == []


def test_fetch_price_history_provider_error_is_best_effort(monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("yahoo down")

    monkeypatch.setattr(yfinance_client.yf, "Ticker", boom)

    assert yfinance_client.fetch_price_history("AAPL", "1mo") == []


def test_fetch_latest_price_provider_error_is_best_effort(monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("yahoo down")

    monkeypatch.setattr(yfinance_client.yf, "Ticker", boom)

    # Best-effort: a provider failure degrades to None, never raises.
    assert yfinance_client.fetch_latest_price("AAPL") is None
