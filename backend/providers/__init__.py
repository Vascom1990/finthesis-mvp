"""Data-provider clients.

Each external data source is isolated behind its own module here, so a broken or
rate-limited source degrades one feature rather than the whole app, and swapping a
provider stays a backend-only change (see financial-data-api-plan.md).

Currently implemented: `yfinance_client` (Yahoo, best-effort) and `sec_edgar` (SEC
EDGAR companyfacts — US financial statements). Other sources from the plan (Finnhub,
Twelve Data, CoinGecko, Marketaux) get their own module as the feature that needs them
is built; API keys are already wired in `config.py`.
"""


def normalize_ticker(ticker: str) -> str:
    """Canonical ticker form used for lookups and storage.

    Provider-neutral on purpose: every source normalizes input the same way, so this
    lives at the package level rather than inside any one provider's client.
    """
    return ticker.strip().upper()
