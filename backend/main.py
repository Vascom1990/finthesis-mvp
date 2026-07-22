import logging
import re
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
from enum import Enum
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ValidationError
from sqlalchemy.orm import Session

import sentiment
import store  # used below; importing also registers CachedPayload on Base.metadata
from config import settings
from db import Base, DbDep, engine
from providers import finnhub_client, normalize_ticker, sec_edgar, yfinance_client

logger = logging.getLogger(__name__)

# Statements change at most quarterly and each EDGAR companyfacts payload is large,
# so we serve the normalized result from the cache store and only refetch when the
# cached copy is older than this.
STATEMENTS_TTL = timedelta(hours=24)

# Filings appear more often than statements (e.g. 8-Ks land any day), so the cached
# list is refreshed more eagerly while still shielding EDGAR from per-request traffic.
FILINGS_TTL = timedelta(hours=6)
# Company news is time-sensitive but Finnhub's free tier is rate-limited, so cache each
# symbol's feed briefly rather than hitting the provider on every request.
NEWS_TTL = timedelta(minutes=30)
# Max news items returned per response (the newest N of the fetched window).
_NEWS_LIMIT = 20

# EDGAR accession numbers look like 0000320193-24-000081 (10-2-6 digits). Validating the
# shape rejects junk before it reaches the DB and keeps the sentiment cache key
# (f"sentiment:{accession}") within the store's payload_type column width.
_ACCESSION_RE = re.compile(r"\d{10}-\d{2}-\d{6}")

# Max filings returned per /api/filings response (after any form filter). The full recent
# block is cached; this caps what we hand the client so the payload stays bounded.
_FILINGS_LIMIT = 50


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
    """One candle. `value` mirrors `close` so line/area charts can plot a single series
    without knowing about OHLC."""

    time: str
    value: float
    open: float
    high: float
    low: float
    close: float
    volume: float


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
    accession: str  # EDGAR accession number (stable filing id, used to fetch sentiment)


class FilingsResponse(BaseModel):
    symbol: str
    cik: str
    filings: list[FilingItem]  # most-recent first


class SentimentResponse(BaseModel):
    symbol: str
    accession: str
    form: str
    score: float  # net polarity in [-1, 1]
    positive: int
    negative: int
    uncertainty: int
    total_words: int


class NewsItem(BaseModel):
    headline: str  # article title
    source: str  # publisher, e.g. "Reuters"
    url: str  # link to the original article
    datetime: str  # publication time, ISO 8601 UTC (e.g. "2024-08-02T12:00:00Z")


