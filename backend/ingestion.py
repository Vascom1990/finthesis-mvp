"""Scheduled ingestion jobs — one per source.

Each job pulls the tracked-ticker set from its source, normalizes, and writes to the
cache store (see financial-data-api-plan.md: "one small scheduled job per source").
Per-ticker errors are logged and skipped so one bad symbol/source can't fail the batch.

Only the yfinance job exists today (the only implemented provider); more jobs are added
alongside their provider modules. The scheduler is created only when ingestion is enabled
(config.settings.ingest_enabled), so local dev / tests never hit providers on a timer.
"""

import logging

import store
from config import settings
from db import SessionLocal
from providers import normalize_ticker, yfinance_client

logger = logging.getLogger(__name__)


def ingest_yfinance_prices(tickers, session_factory=SessionLocal) -> tuple[int, int]:
    """Cache the latest yfinance price for each ticker. Returns (written, skipped).

    One ticker failing (no data or an unexpected error) is logged and skipped; the rest
    of the batch still runs.
    """
    written = skipped = 0
    for raw in tickers:
        symbol = normalize_ticker(raw)
        try:
            price = yfinance_client.fetch_latest_price(symbol)
            if price is None:
                logger.warning("ingest[yfinance]: no price for %s, skipping", symbol)
                skipped += 1
                continue
            db = session_factory()
            try:
                store.write_payload(
                    db,
                    symbol=symbol,
                    source="yfinance",
                    payload_type="price",
                    data={"price": price},
                )
            finally:
                db.close()
            written += 1
        except Exception:
            logger.exception("ingest[yfinance]: failed for %s", symbol)
            skipped += 1
    logger.info("ingest[yfinance]: wrote %d, skipped %d", written, skipped)
    return written, skipped


def create_scheduler():
    """Build a BackgroundScheduler with one job per implemented source.

    Returns a *started-elsewhere* scheduler (caller starts/shuts it down). APScheduler is
    imported lazily so importing this module (e.g. in tests) doesn't require it at import
    time for the job functions above.
    """
    from apscheduler.schedulers.background import BackgroundScheduler

    scheduler = BackgroundScheduler(daemon=True)
    scheduler.add_job(
        ingest_yfinance_prices,
        trigger="interval",
        minutes=settings.ingest_interval_minutes,
        args=[settings.tracked_tickers],
        id="yfinance-prices",
        replace_existing=True,
        coalesce=True,  # collapse missed runs into one
        max_instances=1,
    )
    return scheduler
