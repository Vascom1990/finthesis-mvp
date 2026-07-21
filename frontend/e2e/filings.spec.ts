import { test, expect, type Page } from '@playwright/test';
import { waitForPanelsLoaded } from './helpers';

// Sentiment scoring is the one panel feature that keeps fetching *after* the page has
// settled: the filings arrive first, then each narrative filing is scored in its own
// request. jsdom can prove the reducer's states; only a browser proves the badges
// actually land in the table without the panel collapsing or erroring.

const filingsTable = (page: Page) =>
  page.getByRole('table', { name: 'Recent SEC filings' });

test.describe('filings sentiment', () => {
  test('the table carries a sentiment column and explains the score', async ({ page }) => {
    await page.goto('/');
    await waitForPanelsLoaded(page);

    await expect(
      filingsTable(page).getByRole('columnheader', { name: 'Sentiment' }),
    ).toBeVisible();
    await expect(page.getByText(/Loughran–McDonald score from −1/)).toBeVisible();
  });

  test('a narrative filing settles out of its loading state', async ({ page }) => {
    await page.goto('/');
    await waitForPanelsLoaded(page);

    // The first row's sentiment cell. Its final value depends on live SEC text, so assert
    // that scoring *resolves* — to a badge or to n/a — never on a particular score.
    const cell = filingsTable(page).getByRole('row').nth(1).getByRole('cell').nth(2);

    await expect(cell).not.toHaveText('…', { timeout: 30_000 });
    await expect(cell).toHaveText(/^(Positive|Negative|Neutral) -?\d+\.\d{2}$|^n\/a$|^—$/);
  });

  test('the panel survives scoring without falling into an error state', async ({ page }) => {
    await page.goto('/');
    await waitForPanelsLoaded(page);

    // A failed sentiment request must degrade a single cell, not the whole panel.
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'SEC filings' })).toBeVisible();
  });

  test('Score all offers the filings that are still unscored', async ({ page }) => {
    await page.goto('/');
    await waitForPanelsLoaded(page);

    // Only the most recent few are auto-scored, so with a full filings list the control
    // is present and names a positive count. It is not clicked here: doing so would fan
    // out a request per remaining filing to the live SEC.
    const scoreAll = page.getByRole('button', { name: /Score all \(\d+\)/ });
    await expect(scoreAll).toBeVisible({ timeout: 30_000 });
    await expect(scoreAll).toBeEnabled();
  });
});
