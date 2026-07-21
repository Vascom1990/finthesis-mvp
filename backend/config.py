"""Central application configuration.

Every setting comes from environment variables (loaded from `backend/.env` in
development via python-dotenv). No secrets live in code — see `backend/.env.example`
for the full list. Import the ready-made `settings` instance:

    from config import settings
    settings.database_url
"""

import os
from dataclasses import dataclass

from dotenv import load_dotenv

load_dotenv()


def _split_csv(raw: str) -> tuple[str, ...]:
    return tuple(item.strip() for item in raw.split(",") if item.strip())


@dataclass(frozen=True)
class Settings:
    # Core.
    database_url: str
    # Tuple (not list) so the frozen instance is genuinely immutable.
    cors_origins: tuple[str, ...]

    # Provider credentials. All optional — a missing value simply means that
    # provider is not configured. yfinance (Yahoo) needs no credentials.
    finnhub_api_key: str | None
    twelvedata_api_key: str | None
    marketaux_api_key: str | None
    coingecko_api_key: str | None
    # SEC requires a descriptive User-Agent, e.g. "finthesis you@example.com".
    sec_edgar_user_agent: str | None

    # Scheduled ingestion. Off by default so local dev / tests don't hit providers
    # on a timer; enable in the deployment that should run the batch jobs.
    ingest_enabled: bool
    ingest_interval_minutes: int
    tracked_tickers: tuple[str, ...]


def _env_bool(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _env_int(name: str, default: int, *, minimum: int = 1) -> int:
    """Parse an int env var with a clear startup error rather than a raw ValueError.

    Unset/blank → default; non-numeric or below `minimum` → RuntimeError.
    """
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        value = int(raw)
    except ValueError:
        raise RuntimeError(f"{name} must be an integer (got {raw!r}).") from None
    if value < minimum:
        raise RuntimeError(f"{name} must be >= {minimum} (got {value}).")
    return value


def _load_settings() -> Settings:
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        raise RuntimeError(
            "DATABASE_URL is not set. Copy backend/.env.example to backend/.env "
            "and set it (see CLAUDE.md)."
        )
    return Settings(
        database_url=database_url,
        cors_origins=_split_csv(os.getenv("CORS_ORIGINS", "http://localhost:5173")),
        finnhub_api_key=os.getenv("FINNHUB_API_KEY") or None,
        twelvedata_api_key=os.getenv("TWELVEDATA_API_KEY") or None,
        marketaux_api_key=os.getenv("MARKETAUX_API_KEY") or None,
        coingecko_api_key=os.getenv("COINGECKO_API_KEY") or None,
        sec_edgar_user_agent=os.getenv("SEC_EDGAR_USER_AGENT") or None,
        ingest_enabled=_env_bool("INGEST_ENABLED", default=False),
        ingest_interval_minutes=_env_int("INGEST_INTERVAL_MINUTES", 60, minimum=1),
        tracked_tickers=_split_csv(os.getenv("TRACKED_TICKERS", "AAPL")),
    )


settings = _load_settings()
