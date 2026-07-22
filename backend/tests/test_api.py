"""Endpoint tests. The provider layer is mocked, so yfinance is never called.
Most endpoints touch no database; the snapshot test uses an in-memory SQLite via a
`get_db` override."""

from datetime import date, datetime, timezone

from fastapi.testclient import TestClient

import main
import store
from config import settings
from db import get_db
from providers import finnhub_client, sec_edgar, yfinance_client


def _sample_statements():
    """A minimal normalized Statements: one income line, empty balance/cash-flow."""
    income = {
        "annual": {
            "periods": ["2023-12-31"],
            "line_items": [
                {"label": "Revenue", "concept": "Revenues", "unit": "USD", "values": {"2023-12-31": 120.0}}
            ],
        },
        "quarterly": {"periods": [], "line_items": []},
    }
    empty = {
        "annual": {"periods": [], "line_items": []},
        "quarterly": {"periods": [], "line_items": []},
    }
    return sec_edgar.Statements(income=income, balance=empty, cash_flow=empty)


def test_get_history_returns_points(client, monkeypatch):
    monkeypatch.setattr(
        yfinance_client,
        "fetch_price_history",
        lambda ticker, period: [
            yfinance_client.PricePoint(
                day=date(2026, 1, 2),
                open=148.0,
                high=152.5,
                low=147.5,
                close=150.0,
                volume=1_000_000.0,
            )
        ],
    )

    response = client.get("/api/history/aapl", params={"period": "1M"})

    assert response.status_code == 200
    body = response.json()
    assert body["ticker"] == "AAPL"  # normalized to upper-case
    assert body["period"] == "1M"
    assert body["history"] == [
        {
            "time": "2026-01-02",
            # `value` mirrors `close` so single-series charts need no OHLC handling.
            "value": 150.0,
            "open": 148.0,
            "high": 152.5,
            "low": 147.5,
            "close": 150.0,
            "volume": 1_000_000.0,
        }
    ]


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


def test_get_dividends_returns_events(client, monkeypatch):
    monkeypatch.setattr(
        yfinance_client,
        "fetch_dividends",
        lambda symbol: [(date(2023, 2, 10), 0.23), (date(2023, 5, 12), 0.24)],
    )

    response = client.get("/api/dividends/aapl")

    assert response.status_code == 200
    body = response.json()
    assert body["symbol"] == "AAPL"  # normalized to upper-case
    assert body["dividends"] == [
        {"ex_date": "2023-02-10", "amount": 0.23},
        {"ex_date": "2023-05-12", "amount": 0.24},
    ]


def test_get_dividends_no_dividends_returns_empty_list(client, monkeypatch):
    # A non-paying (or unknown) symbol is a normal 200 with an empty list, not a 404.
    monkeypatch.setattr(yfinance_client, "fetch_dividends", lambda symbol: [])

    response = client.get("/api/dividends/goog")

    assert response.status_code == 200
    assert response.json() == {"symbol": "GOOG", "dividends": []}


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


def _client_with_db(sessionmaker):
    """A TestClient whose `get_db` yields sessions from `sessionmaker`.

    Like the snapshot test, uses a plain TestClient (never entered as a context
    manager) so the lifespan — and any real DB — is never touched.
    """

    def override_get_db():
        db = sessionmaker()
        try:
            yield db
        finally:
            db.close()

    main.app.dependency_overrides[get_db] = override_get_db
    return TestClient(main.app)


def test_get_statements_returns_normalized_and_caches(monkeypatch, in_memory_sessionmaker):
    monkeypatch.setattr(sec_edgar, "lookup_cik", lambda symbol: "0000320193")
    monkeypatch.setattr(sec_edgar, "fetch_statements", lambda cik: _sample_statements())

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/statements/aapl")

        assert response.status_code == 200
        body = response.json()
        assert body["symbol"] == "AAPL"  # normalized to upper-case
        assert body["cik"] == "0000320193"
        revenue = body["income"]["annual"]["line_items"][0]
        assert revenue["label"] == "Revenue"
        assert revenue["values"] == {"2023-12-31": 120.0}

        # The normalized statements were written through the store for reuse.
        verify = in_memory_sessionmaker()
        try:
            row = store.read_payload(verify, "AAPL", "statements")
            assert row is not None
            assert row.source == "sec_edgar"
            assert row.data["cik"] == "0000320193"
        finally:
            verify.close()
    finally:
        main.app.dependency_overrides.clear()


