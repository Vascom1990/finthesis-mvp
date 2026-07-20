import logging
import os
from contextlib import asynccontextmanager
from datetime import date, datetime, timezone
from typing import Annotated

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy import Date, Float, String, UniqueConstraint, create_engine, select
from sqlalchemy.orm import (
    DeclarativeBase,
    Mapped,
    Session,
    mapped_column,
    sessionmaker,
)

import prices

logger = logging.getLogger(__name__)

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL")
if not DATABASE_URL:
    raise RuntimeError(
        "DATABASE_URL is not set. Copy backend/.env.example to backend/.env "
        "and set it (see CLAUDE.md)."
    )

# Comma-separated list of allowed frontend origins, e.g.
# "http://localhost:5173,https://app.example.com". Defaults to the local Vite dev server.
CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",")
    if origin.strip()
]

engine = create_engine(DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


class DailyPrice(Base):
    __tablename__ = "daily_prices"
    # One stored price per ticker per day; snapshots upsert instead of piling up rows.
    __table_args__ = (
        UniqueConstraint("ticker", "price_date", name="uq_ticker_price_date"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    ticker: Mapped[str] = mapped_column(String(16), index=True)
    price: Mapped[float] = mapped_column(Float)
    price_date: Mapped[date] = mapped_column(Date, index=True)


def get_db():
    """Provide a database session and always close it, even on errors."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


DbDep = Annotated[Session, Depends(get_db)]


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Create tables at startup rather than import time, so the module can be
    # imported (e.g. by tests) without a reachable database.
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(title="finthesis-mvp API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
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


@app.get("/api/price/{ticker}")
def get_price(ticker: str) -> PriceResponse:
    """Return the latest price for a ticker. Read-only (no persistence)."""
    symbol = prices.normalize_ticker(ticker)
    price = prices.fetch_latest_price(symbol)
    if price is None:
        raise HTTPException(status_code=404, detail=f"No data found for '{symbol}'.")
    return PriceResponse(ticker=symbol, price=price)


@app.post("/api/price/{ticker}/snapshot")
def snapshot_price(ticker: str, db: DbDep) -> SnapshotResponse:
    """Fetch the latest price and persist today's snapshot (idempotent per day)."""
    symbol = prices.normalize_ticker(ticker)
    price = prices.fetch_latest_price(symbol)
    if price is None:
        raise HTTPException(status_code=404, detail=f"No data found for '{symbol}'.")

    today = datetime.now(timezone.utc).date()
    row = db.execute(
        select(DailyPrice).where(
            DailyPrice.ticker == symbol, DailyPrice.price_date == today
        )
    ).scalar_one_or_none()
    if row is None:
        db.add(DailyPrice(ticker=symbol, price=price, price_date=today))
    else:
        row.price = price
    db.commit()

    return SnapshotResponse(
        ticker=symbol, price=price, price_date=today, status="Saved successfully to Neon!"
    )


@app.get("/api/history/{ticker}")
def get_history(
    ticker: str,
    period: Annotated[
        str,
        Query(description="yfinance period, e.g. 1mo, 3mo, 1y, ytd, max"),
    ] = "1mo",
) -> HistoryResponse:
    """Return the price history for a ticker as a list of {time, value} points.

    `time` is an ISO date string (YYYY-MM-DD) and `value` is the closing price,
    ready to feed straight into lightweight-charts.
    """
    symbol = prices.normalize_ticker(ticker)
    points = prices.fetch_price_history(symbol, period)
    if not points:
        raise HTTPException(
            status_code=404,
            detail=f"No data found for '{symbol}' (period '{period}').",
        )

    return HistoryResponse(
        ticker=symbol,
        period=period,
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
        matches = prices.search_symbols(q)
    except Exception:
        logger.exception("Symbol search failed for query %r", q)
        return []
    return [SymbolSuggestion(**match._asdict()) for match in matches]
