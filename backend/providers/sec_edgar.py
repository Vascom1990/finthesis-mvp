"""SEC EDGAR provider client.

SEC EDGAR is the authoritative, public-domain source for **US-listed** financial
statements, exposed as XBRL `companyfacts`. We normalize those facts into simple
statement tables (income / balance / cash-flow, annual + quarterly) so no vendor
JSON shape leaks past this layer.

Two SEC conventions we respect (see financial-data-api-plan.md):
- SEC asks every client to send a descriptive `User-Agent` (from
  `settings.sec_edgar_user_agent`) and to stay under ~10 req/s. We issue at most two
  small requests per symbol and cache the ticker→CIK map in memory.
- EDGAR is US-only. A symbol absent from the ticker→CIK map isn't an error — it's an
  *unsupported* (typically non-US) symbol; `lookup_cik` returns None and the caller
  turns that into a friendly message.

Like the other providers, network calls are **best-effort**: a transport/parse failure
logs and returns a safe empty result (`None`) rather than raising, so one flaky SEC call
degrades this feature instead of 500-ing the app.
"""

import logging
from datetime import date
from functools import lru_cache
from typing import NamedTuple

import requests
from bs4 import BeautifulSoup

from config import settings

logger = logging.getLogger(__name__)

# SEC endpoints. The ticker→CIK map lives on www.sec.gov; XBRL facts + submissions on
# data.sec.gov; filing documents are served from the www.sec.gov Archives.
_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json"
_COMPANYFACTS_URL = "https://data.sec.gov/api/xbrl/companyfacts/CIK{cik}.json"
_SUBMISSIONS_URL = "https://data.sec.gov/submissions/CIK{cik}.json"
_ARCHIVES_URL = "https://www.sec.gov/Archives/edgar/data/{cik}/{accession}/{document}"

# SEC blocks requests without a descriptive User-Agent. Prefer the configured one;
# fall back to a generic identifier so the feature still works in dev without config.
_DEFAULT_USER_AGENT = "finthesis-mvp (set SEC_EDGAR_USER_AGENT to your contact)"

_HTTP_TIMEOUT = 15  # seconds; companyfacts payloads are large but not slow.

# Cap on filing-document bytes we download before parsing. A 10-K primary document can be
# many MB; sentiment converges long before then, so we bound memory/latency per request.
_FILING_TEXT_MAX_BYTES = 5_000_000

# How many periods (columns) to keep per statement section, most-recent first.
_MAX_ANNUAL = 6
_MAX_QUARTERLY = 6

# How many recent filings to keep, most-recent first. We keep EDGAR's whole "recent"
# block (roughly the last year / ~1000 filings) so the endpoint can filter it server-side
# and still reliably surface the sparse report forms (10-K/10-Q/8-K) amid Form 4 noise;
# the API applies its own display cap. Deeper history than this block is issue #75.
_MAX_FILINGS = 1000


class Statements(NamedTuple):
    """Normalized statements for one company: three tables, each annual + quarterly.

    Each table is a plain JSON-serializable dict so it drops straight into the cache
    store and the API response:

        {"annual": <section>, "quarterly": <section>}

    where a *section* is ``{"periods": [iso_date, ...], "line_items": [line_item, ...]}``
    and a *line item* is ``{"label", "concept", "unit", "values": {iso_date: number}}``.
    """

    income: dict
    balance: dict
    cash_flow: dict


class Filing(NamedTuple):
    """One SEC filing, normalized to the essentials the frontend lists and links to."""

    form: str  # form type, e.g. "10-K", "10-Q", "8-K"
    filed_date: date  # date the filing was submitted to EDGAR
    url: str  # direct link to the primary document (or the filing index if absent)
    accession: str  # EDGAR accession number, e.g. "0000320193-24-000081" (stable filing id)


# --- Line-item specs -------------------------------------------------------------
#
# Each spec is (label, [candidate us-gaap concepts], unit). Companies tag the same
# economic line with different concepts over time, so we try candidates in order and
# use the first that yields data. `duration` items (income / cash-flow) span a period
# (start→end); `instant` items (balance sheet) are a point-in-time snapshot (end only).