def test_get_statements_non_us_symbol_returns_friendly_404(monkeypatch, in_memory_sessionmaker):
    # Not in EDGAR's ticker map — treated as unsupported (non-US), not an error.
    monkeypatch.setattr(sec_edgar, "lookup_cik", lambda symbol: None)

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/statements/nesn.sw")

        assert response.status_code == 404
        detail = response.json()["detail"]
        assert "US-listed" in detail
        assert "NESN.SW" in detail
    finally:
        main.app.dependency_overrides.clear()


def test_get_statements_serves_fresh_cache_without_refetching(monkeypatch, in_memory_sessionmaker):
    monkeypatch.setattr(sec_edgar, "lookup_cik", lambda symbol: "0000320193")

    # Pre-populate a fresh cached payload (as_of stamped now by the store).
    cached = main.StatementsResponse(
        symbol="AAPL", cik="0000320193", **_sample_statements()._asdict()
    ).model_dump()
    seed = in_memory_sessionmaker()
    try:
        store.write_payload(
            seed, symbol="AAPL", source="sec_edgar", payload_type="statements", data=cached
        )
    finally:
        seed.close()

    def fail(cik):
        raise AssertionError("fetch_statements must not be called when cache is fresh")

    monkeypatch.setattr(sec_edgar, "fetch_statements", fail)

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/statements/aapl")

        assert response.status_code == 200
        assert response.json()["cik"] == "0000320193"
    finally:
        main.app.dependency_overrides.clear()


def test_get_statements_no_data_returns_404(monkeypatch, in_memory_sessionmaker):
    monkeypatch.setattr(sec_edgar, "lookup_cik", lambda symbol: "0000320193")
    monkeypatch.setattr(sec_edgar, "fetch_statements", lambda cik: None)

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/statements/aapl")

        assert response.status_code == 404
        assert "No statement data" in response.json()["detail"]
    finally:
        main.app.dependency_overrides.clear()


def _sample_filings():
    """A minimal normalized filing list: one 10-Q with a document URL."""
    return [
        sec_edgar.Filing(
            form="10-Q",
            filed_date=date(2024, 8, 2),
            url="https://www.sec.gov/Archives/edgar/data/320193/000032019324000081/aapl-20240629.htm",
            accession="0000320193-24-000081",
        )
    ]


def test_get_filings_returns_normalized_and_caches(monkeypatch, in_memory_sessionmaker):
    monkeypatch.setattr(sec_edgar, "lookup_cik", lambda symbol: "0000320193")
    monkeypatch.setattr(sec_edgar, "fetch_filings", lambda cik: _sample_filings())

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/filings/aapl")

        assert response.status_code == 200
        body = response.json()
        assert body["symbol"] == "AAPL"  # normalized to upper-case
        assert body["cik"] == "0000320193"
        filing = body["filings"][0]
        assert filing["form"] == "10-Q"
        assert filing["filed_date"] == "2024-08-02"
        assert filing["url"].endswith("aapl-20240629.htm")

        # The normalized filings were written through the store for reuse.
        verify = in_memory_sessionmaker()
        try:
            row = store.read_payload(verify, "AAPL", "filings")
            assert row is not None
            assert row.source == "sec_edgar"
            assert row.data["cik"] == "0000320193"
        finally:
            verify.close()
    finally:
        main.app.dependency_overrides.clear()


def test_get_filings_non_us_symbol_returns_friendly_404(monkeypatch, in_memory_sessionmaker):
    monkeypatch.setattr(sec_edgar, "lookup_cik", lambda symbol: None)

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/filings/nesn.sw")

        assert response.status_code == 404
        detail = response.json()["detail"]
        assert "US-listed" in detail
        assert "NESN.SW" in detail
    finally:
        main.app.dependency_overrides.clear()


