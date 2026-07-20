"""Unit tests for the price provider, with yfinance mocked out (no network)."""

import prices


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


def test_normalize_ticker():
    assert prices.normalize_ticker("  aapl ") == "AAPL"


def test_search_symbols_maps_and_filters(monkeypatch):
    monkeypatch.setattr(prices.yf, "Search", FakeSearch)

    matches = prices.search_symbols("google")

    assert [m.symbol for m in matches] == ["GOOG", "GOOGL"]  # entry without a symbol dropped
    assert matches[0].name == "Alphabet Inc."
    assert matches[0].exchange == "NMS"
    assert matches[0].type == "EQUITY"
    # Falls back to longname when shortname is absent.
    assert matches[1].name == "Alphabet Inc. Class A"


def test_search_symbols_blank_query_skips_provider(monkeypatch):
    def fail(*args, **kwargs):
        raise AssertionError("provider should not be called for a blank query")

    monkeypatch.setattr(prices.yf, "Search", fail)

    assert prices.search_symbols("   ") == []
