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
    )


settings = _load_settings()