def test_get_filings_serves_fresh_cache_without_refetching(monkeypatch, in_memory_sessionmaker):
    monkeypatch.setattr(sec_edgar, "lookup_cik", lambda symbol: "0000320193")

    cached = main.FilingsResponse(
        symbol="AAPL",
        cik="0000320193",
        filings=[
            main.FilingItem(
                form=f.form,
                filed_date=f.filed_date.isoformat(),
                url=f.url,
                accession=f.accession,
            )
            for f in _sample_filings()
        ],
    ).model_dump()
    seed = in_memory_sessionmaker()
    try:
        store.write_payload(
            seed, symbol="AAPL", source="sec_edgar", payload_type="filings", data=cached
        )
    finally:
        seed.close()

    def fail(cik):
        raise AssertionError("fetch_filings must not be called when cache is fresh")

    monkeypatch.setattr(sec_edgar, "fetch_filings", fail)

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/filings/aapl")

        assert response.status_code == 200
        assert response.json()["filings"][0]["form"] == "10-Q"
    finally:
        main.app.dependency_overrides.clear()


def test_get_filings_no_data_returns_404(monkeypatch, in_memory_sessionmaker):
    monkeypatch.setattr(sec_edgar, "lookup_cik", lambda symbol: "0000320193")
    monkeypatch.setattr(sec_edgar, "fetch_filings", lambda cik: None)

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/filings/aapl")

        assert response.status_code == 404
        assert "No filings available" in response.json()["detail"]
    finally:
        main.app.dependency_overrides.clear()


def _mixed_filings():
    """A realistic filing mix: report forms sprinkled among Form 4 noise, newest-first."""
    forms = ["4", "10-Q", "4", "8-K", "4", "10-K", "4", "10-K/A", "4", "DEF 14A"]
    return [
        sec_edgar.Filing(
            form=form,
            filed_date=date(2024, 1, 1),
            url=f"https://sec.gov/{i}.htm",
            accession=f"0000320193-24-{i:06d}",
        )
        for i, form in enumerate(forms)
    ]


def test_get_filings_forms_filter_returns_only_matching(monkeypatch, in_memory_sessionmaker):
    monkeypatch.setattr(sec_edgar, "lookup_cik", lambda symbol: "0000320193")
    monkeypatch.setattr(sec_edgar, "fetch_filings", lambda cik: _mixed_filings())

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/filings/aapl", params={"forms": "10-K,10-Q,8-K"})

        assert response.status_code == 200
        forms = [f["form"] for f in response.json()["filings"]]
        # Order preserved; Form 4 / DEF 14A dropped; the 10-K/A amendment kept under 10-K.
        assert forms == ["10-Q", "8-K", "10-K", "10-K/A"]
    finally:
        main.app.dependency_overrides.clear()


def test_get_filings_default_and_filtered_are_capped(monkeypatch, in_memory_sessionmaker):
    monkeypatch.setattr(sec_edgar, "lookup_cik", lambda symbol: "0000320193")
    # 60 8-Ks — more than the display cap either way.
    many = [
        sec_edgar.Filing(
            form="8-K",
            filed_date=date(2024, 1, 1),
            url=f"https://sec.gov/{i}.htm",
            accession=f"0000320193-24-{i:06d}",
        )
        for i in range(60)
    ]
    monkeypatch.setattr(sec_edgar, "fetch_filings", lambda cik: many)

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        default = test_client.get("/api/filings/aapl")
        filtered = test_client.get("/api/filings/aapl", params={"forms": "8-K"})

        assert len(default.json()["filings"]) == main._FILINGS_LIMIT
        assert len(filtered.json()["filings"]) == main._FILINGS_LIMIT
    finally:
        main.app.dependency_overrides.clear()


def test_get_filings_stale_schema_cache_is_refetched(monkeypatch, in_memory_sessionmaker):
    # A fresh cache row written before `accession` existed must not 500 — it's discarded
    # and refetched, then overwritten with the current shape.
    monkeypatch.setattr(sec_edgar, "lookup_cik", lambda symbol: "0000320193")
    old_format = {
        "symbol": "AAPL",
        "cik": "0000320193",
        "filings": [{"form": "10-Q", "filed_date": "2024-08-02", "url": "https://sec.gov/a.htm"}],
    }
    seed = in_memory_sessionmaker()
    try:
        store.write_payload(
            seed, symbol="AAPL", source="sec_edgar", payload_type="filings", data=old_format
        )
    finally:
        seed.close()
    monkeypatch.setattr(sec_edgar, "fetch_filings", lambda cik: _sample_filings())

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/filings/aapl")

        assert response.status_code == 200
        assert response.json()["filings"][0]["accession"] == "0000320193-24-000081"

        # The outdated row was replaced with the current-shape payload.
        verify = in_memory_sessionmaker()
        try:
            row = store.read_payload(verify, "AAPL", "filings")
            assert row.data["filings"][0]["accession"] == "0000320193-24-000081"
        finally:
            verify.close()
    finally:
        main.app.dependency_overrides.clear()


