"""Unit tests for the SEC EDGAR provider, with all HTTP mocked (no network).

Every test patches `sec_edgar._http_get_json` (the single choke point for network
access) and clears the in-process CIK-map cache so tests don't leak state.
"""

import pytest

from providers import sec_edgar

# A tiny company_tickers.json stand-in: {index: {cik_str, ticker, title}}.
TICKERS = {
    "0": {"cik_str": 320193, "ticker": "AAPL", "title": "Apple Inc."},
    "1": {"cik_str": 789019, "ticker": "MSFT", "title": "Microsoft Corp."},
}

# A minimal companyfacts payload exercising annual (10-K), quarterly (10-Q), a restated
# value (later `filed` wins), an instant balance-sheet concept, and EPS (USD/shares).
FACTS = {
    "cik": 320193,
    "entityName": "Apple Inc.",
    "facts": {
        "us-gaap": {
            "Revenues": {
                "units": {
                    "USD": [
                        # Annual (full-year 10-K spans).
                        {"start": "2022-01-01", "end": "2022-12-31", "val": 100, "form": "10-K", "filed": "2023-02-01"},
                        {"start": "2023-01-01", "end": "2023-12-31", "val": 120, "form": "10-K", "filed": "2024-02-01"},
                        # A quarter (10-Q, ~90 days).
                        {"start": "2023-01-01", "end": "2023-03-31", "val": 30, "form": "10-Q", "filed": "2023-04-15"},
                        # An earlier filing of the same quarter, later restated below.
                        {"start": "2023-01-01", "end": "2023-03-31", "val": 28, "form": "10-Q", "filed": "2023-04-10"},
                    ]
                }
            },
            "NetIncomeLoss": {
                "units": {
                    "USD": [
                        {"start": "2023-01-01", "end": "2023-12-31", "val": 40, "form": "10-K", "filed": "2024-02-01"},
                    ]
                }
            },
            "EarningsPerShareDiluted": {
                "units": {
                    "USD/shares": [
                        {"start": "2023-01-01", "end": "2023-12-31", "val": 6.13, "form": "10-K", "filed": "2024-02-01"},
                    ]
                }
            },
            "Assets": {
                "units": {
                    "USD": [
                        {"end": "2023-12-31", "val": 500, "form": "10-K", "filed": "2024-02-01"},
                        {"end": "2023-03-31", "val": 480, "form": "10-Q", "filed": "2023-04-15"},
                    ]
                }
            },
        }
    },
}


@pytest.fixture(autouse=True)
def _clear_cik_cache():
    """The ticker->CIK map is memoized in-process; reset it around every test."""
    sec_edgar._ticker_cik_map.cache_clear()
    yield
    sec_edgar._ticker_cik_map.cache_clear()


def _mock_http(monkeypatch, *, tickers=TICKERS, facts=FACTS):
    """Route sec_edgar's single HTTP helper to canned payloads by URL."""

    def fake_get(url):
        if url == sec_edgar._TICKERS_URL:
            return tickers
        if url.startswith("https://data.sec.gov/api/xbrl/companyfacts/"):
            return facts
        raise AssertionError(f"unexpected URL: {url}")

    monkeypatch.setattr(sec_edgar, "_http_get_json", fake_get)


def test_lookup_cik_zero_pads_and_uppercases(monkeypatch):
    _mock_http(monkeypatch)

    assert sec_edgar.lookup_cik("aapl") == "0000320193"
    assert sec_edgar.lookup_cik("MSFT") == "0000789019"


def test_lookup_cik_unknown_symbol_returns_none(monkeypatch):
    _mock_http(monkeypatch)

    # Not US-listed / not in EDGAR — a clean None, not an error.
    assert sec_edgar.lookup_cik("NESN.SW") is None


def test_lookup_cik_transient_failure_returns_none_and_is_not_cached(monkeypatch):
    calls = {"n": 0}

    def flaky(url):
        calls["n"] += 1
        return None  # simulate SEC unreachable

    monkeypatch.setattr(sec_edgar, "_http_get_json", flaky)

    assert sec_edgar.lookup_cik("AAPL") is None
    # A failed load must not be memoized as an empty map: a retry hits the network again.
    assert sec_edgar.lookup_cik("AAPL") is None
    assert calls["n"] == 2


def test_fetch_statements_normalizes_annual_and_quarterly(monkeypatch):
    _mock_http(monkeypatch)

    statements = sec_edgar.fetch_statements("0000320193")

    assert statements is not None
    income_annual = statements.income["annual"]
    # Columns are period ends, most recent first (union across line items).
    assert income_annual["periods"] == ["2023-12-31", "2022-12-31"]

    by_label = {item["label"]: item for item in income_annual["line_items"]}
    assert by_label["Revenue"]["values"] == {"2023-12-31": 120, "2022-12-31": 100}
    assert by_label["Revenue"]["concept"] == "RevenueFromContractWithCustomerExcludingAssessedTax"
    assert by_label["Net Income"]["values"] == {"2023-12-31": 40}
    # EPS carries its own unit.
    assert by_label["EPS (Diluted)"]["unit"] == "USD/shares"

    # Quarterly income: the later-filed restatement (30) wins over the earlier (28).
    income_quarterly = statements.income["quarterly"]
    q_revenue = next(i for i in income_quarterly["line_items"] if i["label"] == "Revenue")
    assert q_revenue["values"] == {"2023-03-31": 30}


def test_fetch_statements_splits_balance_sheet_by_form(monkeypatch):
    _mock_http(monkeypatch)

    statements = sec_edgar.fetch_statements("0000320193")

    balance = statements.balance
    annual_assets = next(i for i in balance["annual"]["line_items"] if i["label"] == "Total Assets")
    quarterly_assets = next(i for i in balance["quarterly"]["line_items"] if i["label"] == "Total Assets")
    assert annual_assets["values"] == {"2023-12-31": 500}  # 10-K snapshot
    assert quarterly_assets["values"] == {"2023-03-31": 480}  # 10-Q snapshot


def test_fetch_statements_no_usgaap_returns_none(monkeypatch):
    _mock_http(monkeypatch, facts={"cik": 1, "facts": {}})

    assert sec_edgar.fetch_statements("0000000001") is None


def test_fetch_statements_transport_failure_returns_none(monkeypatch):
    monkeypatch.setattr(sec_edgar, "_http_get_json", lambda url: None)

    # Best-effort: a failed companyfacts fetch degrades to None, never raises.
    assert sec_edgar.fetch_statements("0000320193") is None