_INCOME_ITEMS = (
    ("Revenue", ["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet"], "USD"),
    ("Cost of Revenue", ["CostOfRevenue", "CostOfGoodsAndServicesSold"], "USD"),
    ("Gross Profit", ["GrossProfit"], "USD"),
    ("R&D Expense", ["ResearchAndDevelopmentExpense"], "USD"),
    ("Operating Income", ["OperatingIncomeLoss"], "USD"),
    ("Income Tax", ["IncomeTaxExpenseBenefit"], "USD"),
    ("Net Income", ["NetIncomeLoss"], "USD"),
    ("EPS (Diluted)", ["EarningsPerShareDiluted"], "USD/shares"),
)

_BALANCE_ITEMS = (
    ("Total Assets", ["Assets"], "USD"),
    ("Current Assets", ["AssetsCurrent"], "USD"),
    ("Cash & Equivalents", ["CashAndCashEquivalentsAtCarryingValue"], "USD"),
    ("Total Liabilities", ["Liabilities"], "USD"),
    ("Current Liabilities", ["LiabilitiesCurrent"], "USD"),
    ("Stockholders' Equity", ["StockholdersEquity"], "USD"),
    ("Retained Earnings", ["RetainedEarningsAccumulatedDeficit"], "USD"),
)

_CASH_FLOW_ITEMS = (
    ("Operating Cash Flow", ["NetCashProvidedByUsedInOperatingActivities"], "USD"),
    ("Investing Cash Flow", ["NetCashProvidedByUsedInInvestingActivities"], "USD"),
    ("Financing Cash Flow", ["NetCashProvidedByUsedInFinancingActivities"], "USD"),
    ("Capital Expenditure", ["PaymentsToAcquirePropertyPlantAndEquipment"], "USD"),
    ("Dividends Paid", ["PaymentsOfDividendsCommonStock", "PaymentsOfDividends"], "USD"),
)


def _headers(accept: str = "application/json") -> dict[str, str]:
    """Request headers with SEC's required User-Agent and the given Accept type.

    Defaults to JSON (the XBRL/submissions endpoints); the filing-document fetch passes
    `text/html` since those responses are HTML, not JSON.
    """
    return {
        "User-Agent": settings.sec_edgar_user_agent or _DEFAULT_USER_AGENT,
        "Accept": accept,
    }


def _http_get_json(url: str) -> dict | None:
    """GET `url` and return parsed JSON, or None on any transport/parse failure."""
    try:
        response = requests.get(url, headers=_headers(), timeout=_HTTP_TIMEOUT)
        response.raise_for_status()
        return response.json()
    except Exception:
        logger.exception("SEC EDGAR request failed: %s", url)
        return None


class _TransientEmptyMap(Exception):
    """Internal: signals that the CIK map couldn't be loaded (don't cache the miss)."""


@lru_cache(maxsize=1)
def _ticker_cik_map() -> dict[str, str]:
    """Return {TICKER: zero-padded 10-digit CIK}, cached in-process after first load.

    Raises `_TransientEmptyMap` if SEC is unreachable so `lru_cache` never memoizes an
    empty map — a later call retries the fetch. `lookup_cik` turns that into a plain None.
    """
    raw = _http_get_json(_TICKERS_URL)
    if not raw:
        raise _TransientEmptyMap()
    mapping: dict[str, str] = {}
    for entry in raw.values():
        ticker = str(entry.get("ticker", "")).upper()
        cik = entry.get("cik_str")
        if ticker and cik is not None:
            mapping[ticker] = f"{int(cik):010d}"
    return mapping


def lookup_cik(symbol: str) -> str | None:
    """Return the 10-digit zero-padded CIK for `symbol`, or None if not US-listed.

    A None result means the symbol isn't in EDGAR (typically non-US) — a clean
    "unsupported" signal, distinct from a transport failure, which also yields None
    but is logged.
    """
    try:
        mapping = _ticker_cik_map()
    except _TransientEmptyMap:
        return None
    return mapping.get(symbol.strip().upper())


def fetch_statements(cik: str) -> Statements | None:
    """Fetch and normalize `companyfacts` for `cik`, or None if unavailable.

    Best-effort: a transport/parse failure logs and returns None. An empty
    result (no recognizable us-gaap facts) also returns None so the caller can
    report "no statement data" rather than an empty table.
    """
    facts = _http_get_json(_COMPANYFACTS_URL.format(cik=cik))
    if not facts:
        return None

    us_gaap = facts.get("facts", {}).get("us-gaap", {})
    if not us_gaap:
        return None

    income = _build_table(us_gaap, _INCOME_ITEMS, duration=True)
    balance = _build_table(us_gaap, _BALANCE_ITEMS, duration=False)
    cash_flow = _build_table(us_gaap, _CASH_FLOW_ITEMS, duration=True)

    # If nothing at all resolved (annual or quarterly, across every table), treat as no
    # data — e.g. a foreign filer that reports on 20-F/40-F rather than 10-K/10-Q.
    if not any(_has_any_data(table) for table in (income, balance, cash_flow)):
        return None

    return Statements(income=income, balance=balance, cash_flow=cash_flow)


