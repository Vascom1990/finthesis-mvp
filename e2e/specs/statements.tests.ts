import { test, expect } from '@playwright/test';
import { periodColumns, statementsTable, waitForPanelsLoaded } from '../helpers';

// Shared by e2e/mock/statements.spec.ts and e2e/live/statements.spec.ts — see
// e2e/README.md's "Shared spec files" section. The annual/quarterly toggle was once
// reported as broken. It was not — a stubbed backend was returning identical data for both
// periods, so the toggle had nothing visible to change. Comparing the two sets of columns
// is the only way to tell a working toggle from a broken one. Exact-value coverage (a
// specific set of periods) lives in src/features/statements/Statements.test.tsx instead —
// see e2e/README.md.
export function statementsTests() {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await waitForPanelsLoaded(page);
  });

  test('annual and quarterly show different reporting periods', async ({ page }) => {
    const annual = page.getByRole('button', { name: 'Annual', exact: true });
    const quarterly = page.getByRole('button', { name: 'Quarterly', exact: true });

    await expect(annual).toHaveAttribute('aria-pressed', 'true');
    const annualColumns = await periodColumns(page);
    expect(annualColumns.length).toBeGreaterThan(0);

    await quarterly.click();

    await expect(quarterly).toHaveAttribute('aria-pressed', 'true');
    await expect(annual).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('table', { name: /Quarterly/ })).toBeVisible();

    const quarterlyColumns = await periodColumns(page);
    expect(quarterlyColumns).not.toEqual(annualColumns);

    // Going back restores the original columns.
    await annual.click();
    expect(await periodColumns(page)).toEqual(annualColumns);
  });

  test('switching statement type swaps the line items', async ({ page }) => {
    const rowLabels = () => statementsTable(page).getByRole('cell').allInnerTexts();

    await expect(page.getByRole('table', { name: /Income statement/ })).toBeVisible();
    const incomeRows = await rowLabels();
    expect(incomeRows).toContain('Revenue');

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
}
