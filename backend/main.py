import logging
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from enum import Enum
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy.orm import Session

import store  # used below; importing also registers CachedPayload on Base.metadata
from config import settings
from db import Base, DbDep, engine
from providers import normalize_ticker, sec_edgar, yfinance_client

logger = logging.getLogger(__name__)

# Statements change at most quarterly and each EDGAR companyfacts payload is large,
# so we serve the normalized result from the cache store and only refetch when the
# cached copy is older than this.
STATEMENTS_TTL = timedelta(hours=24)

# Filings appear more often than statements (e.g. 8-Ks land any day), so the cached
# list is refreshed more eagerly while still shielding EDGAR from per-request traffic.
FILINGS_TTL = timedelta(hours=6)


class Period(str, Enum):
    """Chart ranges accepted by the history endpoint (provider-neutral tokens).

    The yfinance mapping lives in providers.yfinance_client.
    """

    ONE_DAY = "1D"
    ONE_WEEK = "1W"
    ONE_MONTH = "1M"
    SIX_MONTHS = "6M"
    ONE_YEAR = "1Y"
    YTD = "YTD"
    MAX = "MAX"


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Create tables at startup rather than import time, so the module can be
    # imported (e.g. by tests) without a reachable database.
    Base.metadata.create_all(bind=engine)

    scheduler = None
    if settings.ingest_enabled:
        from ingestion import create_scheduler

        scheduler = create_scheduler()
        scheduler.start()
        logger.info(
            "Ingestion scheduler started: %d ticker(s) every %d min",
            len(settings.tracked_tickers),
            settings.ingest_interval_minutes,
        )

    try:
        yield
    finally:
        if scheduler is not None:
            scheduler.shutdown(wait=False)


