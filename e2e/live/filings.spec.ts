import { test, expect, type Page } from '@playwright/test';
import { waitForPanelsLoaded } from '../helpers';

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

  test('the form filter narrows filings to the selected report type', async ({ page }) => {
    // Filings.tsx's `forms` filter is server-side (a refetch, not a client-side slice — see
    // FORM_FILTERS), so it's the one control on this panel that a component test genuinely
    // cannot prove: jsdom can assert the prop changed, not that the backend actually
    // returned a narrower set for it.
    await page.goto('/');
    await waitForPanelsLoaded(page);

    const formFilter = page.getByRole('combobox', { name: 'Filter by form type' });

    await expect(formFilter).toHaveValue('');

    await formFilter.selectOption('10-K');
    await waitForPanelsLoaded(page);
    await expect(formFilter).toHaveValue('10-K');

    const rows = await filingsTable(page).getByRole('row').all();
    if (rows.length > 1) {
      const forms = await filingsTable(page)
        .getByRole('row')
        .locator('td:first-child')
        .allInnerTexts();
      for (const form of forms) expect(form).toBe('10-K');
    } else {
      // AAPL always has 10-Ks in its recent window, but guard the alternative rather than
      // asserting blind: an empty result must say so, not silently pass.
      await expect(page.getByText('No filings of this type in the recent window.')).toBeVisible();
    }

    await formFilter.selectOption('8-K');
    await waitForPanelsLoaded(page);
    await expect(formFilter).toHaveValue('8-K');

    const eightKForms = await filingsTable(page)
      .getByRole('row')
      .locator('td:first-child')
      .allInnerTexts();
    for (const form of eightKForms) expect(form).toBe('8-K');

    await formFilter.selectOption('');
    await waitForPanelsLoaded(page);
    await expect(formFilter).toHaveValue('');
  });
});