def fetch_filings(cik: str) -> list[Filing] | None:
    """Fetch and normalize `cik`'s recent SEC filings, most-recent first, or None.

    Reads EDGAR's `submissions` payload, whose `filings.recent` block stores each field
    as a parallel array (form[i] pairs with filingDate[i], accessionNumber[i], ...). We
    zip those into `Filing` records and build a direct document URL per filing.

    Best-effort: a transport/parse failure logs and returns None. An empty or malformed
    `recent` block also returns None so the caller reports "no filings" rather than an
    empty list.
    """
    data = _http_get_json(_SUBMISSIONS_URL.format(cik=cik))
    if not data:
        return None

    recent = data.get("filings", {}).get("recent", {})
    forms = recent.get("form")
    dates = recent.get("filingDate")
    accessions = recent.get("accessionNumber")
    documents = recent.get("primaryDocument")
    if not forms or not dates or not accessions:
        return None

    # `primaryDocument` should be parallel to the rest, but tolerate it being short/missing
    # rather than raising — a filing with no primary doc still links to its index folder.
    documents = documents or []

    filings: list[Filing] = []
    for i, form in enumerate(forms):
        # The arrays are meant to be parallel, but a short array, an unparseable date, or a
        # null/non-string value in any required field must skip that row rather than raise —
        # best-effort per this module's contract (the endpoint must never 500 on bad data).
        try:
            filed_date = date.fromisoformat(dates[i])
            accession = accessions[i]
        except (ValueError, TypeError, IndexError):
            continue
        if not isinstance(form, str) or not isinstance(accession, str):
            continue
        document_raw = documents[i] if i < len(documents) else ""
        # A missing/null primary document links to the filing's index folder instead.
        document = document_raw if isinstance(document_raw, str) else ""
        filings.append(
            Filing(
                form=form,
                filed_date=filed_date,
                url=_filing_url(cik, accession, document),
                accession=accession,
            )
        )
        if len(filings) >= _MAX_FILINGS:
            break

    return filings or None


def _filing_url(cik: str, accession: str, document: str) -> str:
    """Build the public Archives URL for a filing's primary document.

    The Archives path uses the CIK without leading zeros and the accession number with its
    dashes stripped. When the primary document is unknown, we link to the filing's index
    folder (a trailing slash) so the user still lands on the filing.
    """
    cik_int = int(cik)  # cik is a zero-padded 10-digit string; the Archives path drops the padding
    folder = accession.replace("-", "")
    return _ARCHIVES_URL.format(cik=cik_int, accession=folder, document=document)


def fetch_filing_text(url: str) -> str | None:
    """Fetch a filing document at `url` and return its visible text, or None if unavailable.

    Downloads at most `_FILING_TEXT_MAX_BYTES` (10-K documents can be many MB) and strips
    HTML tags so callers get plain narrative text to score. Best-effort like the rest of
    this module: any transport/parse failure logs and returns None rather than raising.
    """
    try:
        with requests.get(
            url,
            headers=_headers(accept="text/html"),
            timeout=_HTTP_TIMEOUT,
            stream=True,
        ) as response:
            response.raise_for_status()
            data = bytearray()
            for chunk in response.iter_content(chunk_size=65536):
                data.extend(chunk)
                if len(data) >= _FILING_TEXT_MAX_BYTES:
                    break
            # SEC filing documents are UTF-8 but often omit a charset. requests defaults a
            # charset-less text/* response to ISO-8859-1, so only trust response.encoding
            # when the header actually declared a charset; otherwise decode as UTF-8.
            content_type = response.headers.get("content-type", "").lower()
            encoding = response.encoding if "charset=" in content_type else "utf-8"
            html = data.decode(encoding or "utf-8", errors="ignore")

        # Parse inside the try too: a parser failure must degrade to None, not raise
        # (best-effort contract), even though html.parser rarely throws.
        soup = BeautifulSoup(html, "html.parser")
        # Drop script/style so their contents don't leak into the scored word counts.
        for tag in soup(["script", "style"]):
            tag.decompose()
        text = soup.get_text(separator=" ")
    except Exception:
        logger.exception("SEC EDGAR filing-text request failed: %s", url)
        return None

    return text or None


