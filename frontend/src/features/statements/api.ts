import axios from 'axios';
import { API_URL } from '@/lib/http';

/** One row of a statement, keyed by period end date. Mirrors `main.StatementLineItem`. */
export interface StatementLineItem {
  label: string;
  /** the us-gaap concept it maps to, e.g. "NetIncomeLoss" */
  concept: string;
  /** e.g. "USD" or "USD/shares" — drives how the value is formatted */
  unit: string;
  /** period end date (ISO) -> value. A period may be missing for a given row. */
  values: Record<string, number | undefined>;
}

/** One statement at one cadence. `periods` is most-recent first — the table columns. */
export interface StatementSection {
  periods: string[];
  line_items: StatementLineItem[];
}

export interface StatementTable {
  annual: StatementSection;
  quarterly: StatementSection;
}

/** Mirrors `main.StatementsResponse` in the backend. */
export interface StatementsResponse {
  symbol: string;
  cik: string;
  income: StatementTable;
  balance: StatementTable;
  cash_flow: StatementTable;
}

/** Which statement is on screen — the keys of StatementsResponse that hold tables. */
export type StatementKind = 'income' | 'balance' | 'cash_flow';
export type PeriodType = keyof StatementTable;

/**
 * Fetches normalized financial statements for a symbol. Rejects with a 404 whose detail
 * explains that only US-listed symbols are supported.
 */
export async function getStatements(symbol: string): Promise<StatementsResponse> {
  const { data } = await axios.get<StatementsResponse>(`${API_URL}/api/statements/${symbol}`);
  return data;
}
