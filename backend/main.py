import os
from typing import Annotated

import yfinance as yf
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy import Column, Float, Integer, String, create_engine
from sqlalchemy.orm import Session, declarative_base, sessionmaker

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
Base = declarative_base()


class DailyPrice(Base):
    __tablename__ = "daily_prices"
    id = Column(Integer, primary_key=True, index=True)
    ticker = Column(String, index=True)
    price = Column(Float)


Base.metadata.create_all(bind=engine)


def get_db():
    """Provide a database session and always close it, even on errors."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


DbDep = Annotated[Session, Depends(get_db)]

app = FastAPI(title="finthesis-mvp API")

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
    status: str


class HistoryPoint(BaseModel):
    time: str
    value: float


class HistoryResponse(BaseModel):
    ticker: str
    period: str
    history: list[HistoryPoint]


@app.get("/api/price/{ticker}")
def get_price(ticker: str, db: DbDep) -> PriceResponse:
    stock = yf.Ticker(ticker)
    history = stock.history(period="1d")

    if history.empty:
        raise HTTPException(status_code=404, detail=f"No data found for '{ticker}'.")

    current_price = float(history["Close"].iloc[-1])

    new_price = DailyPrice(ticker=ticker.upper(), price=current_price)
    db.add(new_price)
    db.commit()

    return PriceResponse(
        ticker=ticker.upper(),
        price=current_price,
        status="Saved successfully to Neon!",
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
    stock = yf.Ticker(ticker)
    history = stock.history(period=period)

    if history.empty:
        raise HTTPException(
            status_code=404,
            detail=f"No data found for '{ticker}' (period '{period}').",
        )

    points = [
        HistoryPoint(time=index.strftime("%Y-%m-%d"), value=float(close))
        for index, close in history["Close"].items()
    ]

    return HistoryResponse(ticker=ticker.upper(), period=period, history=points)
