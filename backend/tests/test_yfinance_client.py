"""Unit tests for the yfinance provider client, with yfinance mocked out (no network)."""

from datetime import date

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

    assert yfinance_client.fetch_price_history("AAPL", "1M") == []


def test_fetch_price_history_maps_app_period_to_yfinance(monkeypatch):
    captured = {}

    class _FakeHistory:
        empty = True

    class _FakeTicker:
        def __init__(self, symbol):
            pass

        def history(self, period=None):
            captured["period"] = period
            return _FakeHistory()

    monkeypatch.setattr(yfinance_client.yf, "Ticker", _FakeTicker)

    yfinance_client.fetch_price_history("AAPL", "1W")

    assert captured["period"] == "5d"  # 1W maps to yfinance's 5-day range


def test_fetch_latest_price_provider_error_is_best_effort(monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("yahoo down")

    monkeypatch.setattr(yfinance_client.yf, "Ticker", boom)

    # Best-effort: a provider failure degrades to None, never raises.
    assert yfinance_client.fetch_latest_price("AAPL") is None


class _FakeSeries:
    """Minimal stand-in for the pandas Series yf.Ticker(...).dividends returns."""

    def __init__(self, items):
        self._items = items  # list of (Timestamp-like, amount)
        self.empty = not items

    def items(self):
        return iter(self._items)


class _FakeTimestamp:
    """Timestamp stand-in exposing .date() like a pandas Timestamp."""

    def __init__(self, d):
        self._d = d

    def date(self):
        return self._d


def _fake_ticker_with_dividends(series):
    class _FakeTicker:
        def __init__(self, symbol):
            self.dividends = series

    return _FakeTicker


def test_fetch_dividends_maps_events(monkeypatch):
    series = _FakeSeries(
        [
            (_FakeTimestamp(date(2023, 2, 10)), 0.23),
            (_FakeTimestamp(date(2023, 5, 12)), 0.24),
        ]
    )
    monkeypatch.setattr(
        yfinance_client.yf, "Ticker", _fake_ticker_with_dividends(series)
    )

    events = yfinance_client.fetch_dividends("AAPL")

    assert events == [(date(2023, 2, 10), 0.23), (date(2023, 5, 12), 0.24)]


def test_fetch_dividends_empty_when_none(monkeypatch):
    monkeypatch.setattr(
        yfinance_client.yf, "Ticker", _fake_ticker_with_dividends(_FakeSeries([]))
    )

    assert yfinance_client.fetch_dividends("GOOG") == []


def test_fetch_dividends_provider_error_is_best_effort(monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("yahoo down")

    monkeypatch.setattr(yfinance_client.yf, "Ticker", boom)

    assert yfinance_client.fetch_dividends("AAPL") == []


def _fake_ticker_returning(info):
    """Build a yf.Ticker stand-in whose .info is the given dict."""

    class _FakeTicker:
        def __init__(self, symbol):
            self.info = info

    return _FakeTicker


def test_fetch_overview_maps_quote_and_profile(monkeypatch):
    info = {
        "longName": "Apple Inc.",
        "fullExchangeName": "NasdaqGS",
        "sector": "Technology",
        "currency": "USD",
        "currentPrice": 150.0,
        "previousClose": 148.0,
        "dayLow": 147.0,
        "dayHigh": 151.0,
    }
    monkeypatch.setattr(yfinance_client.yf, "Ticker", _fake_ticker_returning(info))

    overview = yfinance_client.fetch_overview("AAPL")

    assert overview is not None
    assert overview.name == "Apple Inc."
    assert overview.exchange == "NasdaqGS"
    assert overview.sector == "Technology"
    assert overview.currency == "USD"
    assert overview.price == 150.0
    assert overview.change == 2.0
    assert round(overview.change_percent, 6) == round(2.0 / 148.0 * 100, 6)
    assert overview.day_low == 147.0
    assert overview.day_high == 151.0


def test_fetch_overview_unknown_symbol_returns_none(monkeypatch):
    monkeypatch.setattr(yfinance_client.yf, "Ticker", _fake_ticker_returning({}))

    assert yfinance_client.fetch_overview("NOPE") is None


def test_fetch_overview_provider_error_is_best_effort(monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("yahoo down")

    monkeypatch.setattr(yfinance_client.yf, "Ticker", boom)

    assert yfinance_client.fetch_overview("AAPL") is None
