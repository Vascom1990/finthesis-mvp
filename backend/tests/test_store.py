"""Unit tests for the normalized cache store. The `session` fixture (in conftest.py)
provides a fresh in-memory SQLite DB with all tables created."""

import store


def test_write_then_read(session):
    store.write_payload(
        session, symbol="AAPL", source="yfinance", payload_type="price", data={"price": 150.0}
    )

    row = store.read_payload(session, "AAPL", "price")

    assert row is not None
    assert row.source == "yfinance"
    assert row.data == {"price": 150.0}
    assert row.as_of is not None


def test_read_missing_returns_none(session):
    assert store.read_payload(session, "AAPL", "price") is None


def test_write_upserts_by_symbol_and_type(session):
    store.write_payload(
        session, symbol="AAPL", source="yfinance", payload_type="price", data={"price": 150.0}
    )
    store.write_payload(
        session, symbol="AAPL", source="yfinance", payload_type="price", data={"price": 175.0}
    )

    rows = session.query(store.CachedPayload).filter_by(symbol="AAPL", payload_type="price").all()
    assert len(rows) == 1  # upserted, not duplicated
    assert rows[0].data == {"price": 175.0}


def test_distinct_payload_types_coexist(session):
    store.write_payload(
        session, symbol="AAPL", source="yfinance", payload_type="price", data={"price": 1}
    )
    store.write_payload(
        session, symbol="AAPL", source="finnhub", payload_type="quote", data={"q": 2}
    )

    assert store.read_payload(session, "AAPL", "price").data == {"price": 1}
    assert store.read_payload(session, "AAPL", "quote").data == {"q": 2}