# --- Normalization ---------------------------------------------------------------


def _build_table(us_gaap: dict, specs, *, duration: bool) -> dict:
    """Build a {"annual", "quarterly"} table from `specs` against the us-gaap facts."""
    annual_items, quarterly_items = [], []
    for label, concepts, unit in specs:
        annual, quarterly, resolved_unit = _resolve_line_item(us_gaap, concepts, unit, duration)
        if annual:
            annual_items.append(_line_item(label, concepts, resolved_unit, annual))
        if quarterly:
            quarterly_items.append(_line_item(label, concepts, resolved_unit, quarterly))
    return {
        "annual": _section(annual_items, _MAX_ANNUAL),
        "quarterly": _section(quarterly_items, _MAX_QUARTERLY),
    }


def _has_any_data(table: dict) -> bool:
    """True if a table has at least one line item in either the annual or quarterly section."""
    return bool(table["annual"]["line_items"] or table["quarterly"]["line_items"])


def _line_item(label: str, concepts, unit: str, values: dict[str, float]) -> dict:
    # `concept` records which candidate resolved, for traceability/debugging.
    return {"label": label, "concept": concepts[0], "unit": unit, "values": values}


def _section(line_items: list[dict], max_periods: int) -> dict:
    """Trim every line item to the union's most-recent `max_periods` columns.

    The column set is the union of all line items' period dates (line items don't all
    cover the same periods), sorted most-recent first and capped at `max_periods`.
    """
    all_periods = sorted(
        {p for item in line_items for p in item["values"]}, reverse=True
    )[:max_periods]
    kept = set(all_periods)
    trimmed = [
        {**item, "values": {p: v for p, v in item["values"].items() if p in kept}}
        for item in line_items
    ]
    # Drop line items left with no value inside the kept window.
    trimmed = [item for item in trimmed if item["values"]]
    return {"periods": all_periods, "line_items": trimmed}


def _resolve_line_item(us_gaap: dict, concepts, unit: str, duration: bool):
    """Return (annual, quarterly, unit) period→value maps for the first concept with data."""
    for concept in concepts:
        entries = us_gaap.get(concept, {}).get("units", {}).get(unit)
        if not entries:
            continue
        annual, quarterly = _periods_from_entries(entries, duration)
        if annual or quarterly:
            return annual, quarterly, unit
    return {}, {}, unit


def _periods_from_entries(entries, duration: bool):
    """Split raw XBRL fact entries into annual and quarterly period→value maps.

    Entries are consumed in `filed` order so that a later (possibly restated) filing
    overwrites an earlier value for the same period end. Classification:

    - duration facts (income / cash-flow): annual if the start→end span is ~a year and
      filed on a 10-K; quarterly if ~a quarter and filed on a 10-Q.
    - instant facts (balance sheet): 10-K → annual snapshot, 10-Q → quarterly snapshot.

    Q4 has no standalone 10-Q, so quarterly duration series show Q1–Q3 (a known EDGAR
    limitation, acceptable for the MVP).

    Only domestic forms (10-K / 10-Q) are recognized; foreign private issuers that report
    on 20-F / 40-F resolve to no periods here, so `fetch_statements` returns None and the
    caller reports "no statement data" for them. Also acceptable for the MVP.
    """
    annual: dict[str, float] = {}
    quarterly: dict[str, float] = {}
    for entry in sorted(entries, key=lambda e: e.get("filed", "")):
        end = entry.get("end")
        val = entry.get("val")
        form = entry.get("form", "")
        if end is None or val is None:
            continue

        if duration:
            start = entry.get("start")
            if not start:
                continue
            try:
                span = (date.fromisoformat(end) - date.fromisoformat(start)).days
            except ValueError:
                continue
            if span > 300 and form.startswith("10-K"):
                annual[end] = val
            elif 60 < span < 130 and form.startswith("10-Q"):
                quarterly[end] = val
        else:
            if form.startswith("10-K"):
                annual[end] = val
            elif form.startswith("10-Q"):
                quarterly[end] = val

    return annual, quarterly
