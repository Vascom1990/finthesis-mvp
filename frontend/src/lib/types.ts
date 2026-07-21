/**
 * Shapes returned by the backend API.
 *
 * These mirror the Pydantic response models in `backend/main.py` — when an endpoint's
 * model changes there, change it here too. Keeping them in one module means a backend
 * rename surfaces as a type error at every call site instead of a runtime `undefined`.
 */

/** Chart ranges accepted by the history endpoint. Mirrors `main.Period`. */
export const PERIODS = ['1D', '1W', '1M', '6M', '1Y', 'YTD', 'MAX'] as const;
export type Period = (typeof PERIODS)[number];

/** One point on the price chart. `time` is an ISO date, used as the x-axis category. */
export interface HistoryPoint {
  time: string;
  value: number;
}

/** An autocomplete match from the symbol-search endpoint. */
export interface SymbolSuggestion {
  symbol: string;
  name: string;
  exchange: string;
  type: string;
}

/** Quote + company profile for a symbol. Most fields are provider-dependent. */
export interface Overview {
  symbol: string;
  name: string | null;
  exchange: string | null;
  sector: string | null;
  currency: string | null;
  price: number;
  change: number | null;
  change_percent: number | null;
  day_low: number | null;
  day_high: number | null;
}

/** A single cash dividend. `ex_date` is an ISO date; `amount` is per share. */
export interface DividendEvent {
  ex_date: string;
  amount: number;
}

/** Dividend history for a symbol. `dividends` is oldest-first, and empty is normal. */
export interface DividendsResponse {
  symbol: string;
  dividends: DividendEvent[];
}

/** One row of a financial statement, keyed by period end date. */
export interface StatementLineItem {
  label: string;
  concept: string;
  /** e.g. "USD" or "USD/shares" — drives how the value is formatted. */
  unit: string;
  /** period end date (ISO) -> value. A period may be missing for a given row. */
  values: Record<string, number | undefined>;
}

/** One statement at one reporting cadence. `periods` is most-recent first (the columns). */
export interface StatementSection {
  periods: string[];
  line_items: StatementLineItem[];
}

export interface StatementTable {
  annual: StatementSection;
  quarterly: StatementSection;
}

export interface StatementsResponse {
  symbol: string;
  cik: string;
  income: StatementTable;
  balance: StatementTable;
  cash_flow: StatementTable;
}

/** Which statement is on screen — the keys of `StatementsResponse` that hold tables. */
export type StatementKind = 'income' | 'balance' | 'cash_flow';
export type PeriodType = keyof StatementTable;

/** A single SEC filing. `url` points at the primary document, or the index folder. */
export interface FilingItem {
  form: string;
  filed_date: string;
  url: string;
}

/** A symbol's recent filings, most-recent first. */
export interface FilingsResponse {
  symbol: string;
  cik: string;
  filings: FilingItem[];
}
