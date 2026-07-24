import { test, expect, type Page } from '@playwright/test';
import { waitForPanelsLoaded } from '../helpers';

// Shared by e2e/mock/filings.spec.ts and e2e/live/filings.spec.ts — see e2e/README.md's
// "Shared spec files" section. Sentiment scoring is the one panel feature that keeps
// fetching *after* the page has settled: the filings arrive first, then each narrative
// filing is scored in its own request. jsdom can prove the reducer's states; only a
// browser proves the badges actually land in the table without the panel collapsing or
// erroring. Exact-value coverage (a specific score/badge) lives in
// src/features/filings/Filings.test.tsx instead — see e2e/README.md.

const filingsTable = (page: Page) => page.getByRole('table', { name: 'Recent SEC filings' });

// `mock` is passed explicitly by each shim rather than read from process.env.E2E_MOCK_DATA
// here: that variable is set by playwright.config.ts's top-level code, which runs again in
// each worker process, and a worker's own process.argv doesn't necessarily contain the
// 'e2e/mock' substring the way the orchestrator process's argv (which starts the
// webServer) does — so it isn't reliable to read from inside a spec file.
export function filingsTests({ mock }: { mock: boolean }) {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForPanelsLoaded(page);
  });

  test('the table carries a sentiment column and explains the score', async ({ page }) => {
    await expect(
      filingsTable(page).getByRole('columnheader', { name: 'Sentiment' }),
    ).toBeVisible();
    await expect(page.getByText(/Loughran–McDonald score from −1/)).toBeVisible();
  });

  test('a filing settles out of its loading state without falling into an error state', async ({
    page,
  }) => {
    // The first row's sentiment cell. Its final value depends on the filing's text, so
    // assert that scoring *resolves* — to a badge, n/a, or — never on a particular score
    // (the mock fixture's deterministic "Positive 0.43" already matches this pattern, so
    // this is a strict generalization of what the mock suite used to pin exactly).
    const cell = filingsTable(page).getByRole('row').nth(1).getByRole('cell').nth(2);

    await expect(cell).not.toHaveText('…', { timeout: 30_000 });
    await expect(cell).toHaveText(/^(Positive|Negative|Neutral) -?\d+\.\d{2}$|^n\/a$|^—$/);

    // A failed sentiment request must degrade a single cell, not the whole panel.
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'SEC filings' })).toBeVisible();
  });

  test('Score all offers the filings that are still unscored', async ({ page }) => {
    // Not portable to the mock fixture: it needs more unscored filings than
    // useFilingSentiments.ts's AUTO_COUNT (5) auto-scores, but the mock fixture
    // deliberately stays at 2 filings (both auto-scored) — see e2e/README.md.
    test.skip(mock, "the mock fixture's 2 filings are both auto-scored, so this control never renders");

    // Only the most recent few are auto-scored, so with a full filings list the control is
    // present and names a positive count. It is not clicked here: doing so would fan out a
    // request per remaining filing to the live SEC.
    const scoreAll = page.getByRole('button', { name: /Score all \(\d+\)/ });
    await expect(scoreAll).toBeVisible({ timeout: 30_000 });
    await expect(scoreAll).toBeEnabled();
  });

  test('the form filter narrows to fewer rows and back', async ({ page }) => {
    // Filings.tsx's `forms` filter is server-side (a refetch, not a client-side slice), so
    // it's the one control on this panel that a component test genuinely cannot prove.
    const formFilter = page.getByRole('combobox', { name: 'Filter by form type' });
    await expect(formFilter).toHaveValue('');
    const originalRowCount = await filingsTable(page).getByRole('row').count();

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
      // Both AAPL and the mock fixture always have 10-Ks in their recent window, but guard
      // the alternative rather than asserting blind: an empty result must say so.
      await expect(page.getByText('No filings of this type in the recent window.')).toBeVisible();
    }

    await formFilter.selectOption('8-K');
    await waitForPanelsLoaded(page);
    await expect(formFilter).toHaveValue('8-K');

    await formFilter.selectOption('');
    await waitForPanelsLoaded(page);
    await expect(formFilter).toHaveValue('');
    expect(await filingsTable(page).getByRole('row').count()).toBe(originalRowCount);
  });
}
