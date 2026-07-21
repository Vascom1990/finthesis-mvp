"""Unit tests for provider-neutral helpers in the providers package."""

from providers import normalize_ticker


def test_normalize_ticker():
    assert normalize_ticker("  aapl ") == "AAPL"
