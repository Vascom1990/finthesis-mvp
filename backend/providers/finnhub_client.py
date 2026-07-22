"""Finnhub provider client.

Finnhub's free tier is our source for recent, ticker-tagged company news
(https://finnhub.io/docs/api/company-news). Like the other providers, network calls are
**best-effort**: a missing API key or any transport/parse failure logs and returns None
rather than raising, so a flaky Finnhub call degrades the news feature instead of 500-ing
the app.

The `company-news` endpoint takes a symbol and a from/to date range (YYYY-MM-DD) and returns
every article Finnhub has tagged to that symbol in the range — there is no relevance ranking
and no pagination. We normalize each item to the essentials the frontend lists (headline,
source, url, published time), drop malformed items, de-duplicate by url, and sort newest-first.

Named `finnhub_client` (not `finnhub`) to avoid shadowing the `finnhub` PyPI package, matching
the `yfinance_client` convention.
"""

import logging
from datetime import date, datetime, timedelta, timezone
from typing import NamedTuple

import requests

from config import settings

logger = logging.getLogger(__name__)

# Finnhub company-news endpoint. Params: symbol, from, to (YYYY-MM-DD), token.
_COMPANY_NEWS_URL = "https://finnhub.io/api/v1/company-news"

_HTTP_TIMEOUT = 15  # seconds

# Default look-back window for the recent-news feed, in days.
_DEFAULT_DAYS = 30


class NewsArticle(NamedTuple):
    """One company-news article, normalized to what the frontend lists and links to."""

    headline: str  # article title
    source: str  # publisher, e.g. "Reuters"
    url: str  # link to the original article
    published: datetime  # publication time (timezone-aware, UTC)


def fetch_company_news(symbol: str, *, days: int = _DEFAULT_DAYS) -> list[NewsArticle] | None:
    """Return `symbol`'s recent company news, newest-first, or None on failure.

    Queries Finnhub `company-news` for the last `days` days. Best-effort: a missing
    `FINNHUB_API_KEY` or any transport/parse failure logs and returns None (never raises) —
    the caller treats None as "unavailable" (distinct from an empty list, which is a
    successful fetch that found no articles). Malformed items (missing headline/url/timestamp)
    are skipped; duplicates (same url) are collapsed keeping the newest; the result is sorted
    newest-first.
    """
    if not settings.finnhub_api_key:
        logger.warning(
            "Finnhub not configured (FINNHUB_API_KEY unset); skipping news for %s", symbol
        )
        return None

    today = date.today()
    params = {
        "symbol": symbol,
        "from": (today - timedelta(days=days)).isoformat(),
        "to": today.isoformat(),
        "token": settings.finnhub_api_key,
    }
    try:
        response = requests.get(_COMPANY_NEWS_URL, params=params, timeout=_HTTP_TIMEOUT)
        response.raise_for_status()
        raw = response.json()
    except Exception:
        logger.exception("Finnhub company-news request failed for %s", symbol)
        return None

    if not isinstance(raw, list):
        logger.warning("Finnhub company-news returned an unexpected shape for %s", symbol)
        return None

    return _normalize(raw)


def _normalize(raw: list) -> list[NewsArticle]:
    """Map Finnhub items to NewsArticle: skip malformed, de-dupe by url, newest-first."""
    by_url: dict[str, NewsArticle] = {}
    for item in raw:
        article = _to_article(item)
        if article is None:
            continue
        existing = by_url.get(article.url)
        if existing is None or article.published > existing.published:
            by_url[article.url] = article
    return sorted(by_url.values(), key=lambda a: a.published, reverse=True)


def _to_article(item: object) -> NewsArticle | None:
    """Convert one Finnhub item to a NewsArticle, or None if it's malformed.

    Requires a headline, an http(s) url, and a numeric unix timestamp. `bool` is rejected as
    a timestamp (it's an `int` subclass but never a real epoch value). The url scheme is
    checked here so a hostile/malformed value (e.g. a `javascript:` link) can never reach the
    frontend as an href — defense-in-depth alongside the link's `rel="noopener noreferrer"`.
    """
    if not isinstance(item, dict):
        return None
    headline = item.get("headline")
    source = item.get("source")
    url = item.get("url")
    ts = item.get("datetime")
    url_ok = isinstance(url, str) and url.startswith(("http://", "https://"))
    ts_ok = isinstance(ts, (int, float)) and not isinstance(ts, bool)
    if not headline or not url_ok or not ts_ok:
        return None
    try:
        published = datetime.fromtimestamp(ts, tz=timezone.utc)
    except (OverflowError, OSError, ValueError):
        return None
    return NewsArticle(
        headline=str(headline),
        source=str(source) if source else "",
        url=str(url),
        published=published,
    )