app = FastAPI(title="finthesis-mvp API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class PriceResponse(BaseModel):
    ticker: str
    price: float


class SnapshotResponse(BaseModel):
    ticker: str
    price: float
    price_date: date
    status: str


class HistoryPoint(BaseModel):
    time: str
    value: float


class HistoryResponse(BaseModel):
    ticker: str
    period: str
    history: list[HistoryPoint]


class SymbolSuggestion(BaseModel):
    symbol: str
    name: str
    exchange: str
    type: str


class OverviewResponse(BaseModel):
    symbol: str
    name: str | None
    exchange: str | None
    sector: str | None
    currency: str | None
    price: float
    change: float | None
    change_percent: float | None
    day_low: float | None
    day_high: float | None


class DividendEvent(BaseModel):
    ex_date: str  # ex-dividend date (ISO YYYY-MM-DD)
    amount: float  # cash amount per share, in the security's native currency


class DividendsResponse(BaseModel):
    symbol: str
    dividends: list[DividendEvent]  # oldest-first; empty if the company pays none


class StatementLineItem(BaseModel):
    label: str  # human-readable row label, e.g. "Net Income"
    concept: str  # the us-gaap concept it maps to, e.g. "NetIncomeLoss"
    unit: str  # e.g. "USD" or "USD/shares"
    values: dict[str, float]  # period end date (ISO) -> value


class StatementSection(BaseModel):
    periods: list[str]  # period end dates (ISO), most recent first — the table columns
    line_items: list[StatementLineItem]


class StatementTable(BaseModel):
    annual: StatementSection
    quarterly: StatementSection


class StatementsResponse(BaseModel):
    symbol: str
    cik: str
    income: StatementTable
    balance: StatementTable
    cash_flow: StatementTable


class FilingItem(BaseModel):
    form: str  # form type, e.g. "10-K", "10-Q", "8-K"
    filed_date: str  # filing date (ISO YYYY-MM-DD)
    url: str  # link to the primary document, or the filing index folder if absent


class FilingsResponse(BaseModel):
    symbol: str
    cik: str
    filings: list[FilingItem]  # most-recent first


@app.get("/api/price/{ticker}")
def get_price(ticker: str) -> PriceResponse:
    """Return the latest price for a ticker. Read-only (no persistence)."""
    symbol = normalize_ticker(ticker)
    price = yfinance_client.fetch_latest_price(symbol)
    if price is None:
        raise HTTPException(status_code=404, detail=f"No data found for '{symbol}'.")
    return PriceResponse(ticker=symbol, price=price)


@app.post("/api/price/{ticker}/snapshot")
def snapshot_price(ticker: str, db: DbDep) -> SnapshotResponse:
    """Fetch the latest price and cache it in the normalized store (upsert per symbol)."""
    symbol = normalize_ticker(ticker)
    price = yfinance_client.fetch_latest_price(symbol)
    if price is None:
        raise HTTPException(status_code=404, detail=f"No data found for '{symbol}'.")

    cached = store.write_payload(
        db,
        symbol=symbol,
        source="yfinance",
        payload_type="price",
        data={"price": price},
    )
    return SnapshotResponse(
        ticker=symbol,
        price=price,
        # Report the timestamp actually persisted, not a separately-computed one.
        price_date=cached.as_of.date(),
        status="Saved successfully to Neon!",
    )


@app.get("/api/history/{ticker}")
def get_history(
    ticker: str,
    period: Annotated[
        Period,
        Query(description="Chart range: 1D, 1W, 1M, 6M, 1Y, YTD, or MAX."),
    ] = Period.ONE_MONTH,
) -> HistoryResponse:
    """Return the price history for a ticker as a list of {time, value} points.

    `time` is an ISO date string (YYYY-MM-DD) and `value` is the closing price,
    ready to feed straight into lightweight-charts.
    """
    symbol = normalize_ticker(ticker)
    points = yfinance_client.fetch_price_history(symbol, period.value)
    if not points:
        raise HTTPException(
            status_code=404,
            detail=f"No data found for '{symbol}' (period '{period.value}').",
        )

    return HistoryResponse(
        ticker=symbol,
        period=period.value,
        history=[HistoryPoint(time=d.isoformat(), value=v) for d, v in points],
    )


@app.get("/api/search")
def search(
    q: Annotated[
        str,
        Query(description="Search text: a company name or partial ticker."),
    ] = "",
) -> list[SymbolSuggestion]:
    """Return ticker/company suggestions for autocomplete.

    Suggestions are best-effort: if the upstream provider is unavailable we log and
    return an empty list rather than failing the request, so typing stays responsive.
    """
    try:
        matches = yfinance_client.search_symbols(q)
    except Exception:
        logger.exception("Symbol search failed for query %r", q)
        return []
    return [SymbolSuggestion(**match._asdict()) for match in matches]


@app.get("/api/overview/{symbol}")
def get_overview(symbol: str) -> OverviewResponse:
    """Return a normalized quote + company profile for a symbol.

    Provider chain: Twelve Data would be tried first here once its client + key exist;
    for now yfinance serves the overview (global coverage, no key). An unknown symbol
    yields a clean 404, never a 500.
    """
    sym = normalize_ticker(symbol)
    overview = yfinance_client.fetch_overview(sym)
    if overview is None:
        raise HTTPException(status_code=404, detail=f"No data found for '{sym}'.")
    return OverviewResponse(symbol=sym, **overview._asdict())


@app.get("/api/dividends/{symbol}")
def get_dividends(symbol: str) -> DividendsResponse:
    """Return the dividend history for a symbol as (ex-date, amount) events, oldest-first.

    Read-only (no persistence), like the price/history/overview endpoints. An empty list
    is a valid, non-error result: a company that pays no dividends is indistinguishable
    upstream from an unknown symbol, so we return 200 with `dividends: []` and let the
    frontend show a "no dividends" message rather than a misleading 404.
    """
    sym = normalize_ticker(symbol)
    events = yfinance_client.fetch_dividends(sym)
    return DividendsResponse(
        symbol=sym,
        dividends=[
            DividendEvent(ex_date=d.isoformat(), amount=amount) for d, amount in events
        ],
    )


def _cache_is_fresh(as_of: datetime, ttl: timedelta) -> bool:
    """True if a cached payload stamped `as_of` is younger than `ttl`.

    Coerces naive timestamps (e.g. from SQLite) to UTC so the comparison never mixes
    aware and naive datetimes — the store always writes UTC.
    """
    if as_of.tzinfo is None:
        as_of = as_of.replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc) - as_of < ttl


