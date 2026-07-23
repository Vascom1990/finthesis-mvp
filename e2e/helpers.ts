import { expect, type Page } from '@playwright/test';

/** Every panel renders a `Loading …` paragraph while its request is in flight. */
export async function waitForPanelsLoaded(page: Page) {
  await expect(page.getByText(/^Loading /)).toHaveCount(0);
}

/** The ticker input, which doubles as the autocomplete combobox. */
export function tickerInput(page: Page) {
  return page.getByRole('combobox', { name: 'Ticker symbol' });
}

/**
 * Load a symbol through the UI the way a user would, then wait for the page to settle.
 * Typing opens the suggestion dropdown, so dismiss it before submitting — otherwise
 * Enter would select the highlighted suggestion instead of the typed text.
 */
export async function loadTicker(page: Page, symbol: string) {
  const input = tickerInput(page);
  await input.fill(symbol);
  await input.press('Escape');
  await page.getByRole('button', { name: 'Load' }).click();
  await waitForPanelsLoaded(page);
}

/** Symbols contain regex metacharacters (BRK.B, MSF=F), so escape before matching. */
export function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The statements table specifically — the page renders three tables (statements,
 * dividends, filings), so an unscoped table lookup is ambiguous. Only one statement
 * table exists at a time, whichever tab is active.
 */
export function statementsTable(page: Page) {
  return page.getByRole('table', { name: /statement — / });
}

/** Column headers of the statements table, minus the leading "Line item" column. */
export async function periodColumns(page: Page) {
  const headers = await statementsTable(page).getByRole('columnheader').allInnerTexts();
  return headers.slice(1);
}
