"""Data-provider clients.

Each external data source is isolated behind its own module here, so a broken or
rate-limited source degrades one feature rather than the whole app, and swapping a
provider stays a backend-only change (see financial-data-api-plan.md).

Currently implemented: `yfinance_client` (Yahoo, best-effort). Other sources from the
plan (Finnhub, Twelve Data, CoinGecko, SEC EDGAR, Marketaux) get their own module as
the feature that needs them is built; API keys are already wired in `config.py`.
"""
