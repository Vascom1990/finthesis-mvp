"""yfinance (Yahoo) provider client.

Yahoo is accessed through the unofficial `yfinance` library and can fail without
notice, so every call here is **best-effort**: failures are logged and turned into a
safe empty result (`None` / `[]`), never raised. Callers stay simple and the app never
500s because Yahoo hiccupped.
"""

import logging
from datetime import date
from typing import NamedTuple

import yfinance as yf

logger = logging.getLogger(__name__)


class SymbolMatch(NamedTuple):
    symbol: str
    name: str
    exchange: str
    type: str


def normalize_ticker(ticker: str) -> str:
    """Canonical form used for lookups and storage."""
    return ticker.strip().upper()


def search_symbols(query: str, limit: int = 7) -> list[SymbolMatch]:
    """Return symbol suggestions for a free-text query (company name or partial ticker).

    Empty/blank queries return an empty list. Only quotes that carry a symbol are kept.
    """
    query = query.strip()
    if not query:
        return []

    try:
        quotes = yf.Search(query, max_results=limit).quotes
    except Exception:
        logger.exception("yfinance search failed for query %r", query)
        return []

    matches = []
    for quote in quotes:
        symbol = quote.get("symbol")
        if not symbol:
            continue
        matches.append(
            SymbolMatch(
                symbol=symbol,
                name=quote.get("shortname") or quote.get("longname") or "",
                exchange=quote.get("exchange") or "",
                type=quote.get("quoteType") or "",
            )
        )
    return matches


def fetch_latest_price(ticker: str) -> float | None:
    """Return the most recent closing price, or None if unknown/unavailable."""
    try:
        history = yf.Ticker(ticker).history(period="1d")
    except Exception:
        logger.exception("yfinance latest-price failed for %r", ticker)
        return None
    if history.empty:
        return None
    return float(history["Close"].iloc[-1])


def fetch_price_history(ticker: str, period: str) -> list[tuple[date, float]]:
    """Return (date, close) points for `period`, or an empty list if unknown/unavailable."""
    try:
        history = yf.Ticker(ticker).history(period=period)
    except Exception:
        logger.exception("yfinance history failed for %r (period %r)", ticker, period)
        return []
    if history.empty:
        return []
    return [(index.date(), float(close)) for index, close in history["Close"].items()]