_ACCESSION = "0000320193-24-000081"


def _seed_filings_cache(sessionmaker):
    """Write a filings cache row so the sentiment endpoint can resolve _ACCESSION -> url."""
    cached = main.FilingsResponse(
        symbol="AAPL",
        cik="0000320193",
        filings=[
            main.FilingItem(
                form=f.form,
                filed_date=f.filed_date.isoformat(),
                url=f.url,
                accession=f.accession,
            )
            for f in _sample_filings()
        ],
    ).model_dump()
    seed = sessionmaker()
    try:
        store.write_payload(
            seed, symbol="AAPL", source="sec_edgar", payload_type="filings", data=cached
        )
    finally:
        seed.close()


def test_get_filing_sentiment_computes_and_caches(monkeypatch, in_memory_sessionmaker):
    monkeypatch.setattr(sec_edgar, "lookup_cik", lambda symbol: "0000320193")
    _seed_filings_cache(in_memory_sessionmaker)
    # Real LM scoring over known words: "able"/"abundant" are positive, "abandon" negative.
    monkeypatch.setattr(
        sec_edgar, "fetch_filing_text", lambda url: "Able and abundant, not abandon."
    )

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get(f"/api/filings/aapl/sentiment/{_ACCESSION}")

        assert response.status_code == 200
        body = response.json()
        assert body["symbol"] == "AAPL"
        assert body["accession"] == _ACCESSION
        assert body["form"] == "10-Q"
        assert body["positive"] == 2
        assert body["negative"] == 1
        assert round(body["score"], 3) == round((2 - 1) / 3, 3)

        # The score was cached under a per-accession key for reuse.
        verify = in_memory_sessionmaker()
        try:
            row = store.read_payload(verify, "AAPL", f"sentiment:{_ACCESSION}")
            assert row is not None
            assert row.source == "sec_edgar+lm"
        finally:
            verify.close()
    finally:
        main.app.dependency_overrides.clear()


def test_get_filing_sentiment_serves_cache_without_refetching(monkeypatch, in_memory_sessionmaker):
    monkeypatch.setattr(sec_edgar, "lookup_cik", lambda symbol: "0000320193")

    cached = main.SentimentResponse(
        symbol="AAPL",
        accession=_ACCESSION,
        form="10-Q",
        score=0.33,
        positive=2,
        negative=1,
        uncertainty=0,
        total_words=5,
    ).model_dump()
    seed = in_memory_sessionmaker()
    try:
        store.write_payload(
            seed,
            symbol="AAPL",
            source="sec_edgar+lm",
            payload_type=f"sentiment:{_ACCESSION}",
            data=cached,
        )
    finally:
        seed.close()

    def fail(url):
        raise AssertionError("fetch_filing_text must not run when sentiment is cached")

    monkeypatch.setattr(sec_edgar, "fetch_filing_text", fail)

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get(f"/api/filings/aapl/sentiment/{_ACCESSION}")

        assert response.status_code == 200
        assert response.json()["score"] == 0.33
    finally:
        main.app.dependency_overrides.clear()


def test_get_filing_sentiment_non_us_symbol_returns_404(monkeypatch, in_memory_sessionmaker):
    monkeypatch.setattr(sec_edgar, "lookup_cik", lambda symbol: None)

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get(f"/api/filings/nesn.sw/sentiment/{_ACCESSION}")

        assert response.status_code == 404
        assert "US-listed" in response.json()["detail"]
    finally:
        main.app.dependency_overrides.clear()


def test_get_filing_sentiment_unknown_accession_returns_404(monkeypatch, in_memory_sessionmaker):
    monkeypatch.setattr(sec_edgar, "lookup_cik", lambda symbol: "0000320193")
    _seed_filings_cache(in_memory_sessionmaker)
    # Not in the cached list, and a fresh fetch finds nothing either.
    monkeypatch.setattr(sec_edgar, "fetch_filings", lambda cik: [])

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/filings/aapl/sentiment/9999999999-99-999999")

        assert response.status_code == 404
        assert "not found" in response.json()["detail"]
    finally:
        main.app.dependency_overrides.clear()


