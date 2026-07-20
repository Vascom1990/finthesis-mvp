"""Stock-price provider.

Wraps `yfinance` behind a small, stable interface so the rest of the app depends
on these functions rather than the concrete library. This is the seam where an
alternative/additional provider would slot in (see the provider strategy in CLAUDE.md).
"""

from datetime import date
from typing import NamedTuple

import yfinance as yf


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

    quotes = yf.Search(query, max_results=limit).quotes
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
    """Return the most recent closing price, or None if the ticker is unknown."""
    history = yf.Ticker(ticker).history(period="1d")
    if history.empty:
        return None
    return float(history["Close"].iloc[-1])


def fetch_price_history(ticker: str, period: str) -> list[tuple[date, float]]:
    """Return (date, close) points for `period`, or an empty list if unknown."""
    history = yf.Ticker(ticker).history(period=period)
    if history.empty:
        return []
    return [(index.date(), float(close)) for index, close in history["Close"].items()]
