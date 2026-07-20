"""Stock-price provider.

Wraps `yfinance` behind a small, stable interface so the rest of the app depends
on these functions rather than the concrete library. This is the seam where an
alternative/additional provider would slot in (see the provider strategy in CLAUDE.md).
"""

from datetime import date

import yfinance as yf


def normalize_ticker(ticker: str) -> str:
    """Canonical form used for lookups and storage."""
    return ticker.strip().upper()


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
