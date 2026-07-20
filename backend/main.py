import os
from fastapi import FastAPI, HTTPException, Query
import yfinance as yf
from dotenv import load_dotenv
from sqlalchemy import create_engine, Column, Integer, String, Float
from sqlalchemy.orm import declarative_base, sessionmaker

# CORS middleware import
from fastapi.middleware.cors import CORSMiddleware

load_dotenv()
DATABASE_URL = os.getenv("DATABASE_URL")

engine = create_engine(DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

class DailyPrice(Base):
    __tablename__ = "daily_prices"
    id = Column(Integer, primary_key=True, index=True)
    ticker = Column(String, index=True)
    price = Column(Float)

Base.metadata.create_all(bind=engine)

app = FastAPI()

# CORS configured right after the app is created
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Allow the frontend to receive the data
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.get("/api/price/{ticker}")
def get_price(ticker: str):
    stock = yf.Ticker(ticker)
    history = stock.history(period="1d")

    if history.empty:
        return {"error": "Stock not found"}

    current_price = float(history['Close'].iloc[-1])

    db = SessionLocal()
    new_price = DailyPrice(ticker=ticker.upper(), price=current_price)
    db.add(new_price)
    db.commit()
    db.close()

    return {
        "ticker": ticker.upper(),
        "price": current_price,
        "status": "Saved successfully to Neon!"
    }


@app.get("/api/history/{ticker}")
def get_history(
    ticker: str,
    period: str = Query("1mo", description="yfinance period, e.g. 1mo, 3mo, 1y, ytd, max"),
):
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
        {"time": index.strftime("%Y-%m-%d"), "value": float(close)}
        for index, close in history["Close"].items()
    ]

    return {"ticker": ticker.upper(), "period": period, "history": points}