def test_get_filing_sentiment_text_unavailable_returns_502(monkeypatch, in_memory_sessionmaker):
    monkeypatch.setattr(sec_edgar, "lookup_cik", lambda symbol: "0000320193")
    _seed_filings_cache(in_memory_sessionmaker)
    monkeypatch.setattr(sec_edgar, "fetch_filing_text", lambda url: None)

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get(f"/api/filings/aapl/sentiment/{_ACCESSION}")

        assert response.status_code == 502
        assert "Could not retrieve" in response.json()["detail"]
    finally:
        main.app.dependency_overrides.clear()


def test_get_filing_sentiment_malformed_accession_returns_404(monkeypatch, in_memory_sessionmaker):
    # A junk accession is rejected on shape before any provider/DB work (and can't blow
    # past the store's payload_type column width).
    def fail(symbol):
        raise AssertionError("lookup_cik must not run for a malformed accession")

    monkeypatch.setattr(sec_edgar, "lookup_cik", fail)

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/filings/aapl/sentiment/not-an-accession")

        assert response.status_code == 404
        assert "not a valid accession" in response.json()["detail"]
    finally:
        main.app.dependency_overrides.clear()


def test_get_filing_sentiment_document_less_filing_returns_404(monkeypatch, in_memory_sessionmaker):
    monkeypatch.setattr(sec_edgar, "lookup_cik", lambda symbol: "0000320193")
    # Seed a filing whose URL is the index folder (no primary document -> trailing slash).
    index_only = main.FilingsResponse(
        symbol="AAPL",
        cik="0000320193",
        filings=[
            main.FilingItem(
                form="8-K",
                filed_date="2024-07-15",
                url="https://www.sec.gov/Archives/edgar/data/320193/000032019324000081/",
                accession=_ACCESSION,
            )
        ],
    ).model_dump()
    seed = in_memory_sessionmaker()
    try:
        store.write_payload(
            seed, symbol="AAPL", source="sec_edgar", payload_type="filings", data=index_only
        )
    finally:
        seed.close()

    def fail(url):
        raise AssertionError("fetch_filing_text must not run for a document-less filing")

    monkeypatch.setattr(sec_edgar, "fetch_filing_text", fail)

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get(f"/api/filings/aapl/sentiment/{_ACCESSION}")

        assert response.status_code == 404
        assert "no scorable document" in response.json()["detail"]
    finally:
        main.app.dependency_overrides.clear()


# --- /api/news --------------------------------------------------------------------

def _news_article(headline="Headline", url="https://news/a", ts=1722600000, source="Reuters"):
    """A NewsArticle as the Finnhub client would return it (ts is unix seconds → aware UTC)."""
    return finnhub_client.NewsArticle(
        headline=headline,
        source=source,
        url=url,
        published=datetime.fromtimestamp(ts, tz=timezone.utc),
    )


def test_get_news_returns_normalized_and_caches(monkeypatch, in_memory_sessionmaker):
    # Provider returns already-normalized, newest-first articles; the endpoint preserves order.
    monkeypatch.setattr(
        finnhub_client,
        "fetch_company_news",
        lambda symbol: [
            _news_article(headline="newest", url="https://news/2", ts=1722600000),
            _news_article(headline="older", url="https://news/1", ts=1719921600),
        ],
    )

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/news/aapl")

        assert response.status_code == 200
        body = response.json()
        assert body["symbol"] == "AAPL"  # normalized to upper-case
        assert [item["headline"] for item in body["news"]] == ["newest", "older"]
        first = body["news"][0]
        assert first["source"] == "Reuters"
        assert first["url"] == "https://news/2"
        # Aware-UTC datetime serialized as ISO 8601 with a "Z" suffix.
        assert first["datetime"] == "2024-08-02T12:00:00Z"

        # The normalized feed was written through the store for reuse.
        verify = in_memory_sessionmaker()
        try:
            row = store.read_payload(verify, "AAPL", "news")
            assert row is not None
            assert row.source == "finnhub"
            assert len(row.data["news"]) == 2
        finally:
            verify.close()
    finally:
        main.app.dependency_overrides.clear()


def test_get_news_caps_at_limit(monkeypatch, in_memory_sessionmaker):
    # 25 articles from the provider — more than the display cap.
    many = [_news_article(url=f"https://news/{i}", ts=1722600000 - i) for i in range(25)]
    monkeypatch.setattr(finnhub_client, "fetch_company_news", lambda symbol: many)

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/news/aapl")

        assert response.status_code == 200
        assert len(response.json()["news"]) == main._NEWS_LIMIT
    finally:
        main.app.dependency_overrides.clear()