def _edgar_cached(
    db: Session,
    symbol: str,
    *,
    payload_type: str,
    ttl: timedelta,
    label: str,
    no_data_detail: str,
    fetch,
    build,
    response_model: type[BaseModel],
):
    """Shared cache-aside flow for the EDGAR-backed endpoints (statements, filings).

    Resolves the CIK (a friendly 404 if the symbol isn't US-listed), serves a fresh cached
    payload when present, otherwise fetches via `fetch(cik)`, builds the response with
    `build(sym, cik, data)`, caches it, and returns it. If the fetch fails we serve a stale
    cache when we have one, else raise a 404 with `no_data_detail` (`{sym}` is substituted).

    `label` names the feature in the unsupported-symbol message ("Financial statements",
    "SEC filings"). `response_model` rehydrates cached JSON back into its Pydantic model.
    """
    sym = normalize_ticker(symbol)

    cik = sec_edgar.lookup_cik(sym)
    if cik is None:
        raise HTTPException(
            status_code=404,
            detail=(
                f"{label} are available for US-listed symbols only; "
                f"'{sym}' was not found in SEC EDGAR."
            ),
        )

    cached = store.read_payload(db, sym, payload_type)
    if cached is not None and _cache_is_fresh(cached.as_of, ttl):
        return response_model(**cached.data)

    data = fetch(cik)
    if data is None:
        # EDGAR was unreachable or returned nothing usable. Serve a stale cache if we
        # have one; otherwise report no data (best-effort, never a 500).
        if cached is not None:
            return response_model(**cached.data)
        raise HTTPException(status_code=404, detail=no_data_detail.format(sym=sym))

    response = build(sym, cik, data)
    # Cache-aside: this GET populates the cache on a miss. That means the endpoint isn't
    # write-free, so it must not be routed to a read-only replica (single engine today).
    store.write_payload(
        db,
        symbol=sym,
        source="sec_edgar",
        payload_type=payload_type,
        data=response.model_dump(),
    )
    return response


@app.get("/api/statements/{symbol}")
def get_statements(symbol: str, db: DbDep) -> StatementsResponse:
    """Return normalized income / balance / cash-flow statements for a US-listed symbol.

    Sourced from SEC EDGAR `companyfacts` (XBRL) and cached in the normalized store;
    a fresh cache is served directly, otherwise we refetch, normalize, and cache.
    US-listed only: a symbol absent from EDGAR yields a friendly 404 rather than an error.
    """
    return _edgar_cached(
        db,
        symbol,
        payload_type="statements",
        ttl=STATEMENTS_TTL,
        label="Financial statements",
        no_data_detail="No statement data available for '{sym}'.",
        fetch=sec_edgar.fetch_statements,
        build=lambda sym, cik, s: StatementsResponse(symbol=sym, cik=cik, **s._asdict()),
        response_model=StatementsResponse,
    )


@app.get("/api/filings/{symbol}")
def get_filings(symbol: str, db: DbDep) -> FilingsResponse:
    """Return a US-listed symbol's recent SEC filings (form, filed date, document URL).

    Sourced from SEC EDGAR `submissions` and cached in the normalized store; a fresh
    cache is served directly, otherwise we refetch, normalize, and cache. US-listed only:
    a symbol absent from EDGAR yields a friendly 404 rather than an error.
    """
    return _edgar_cached(
        db,
        symbol,
        payload_type="filings",
        ttl=FILINGS_TTL,
        label="SEC filings",
        no_data_detail="No filings available for '{sym}'.",
        fetch=sec_edgar.fetch_filings,
        build=lambda sym, cik, filings: FilingsResponse(
            symbol=sym,
            cik=cik,
            filings=[
                FilingItem(form=f.form, filed_date=f.filed_date.isoformat(), url=f.url)
                for f in filings
            ],
        ),
        response_model=FilingsResponse,
    )