class NewsResponse(BaseModel):
    symbol: str
    news: list[NewsItem]  # newest-first; empty is a normal, non-error state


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
    """Return the price history for a ticker as a list of OHLC candles.

    `time` is an ISO date string (YYYY-MM-DD); `value` repeats `close` so a line or
    area chart can plot the series without unpacking the candle.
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
        history=[
            HistoryPoint(
                time=p.day.isoformat(),
                value=p.close,
                open=p.open,
                high=p.high,
                low=p.low,
                close=p.close,
                volume=p.volume,
            )
            for p in points
        ],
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


def _rehydrate(response_model: type[BaseModel], cached, payload_type: str):
    """Rebuild `response_model` from a cached payload, or None if the shape is stale.

    A cached row written before a field was added to the model (e.g. `accession`) would
    otherwise raise ValidationError and 500 the endpoint. We log and return None so the
    caller treats it as a miss and refetches, replacing the outdated payload.
    """
    try:
        return response_model(**cached.data)
    except ValidationError:
        logger.warning(
            "Discarding stale-schema cached payload (%s) for rebuild", payload_type
        )
        return None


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
    fresh_cache = cached is not None and _cache_is_fresh(cached.as_of, ttl)
    if fresh_cache:
        rehydrated = _rehydrate(response_model, cached, payload_type)
        if rehydrated is not None:
            return rehydrated
        # Cached payload predates a schema change (e.g. a field added since it was
        # written); fall through and refetch to replace it.

    data = fetch(cik)
    if data is None:
        # EDGAR was unreachable or returned nothing usable. Serve a stale cache if we
        # have a rehydratable one; otherwise report no data (best-effort, never a 500).
        if cached is not None:
            rehydrated = _rehydrate(response_model, cached, payload_type)
            if rehydrated is not None:
                return rehydrated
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


def _form_matches(form: str, wanted: set[str]) -> bool:
    """True if `form` is one of the `wanted` types, treating amendments as their base form.

    EDGAR appends "/A" to amendments (e.g. "10-K/A"); we match those under "10-K" so a
    filter on the report forms includes their amendments. `wanted` is upper-cased.
    """
    base = form.split("/", 1)[0].upper()
    return base in wanted or form.upper() in wanted


@app.get("/api/filings/{symbol}")
def get_filings(
    symbol: str,
    db: DbDep,
    forms: Annotated[
        str | None,
        Query(description="Comma-separated form types to keep, e.g. '10-K,10-Q,8-K'."),
    ] = None,
) -> FilingsResponse:
    """Return a US-listed symbol's recent SEC filings (form, filed date, document URL).

    The whole recent block is fetched from SEC EDGAR `submissions` and cached; this
    endpoint filters that cached set by `forms` (if given) and returns the most recent
    `_FILINGS_LIMIT`. `forms` filtering happens here (not in the cache) so one cached row
    serves every filter. Without `forms` the newest filings across all types are returned.
    US-listed only: a symbol absent from EDGAR yields a friendly 404 rather than an error.
    """
    full = _edgar_cached(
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
                FilingItem(
                    form=f.form,
                    filed_date=f.filed_date.isoformat(),
                    url=f.url,
                    accession=f.accession,
                )
                for f in filings
            ],
        ),
        response_model=FilingsResponse,
    )

    items = full.filings
    wanted = {f.strip().upper() for f in forms.split(",") if f.strip()} if forms else None
    if wanted:
        items = [item for item in items if _form_matches(item.form, wanted)]

    return FilingsResponse(symbol=full.symbol, cik=full.cik, filings=items[:_FILINGS_LIMIT])


@app.get("/api/news/{symbol}")
def get_news(symbol: str, db: DbDep) -> NewsResponse:
    """Return a symbol's recent company news (headline, source, url, datetime), newest-first.

    Cache-aside over the normalized store (`NEWS_TTL`); the newest `_NEWS_LIMIT` items are
    returned. Unlike the EDGAR endpoints, news is global (not US-only), so an unknown or
    quiet symbol is a normal empty result — `200 {news: []}`, never a 404. Best-effort: if the
    provider fails or is unconfigured we serve a stale cache when we have one, otherwise an
    empty feed — never a 500.
    """
    sym = normalize_ticker(symbol)

    cached = store.read_payload(db, sym, "news")
    if cached is not None and _cache_is_fresh(cached.as_of, NEWS_TTL):
        rehydrated = _rehydrate(NewsResponse, cached, "news")
        if rehydrated is not None:
            return rehydrated

    articles = finnhub_client.fetch_company_news(sym)
    if articles is None:
        # Provider unavailable/unconfigured. Serve a stale cache if we have a rehydratable
        # one; otherwise an empty feed (best-effort, never a 500). A failure (None) never
        # overwrites the cache — only a successful fetch does, so a blip can't wipe good news.
        if cached is not None:
            rehydrated = _rehydrate(NewsResponse, cached, "news")
            if rehydrated is not None:
                return rehydrated
        return NewsResponse(symbol=sym, news=[])

    response = NewsResponse(
        symbol=sym,
        news=[
            NewsItem(
                headline=a.headline,
                source=a.source,
                url=a.url,
                # Aware-UTC datetime → ISO 8601 with a "Z" suffix (e.g. 2024-08-02T12:00:00Z).
                datetime=a.published.isoformat().replace("+00:00", "Z"),
            )
            for a in articles[:_NEWS_LIMIT]
        ],
    )
    store.write_payload(
        db, symbol=sym, source="finnhub", payload_type="news", data=response.model_dump()
    )
    return response


def _resolve_filing(db: Session, sym: str, cik: str, accession: str) -> dict | None:
    """Return the cached/fetched filing dict for `accession`, or None if not found.

    Prefers the symbol's cached filings list (populated by /api/filings); on a miss it
    fetches fresh from EDGAR. Resolving the document URL server-side (rather than trusting
    a client-supplied URL) keeps the sentiment endpoint from fetching arbitrary hosts.
    """
    cached = store.read_payload(db, sym, "filings")
    if cached is not None:
        for filing in cached.data.get("filings", []):
            if filing.get("accession") == accession:
                return filing

    filings = sec_edgar.fetch_filings(cik)
    if filings:
        for filing in filings:
            if filing.accession == accession:
                return {
                    "form": filing.form,
                    "url": filing.url,
                    "accession": filing.accession,
                }
    return None


@app.get("/api/filings/{symbol}/sentiment/{accession}")
def get_filing_sentiment(symbol: str, accession: str, db: DbDep) -> SentimentResponse:
    """Return self-computed Loughran-McDonald sentiment for one filing.

    A filed document never changes, so a computed score is cached indefinitely (keyed per
    accession) and served on repeat requests. The frontend calls this per filing, which is
    what lets it fill in badges progressively (score the recent few, then the rest on demand).
    US-listed only, mirroring the other EDGAR endpoints.
    """
    sym = normalize_ticker(symbol)

    if not _ACCESSION_RE.fullmatch(accession):
        raise HTTPException(
            status_code=404, detail=f"'{accession}' is not a valid accession number."
        )

    cik = sec_edgar.lookup_cik(sym)
    if cik is None:
        raise HTTPException(
            status_code=404,
            detail=(
                f"SEC filings are available for US-listed symbols only; "
                f"'{sym}' was not found in SEC EDGAR."
            ),
        )

    payload_type = f"sentiment:{accession}"
    cached = store.read_payload(db, sym, payload_type)
    if cached is not None:
        return SentimentResponse(**cached.data)

    filing = _resolve_filing(db, sym, cik, accession)
    if filing is None:
        raise HTTPException(
            status_code=404, detail=f"Filing '{accession}' not found for '{sym}'."
        )

    # A document-less filing resolves to its index-folder URL (trailing slash). Scoring
    # that would score the directory listing, not the filing — refuse rather than cache a
    # meaningless score.
    if filing["url"].endswith("/"):
        raise HTTPException(
            status_code=404,
            detail=f"Filing '{accession}' has no scorable document.",
        )

    text = sec_edgar.fetch_filing_text(filing["url"])
    if text is None:
        raise HTTPException(
            status_code=502,
            detail=f"Could not retrieve filing text for '{accession}'.",
        )

    result = sentiment.score_text(text)
    response = SentimentResponse(
        symbol=sym, accession=accession, form=filing["form"], **result._asdict()
    )
    # Cached per accession with no TTL: a filed document is immutable, so its score never
    # changes. These rows accumulate one-per-(symbol, filing) and never expire — fine at
    # MVP volume; a retention/GC policy is a future concern (no cleanup exists yet).
    store.write_payload(
        db,
        symbol=sym,
        source="sec_edgar+lm",
        payload_type=payload_type,
        data=response.model_dump(),
    )
    return response
