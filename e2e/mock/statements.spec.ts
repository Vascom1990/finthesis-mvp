import { test, expect } from '@playwright/test';
import { periodColumns, statementsTable, waitForPanelsLoaded } from '../helpers';

// Runs against E2E_MOCK_DATA=true. mock-data/secEdgar.ts's companyFactsFor() gives every
// concept two annual (10-K) periods (2022-12-31, 2023-12-31) and one quarterly (10-Q)
// period (2024-03-31), so — unlike e2e/live, where the toggle can only be proven to
// change *something* — the exact period columns can be pinned here.

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await waitForPanelsLoaded(page);
});

test('annual shows the two fixed 10-K periods, quarterly shows the one fixed 10-Q period', async ({
  page,
}) => {
  const annual = page.getByRole('button', { name: 'Annual', exact: true });
  const quarterly = page.getByRole('button', { name: 'Quarterly', exact: true });

  await expect(annual).toHaveAttribute('aria-pressed', 'true');
  expect(await periodColumns(page)).toEqual(['2023-12-31', '2022-12-31']);

  await quarterly.click();
  await expect(quarterly).toHaveAttribute('aria-pressed', 'true');
  expect(await periodColumns(page)).toEqual(['2024-03-31']);

  await annual.click();
  expect(await periodColumns(page)).toEqual(['2023-12-31', '2022-12-31']);
});

test('switching statement type swaps the line items', async ({ page }) => {
  const rowLabels = () => statementsTable(page).getByRole('cell').allInnerTexts();

  await expect(page.getByRole('table', { name: /Income statement/ })).toBeVisible();
  expect(await rowLabels()).toContain('Revenue');

  await page.getByRole('button', { name: 'Balance', exact: true }).click();
  await expect(page.getByRole('table', { name: /Balance/ })).toBeVisible();
  const balanceRows = await rowLabels();
  expect(balanceRows).toContain('Total Assets');
  expect(balanceRows).not.toContain('Revenue');

  await page.getByRole('button', { name: 'Cash Flow', exact: true }).click();
  await expect(page.getByRole('table', { name: /Cash Flow/ })).toBeVisible();
  expect(await rowLabels()).toContain('Operating Cash Flow');
});

test('the selected period survives switching statement type', async ({ page }) => {
  await page.getByRole('button', { name: 'Quarterly', exact: true }).click();
  await expect(page.getByRole('table', { name: /Quarterly/ })).toBeVisible();

  await page.getByRole('button', { name: 'Balance', exact: true }).click();

  await expect(page.getByRole('table', { name: 'Balance statement — Quarterly' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Quarterly', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
