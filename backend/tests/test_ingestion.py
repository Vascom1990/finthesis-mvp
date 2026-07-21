"""Tests for the scheduled ingestion jobs. yfinance is mocked and the store is an
in-memory SQLite DB, so no network or real DB is touched."""

import ingestion
import store
from providers import yfinance_client


def test_ingest_writes_prices_for_each_ticker(in_memory_sessionmaker, monkeypatch):
    monkeypatch.setattr(yfinance_client, "fetch_latest_price", lambda symbol: 150.0)

    written, skipped = ingestion.ingest_yfinance_prices(
        ["aapl", "msft"], session_factory=in_memory_sessionmaker
    )

    assert (written, skipped) == (2, 0)
    verify = in_memory_sessionmaker()
    try:
        assert store.read_payload(verify, "AAPL", "price").data == {"price": 150.0}
        assert store.read_payload(verify, "MSFT", "price").data == {"price": 150.0}
    finally:
        verify.close()


def test_ingest_skips_ticker_without_price(in_memory_sessionmaker, monkeypatch):
    monkeypatch.setattr(yfinance_client, "fetch_latest_price", lambda symbol: None)

    written, skipped = ingestion.ingest_yfinance_prices(
        ["aapl"], session_factory=in_memory_sessionmaker
    )

    assert (written, skipped) == (0, 1)
    verify = in_memory_sessionmaker()
    try:
        assert store.read_payload(verify, "AAPL", "price") is None
    finally:
        verify.close()


def test_ingest_one_bad_ticker_does_not_stop_the_batch(in_memory_sessionmaker, monkeypatch):
    def price(symbol):
        if symbol == "BAD":
            raise RuntimeError("provider blew up")
        return 100.0

    monkeypatch.setattr(yfinance_client, "fetch_latest_price", price)

    written, skipped = ingestion.ingest_yfinance_prices(
        ["good", "bad"], session_factory=in_memory_sessionmaker
    )

    assert (written, skipped) == (1, 1)
    verify = in_memory_sessionmaker()
    try:
        assert store.read_payload(verify, "GOOD", "price").data == {"price": 100.0}
    finally:
        verify.close()


def test_create_scheduler_registers_the_yfinance_job():
    # Wiring check: the job is registered (unstarted) so it can't silently disappear.
    scheduler = ingestion.create_scheduler()
    job_ids = [job.id for job in scheduler.get_jobs()]

    assert "yfinance-prices" in job_ids
