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


# A minimal submissions payload: `filings.recent` stores each field as a parallel array.
SUBMISSIONS = {
    "cik": 320193,
    "filings": {
        "recent": {
            "form": ["10-Q", "8-K"],
            "filingDate": ["2024-08-02", "2024-07-15"],
            "accessionNumber": ["0000320193-24-000081", "0000320193-24-000075"],
            "primaryDocument": ["aapl-20240629.htm", ""],
        }
    },
}


@pytest.fixture(autouse=True)
def _clear_cik_cache():
    """The ticker->CIK map is memoized in-process; reset it around every test."""
    sec_edgar._ticker_cik_map.cache_clear()
    yield
    sec_edgar._ticker_cik_map.cache_clear()


def _mock_http(monkeypatch, *, tickers=TICKERS, facts=FACTS, submissions=SUBMISSIONS):
    """Route sec_edgar's single HTTP helper to canned payloads by URL."""

    def fake_get(url):
        if url == sec_edgar._TICKERS_URL:
            return tickers
        if url.startswith("https://data.sec.gov/api/xbrl/companyfacts/"):
            return facts
        if url.startswith("https://data.sec.gov/submissions/"):
            return submissions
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


def test_fetch_filings_normalizes_and_builds_urls(monkeypatch):
    from datetime import date

    _mock_http(monkeypatch)

    filings = sec_edgar.fetch_filings("0000320193")

    assert filings is not None
    assert [f.form for f in filings] == ["10-Q", "8-K"]
    assert filings[0].filed_date == date(2024, 8, 2)
    # Archives URL: CIK loses its zero-padding, accession loses its dashes.
    assert filings[0].url == (
        "https://www.sec.gov/Archives/edgar/data/320193/"
        "000032019324000081/aapl-20240629.htm"
    )
    # A filing with no primary document links to its index folder (trailing slash).
    assert filings[1].url == (
        "https://www.sec.gov/Archives/edgar/data/320193/000032019324000075/"
    )


def test_fetch_filings_caps_at_max(monkeypatch):
    n = sec_edgar._MAX_FILINGS + 10
    submissions = {
        "filings": {
            "recent": {
                "form": ["8-K"] * n,
                "filingDate": ["2024-01-02"] * n,
                "accessionNumber": ["0000320193-24-000081"] * n,
                "primaryDocument": ["doc.htm"] * n,
            }
        }
    }
    _mock_http(monkeypatch, submissions=submissions)

    filings = sec_edgar.fetch_filings("0000320193")

    assert len(filings) == sec_edgar._MAX_FILINGS


def test_fetch_filings_skips_malformed_dates(monkeypatch):
    submissions = {
        "filings": {
            "recent": {
                "form": ["10-K", "8-K"],
                "filingDate": ["not-a-date", "2024-07-15"],
                "accessionNumber": ["0000320193-24-000081", "0000320193-24-000075"],
                "primaryDocument": ["a.htm", "b.htm"],
            }
        }
    }
    _mock_http(monkeypatch, submissions=submissions)

    filings = sec_edgar.fetch_filings("0000320193")

    # The unparseable row is dropped; the valid one survives.
    assert [f.form for f in filings] == ["8-K"]


def test_fetch_filings_tolerates_mismatched_arrays(monkeypatch):
    # A short accession/date array must not 500 the caller — the incomplete rows are
    # skipped and the fully-populated one survives.
    submissions = {
        "filings": {
            "recent": {
                "form": ["10-K", "8-K", "4"],
                "filingDate": ["2024-08-02"],  # only one date present
                "accessionNumber": ["0000320193-24-000081"],  # only one accession
                "primaryDocument": ["a.htm"],
            }
        }
    }
    _mock_http(monkeypatch, submissions=submissions)

    filings = sec_edgar.fetch_filings("0000320193")

    assert [f.form for f in filings] == ["10-K"]


def test_fetch_filings_skips_null_values_in_full_arrays(monkeypatch):
    # A present-but-null value in any required field must skip that row rather than raise —
    # otherwise a null accession/form would 500 the endpoint (best-effort contract).
    submissions = {
        "filings": {
            "recent": {
                "form": ["10-K", None, "8-K", "4"],
                "filingDate": ["2024-08-02", "2024-07-15", "2024-06-01", "2024-05-01"],
                "accessionNumber": [
                    "0000320193-24-000081",
                    "0000320193-24-000082",
                    None,  # null accession -> would break _filing_url
                    "0000320193-24-000084",
                ],
                # Null primary document must fall back to the index folder, not literal "None".
                "primaryDocument": ["a.htm", "b.htm", "c.htm", None],
            }
        }
    }
    _mock_http(monkeypatch, submissions=submissions)

    filings = sec_edgar.fetch_filings("0000320193")

    # Rows 2 (null form) and 3 (null accession) are dropped; rows 1 and 4 survive.
    assert [f.form for f in filings] == ["10-K", "4"]
    # The null-primary-document row links to its index folder (trailing slash), not ".../None".
    assert filings[1].url == (
        "https://www.sec.gov/Archives/edgar/data/320193/000032019324000084/"
    )


def test_fetch_filings_empty_recent_returns_none(monkeypatch):
    _mock_http(monkeypatch, submissions={"filings": {"recent": {}}})

    assert sec_edgar.fetch_filings("0000320193") is None


def test_fetch_filings_transport_failure_returns_none(monkeypatch):
    monkeypatch.setattr(sec_edgar, "_http_get_json", lambda url: None)

    # Best-effort: a failed submissions fetch degrades to None, never raises.
    assert sec_edgar.fetch_filings("0000320193") is None


class _FakeTextResponse:
    """Stand-in for a streamed requests.Response (context manager + iter_content)."""

    def __init__(self, chunks, encoding="utf-8", content_type="text/html; charset=utf-8"):
        self._chunks = chunks
        self.encoding = encoding
        self.headers = {"content-type": content_type}

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def raise_for_status(self):
        pass

    def iter_content(self, chunk_size=65536):
        yield from self._chunks


def test_fetch_filing_text_strips_html_and_scripts(monkeypatch):
    html = (
        b"<html><head><style>.x{color:red}</style></head>"
        b"<body><p>Revenue grew strongly</p>"
        b"<script>trackMe('secret')</script></body></html>"
    )
    monkeypatch.setattr(
        sec_edgar.requests, "get", lambda *a, **k: _FakeTextResponse([html])
    )

    text = sec_edgar.fetch_filing_text("https://www.sec.gov/x.htm")

    assert "Revenue grew strongly" in text
    # Script and style contents must not leak into the text we score.
    assert "secret" not in text
    assert "color:red" not in text


def test_fetch_filing_text_transport_failure_returns_none(monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("sec down")

    monkeypatch.setattr(sec_edgar.requests, "get", boom)

    assert sec_edgar.fetch_filing_text("https://www.sec.gov/x.htm") is None
