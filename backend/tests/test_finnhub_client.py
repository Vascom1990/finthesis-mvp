"""Unit tests for the Finnhub provider client, with the HTTP layer mocked (no network).

The provider is best-effort: a missing key or any transport/parse failure returns None
rather than raising. A successful call normalizes Finnhub's items — skipping malformed ones,
de-duplicating by url, and sorting newest-first.
"""

from dataclasses import replace
from datetime import datetime, timezone

import requests

from providers import finnhub_client


class FakeResponse:
    """Stand-in for requests.Response: .raise_for_status() + .json()."""

    def __init__(self, payload, *, ok=True):
        self._payload = payload
        self._ok = ok

    def raise_for_status(self):
        if not self._ok:
            raise requests.HTTPError("boom")

    def json(self):
        return self._payload


def _with_key(monkeypatch, key="test-key"):
    """Point the module's settings at a copy carrying (or lacking) a Finnhub key."""
    monkeypatch.setattr(
        finnhub_client, "settings", replace(finnhub_client.settings, finnhub_api_key=key)
    )


def _stub_get(monkeypatch, payload=None, *, ok=True, capture=None):
    """Replace finnhub_client.requests.get with a fake returning `payload`."""

    def fake_get(url, params=None, timeout=None):
        if capture is not None:
            capture["url"] = url
            capture["params"] = params
            capture["timeout"] = timeout
        return FakeResponse(payload, ok=ok)

    monkeypatch.setattr(finnhub_client.requests, "get", fake_get)


# One Apple 10-Q-era article, unix datetime is 2024-08-02T12:00:00Z.
def _item(headline="A", source="Reuters", url="https://x/a", ts=1722600000, **extra):
    return {"headline": headline, "source": source, "url": url, "datetime": ts, **extra}


def test_maps_fields_and_sorts_newest_first(monkeypatch):
    _with_key(monkeypatch)
    _stub_get(
        monkeypatch,
        [
            _item(headline="older", url="https://x/1", ts=1000),
            _item(headline="newest", url="https://x/2", ts=3000),
            _item(headline="middle", url="https://x/3", ts=2000),
        ],
    )

    articles = finnhub_client.fetch_company_news("AAPL")

    assert [a.headline for a in articles] == ["newest", "middle", "older"]
    assert articles[0].source == "Reuters"
    assert articles[0].url == "https://x/2"


def test_converts_unix_datetime_to_aware_utc(monkeypatch):
    _with_key(monkeypatch)
    _stub_get(monkeypatch, [_item(ts=1722600000)])

    published = finnhub_client.fetch_company_news("AAPL")[0].published

    assert published == datetime(2024, 8, 2, 12, 0, 0, tzinfo=timezone.utc)
    assert published.tzinfo is not None  # timezone-aware


def test_skips_malformed_items(monkeypatch):
    _with_key(monkeypatch)
    _stub_get(
        monkeypatch,
        [
            {"source": "R", "url": "https://x/1", "datetime": 1000},  # no headline
            {"headline": "no url", "source": "R", "datetime": 1000},  # no url
            _item(headline="bad ts", url="https://x/3", ts="not-a-number"),  # bad datetime
            _item(headline="good", url="https://x/4", ts=1000),  # valid
        ],
    )

    articles = finnhub_client.fetch_company_news("AAPL")

    assert [a.headline for a in articles] == ["good"]


def test_skips_non_http_url(monkeypatch):
    # Defense-in-depth: a non-http(s) url (e.g. a javascript: link) must never reach the
    # frontend as an href, so such items are dropped during normalization.
    _with_key(monkeypatch)
    _stub_get(
        monkeypatch,
        [
            _item(headline="hostile", url="javascript:alert(1)", ts=2000),
            _item(headline="also bad", url="data:text/html,<script>", ts=1500),
            _item(headline="ok", url="https://news/ok", ts=1000),
        ],
    )

    articles = finnhub_client.fetch_company_news("AAPL")

    assert [a.headline for a in articles] == ["ok"]


def test_dedupes_by_url_keeping_newest(monkeypatch):
    _with_key(monkeypatch)
    _stub_get(
        monkeypatch,
        [
            _item(headline="stale", url="https://x/dup", ts=1000),
            _item(headline="fresh", url="https://x/dup", ts=5000),
        ],
    )

    articles = finnhub_client.fetch_company_news("AAPL")

    assert len(articles) == 1
    assert articles[0].headline == "fresh"


def test_successful_call_with_no_articles_returns_empty_list(monkeypatch):
    _with_key(monkeypatch)
    _stub_get(monkeypatch, [])

    assert finnhub_client.fetch_company_news("AAPL") == []


def test_missing_key_returns_none_without_calling_provider(monkeypatch):
    _with_key(monkeypatch, key=None)

    def fail(*args, **kwargs):
        raise AssertionError("provider must not be called without a key")

    monkeypatch.setattr(finnhub_client.requests, "get", fail)

    assert finnhub_client.fetch_company_news("AAPL") is None


def test_http_error_returns_none(monkeypatch):
    _with_key(monkeypatch)
    _stub_get(monkeypatch, [_item()], ok=False)

    assert finnhub_client.fetch_company_news("AAPL") is None


def test_timeout_returns_none(monkeypatch):
    # The spec's "provider unreachable (timeout)" edge case: best-effort → None, never raises.
    _with_key(monkeypatch)

    def timeout(*args, **kwargs):
        raise requests.exceptions.Timeout("slow")

    monkeypatch.setattr(finnhub_client.requests, "get", timeout)

    assert finnhub_client.fetch_company_news("AAPL") is None


def test_non_list_payload_returns_none(monkeypatch):
    _with_key(monkeypatch)
    _stub_get(monkeypatch, {"error": "rate limited"})

    assert finnhub_client.fetch_company_news("AAPL") is None


def test_passes_symbol_token_and_date_range(monkeypatch):
    _with_key(monkeypatch, key="secret")
    capture = {}
    _stub_get(monkeypatch, [], capture=capture)

    finnhub_client.fetch_company_news("AAPL", days=30)

    params = capture["params"]
    assert params["symbol"] == "AAPL"
    assert params["token"] == "secret"
    # `from` is `days` earlier than `to`, both ISO dates (YYYY-MM-DD).
    frm = datetime.fromisoformat(params["from"]).date()
    to = datetime.fromisoformat(params["to"]).date()
    assert (to - frm).days == 30
