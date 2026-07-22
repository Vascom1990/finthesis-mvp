"""yfinance (Yahoo) provider client.

Yahoo is accessed through the unofficial `yfinance` library and can fail without
notice, so every call here is **best-effort**: failures are logged and turned into a
safe empty result (`None` / `[]`), never raised. Callers stay simple and the app never
500s because Yahoo hiccupped.
"""

import logging
from datetime import date
from typing import NamedTuple

import pandas as pd
import yfinance as yf

logger = logging.getLogger(__name__)


class SymbolMatch(NamedTuple):
    symbol: str
    name: str
    exchange: str
    type: str


class PricePoint(NamedTuple):
    """One OHLC candle. `close` doubles as the single value a line/area chart plots."""

    day: date
    open: float
    high: float
    low: float
    close: float
    volume: float


class Overview(NamedTuple):
    name: str | None
    exchange: str | None
    sector: str | None
    currency: str | None
    price: float
    change: float | None
    change_percent: float | None
    day_low: float | None
    day_high: float | None


def _maybe_float(value) -> float | None:
    try:
        return float(value) if value is not None else None
    except (TypeError, ValueError):
        return None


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


# Maps the app's provider-neutral period tokens (see main.Period) to yfinance's
# vocabulary. yfinance has no 1-week token, so 1W uses its 5-trading-day range.
_YF_PERIOD = {
    "1D": "1d",
    "1W": "5d",
    "1M": "1mo",
    "6M": "6mo",
    "1Y": "1y",
    "YTD": "ytd",
    "MAX": "max",
}


def fetch_price_history(ticker: str, period: str) -> list[PricePoint]:
    """Return OHLC candles for `period`, or an empty list if unknown/unavailable.

    `period` is an app token (1D/1W/1M/6M/1Y/YTD/MAX); unknown tokens are passed through
    to yfinance unchanged so a raw yfinance period still works.

    Yahoo occasionally returns rows with gaps (a holiday half-session, a halted symbol).
    A candle needs all four OHLC legs to be drawable, so incomplete rows are dropped
    rather than passed on as zeros, which would render as a spike to the axis floor.
    """
    yf_period = _YF_PERIOD.get(period, period)
    try:
        history = yf.Ticker(ticker).history(period=yf_period)
    except Exception:
        logger.exception("yfinance history failed for %r (period %r)", ticker, yf_period)
        return []
    if history.empty:
        return []

    columns = ["Open", "High", "Low", "Close"]
    if any(column not in history for column in columns):
        logger.warning("yfinance history for %r lacks OHLC columns", ticker)
        return []

    candles = history.dropna(subset=columns)
    dates = pd.DatetimeIndex(candles.index).date
    return [
        PricePoint(
            day=day,
            open=float(row.Open),
            high=float(row.High),
            low=float(row.Low),
            close=float(row.Close),
            # Volume is absent for some instruments (indices, FX); 0 reads as "no data"
            # and simply renders no volume bar.
            volume=float(getattr(row, "Volume", 0.0) or 0.0),
        )
        for day, row in zip(dates, candles.itertuples())
    ]


def fetch_dividends(ticker: str) -> list[tuple[date, float]]:
    """Return (ex-date, amount) dividend events oldest-first, or [] if none/unavailable.

    An empty list is ambiguous on purpose: it covers both an unknown ticker and a valid
    company that simply pays no dividends. The caller treats "no dividends" as a normal
    (non-error) result rather than a 404. Best-effort like the rest of this module: any
    provider failure logs and degrades to an empty list.
    """
    try:
        dividends = yf.Ticker(ticker).dividends
    except Exception:
        logger.exception("yfinance dividends failed for %r", ticker)
        return []
    if dividends is None or dividends.empty:
        return []
    dates = pd.DatetimeIndex(dividends.index).date
    return list(zip(dates, (float(a) for a in dividends)))


def fetch_overview(ticker: str) -> Overview | None:
    """Return a normalized quote + profile for `ticker`, or None if unknown/unavailable.

    Best-effort: any provider failure logs and returns None (the caller turns that into
    a clean 404 rather than a 500).
    """
    try:
        info = yf.Ticker(ticker).info
    except Exception:
        logger.exception("yfinance overview failed for %r", ticker)
        return None

    if not info:
        return None

    price = _maybe_float(
        info.get("currentPrice")
        or info.get("regularMarketPrice")
        or info.get("previousClose")
    )
    if price is None:
        # No usable quote — treat as an unknown symbol.
        return None

    previous_close = _maybe_float(
        info.get("previousClose") or info.get("regularMarketPreviousClose")
    )
    change = change_percent = None
    if previous_close:
        change = price - previous_close
        change_percent = change / previous_close * 100

    return Overview(
        name=info.get("longName") or info.get("shortName"),
        exchange=info.get("fullExchangeName") or info.get("exchange"),
        sector=info.get("sector"),
        currency=info.get("currency"),
        price=price,
        change=change,
        change_percent=change_percent,
        day_low=_maybe_float(info.get("dayLow") or info.get("regularMarketDayLow")),
        day_high=_maybe_float(info.get("dayHigh") or info.get("regularMarketDayHigh")),
    )