def test_get_news_serves_fresh_cache_without_calling_provider(monkeypatch, in_memory_sessionmaker):
    cached = main.NewsResponse(
        symbol="AAPL",
        news=[main.NewsItem(headline="cached", source="Reuters", url="https://news/c", datetime="2024-08-02T12:00:00Z")],
    ).model_dump()
    seed = in_memory_sessionmaker()
    try:
        store.write_payload(seed, symbol="AAPL", source="finnhub", payload_type="news", data=cached)
    finally:
        seed.close()

    def fail(symbol):
        raise AssertionError("fetch_company_news must not be called when cache is fresh")

    monkeypatch.setattr(finnhub_client, "fetch_company_news", fail)

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/news/aapl")

        assert response.status_code == 200
        assert response.json()["news"][0]["headline"] == "cached"
    finally:
        main.app.dependency_overrides.clear()


def test_get_news_serves_stale_cache_on_provider_failure(monkeypatch, in_memory_sessionmaker):
    cached = main.NewsResponse(
        symbol="AAPL",
        news=[main.NewsItem(headline="stale", source="Reuters", url="https://news/s", datetime="2024-08-02T12:00:00Z")],
    ).model_dump()
    seed = in_memory_sessionmaker()
    try:
        store.write_payload(seed, symbol="AAPL", source="finnhub", payload_type="news", data=cached)
        # Backdate the row so it's older than NEWS_TTL (forces a refetch attempt).
        row = store.read_payload(seed, "AAPL", "news")
        row.as_of = datetime(2020, 1, 1, tzinfo=timezone.utc)
        seed.commit()
    finally:
        seed.close()

    # Provider fails (None) → the stale cache is served rather than an empty feed.
    monkeypatch.setattr(finnhub_client, "fetch_company_news", lambda symbol: None)

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/news/aapl")

        assert response.status_code == 200
        assert response.json()["news"][0]["headline"] == "stale"
    finally:
        main.app.dependency_overrides.clear()


def test_get_news_provider_failure_no_cache_returns_empty(monkeypatch, in_memory_sessionmaker):
    monkeypatch.setattr(finnhub_client, "fetch_company_news", lambda symbol: None)

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/news/aapl")

        assert response.status_code == 200  # never a 500
        assert response.json() == {"symbol": "AAPL", "news": []}
    finally:
        main.app.dependency_overrides.clear()


def test_get_news_quiet_symbol_returns_empty(monkeypatch, in_memory_sessionmaker):
    # A successful fetch that finds no articles (quiet/unknown symbol) → 200 empty, not 404.
    monkeypatch.setattr(finnhub_client, "fetch_company_news", lambda symbol: [])

    test_client = _client_with_db(in_memory_sessionmaker)
    try:
        response = test_client.get("/api/news/zzzz")

        assert response.status_code == 200
        assert response.json() == {"symbol": "ZZZZ", "news": []}
    finally:
        main.app.dependency_overrides.clear()


# --- CORS -------------------------------------------------------------------------
# Regression guard for #49: CORS must stay scoped to the configured origins and must
# never fall back to a "*" wildcard (which, combined with allow_credentials, is both
# insecure and invalid in the browser). Preflight OPTIONS is handled by the middleware
# directly, so these touch no route handler, provider, or database.

def test_cors_allows_the_configured_origin(client):
    # Derive the origin from settings (not a hardcoded literal) so the guard holds for any
    # CORS_ORIGINS a dev/CI has set, not just the localhost default.
    configured = settings.cors_origins[0]
    response = client.options(
        "/api/overview/aapl",
        headers={"Origin": configured, "Access-Control-Request-Method": "GET"},
    )
    # A configured origin is echoed back so the browser allows it.
    assert response.headers.get("access-control-allow-origin") == configured


def test_cors_rejects_an_unconfigured_origin(client):
    response = client.options(
        "/api/overview/aapl",
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"},
    )
    # An origin absent from CORS_ORIGINS is never granted access, and the API never
    # answers with a "*" wildcard.
    acao = response.headers.get("access-control-allow-origin")
    assert acao != "https://evil.example"
    assert acao != "*"
