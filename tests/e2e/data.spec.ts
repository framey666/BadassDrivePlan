import { expect, test } from '@playwright/test';

test('synthetic banner always visible and data tables render', async ({ page }, info) => {
  await page.goto('/?today=2026-12-19');
  await expect(page.getByTestId('synthetic-banner')).toContainText('SYNTHETIC DATA');
  await page.getByRole('button', { name: 'Records' }).click();
  await expect(page.getByTestId('synthetic-banner')).toBeVisible();
  await expect(page.getByTestId('season-table').locator('tbody tr')).toHaveCount(3);
  await expect(page.getByTestId('drive-table').locator('tbody tr')).toHaveCount(10);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  for (const id of ['season-table', 'drive-table']) {
    const fits = await page.getByTestId(id).evaluate((t) => t.scrollWidth <= t.parentElement!.clientWidth);
    expect(fits, `${id} fits without sideways scroll`).toBe(true);
  }
  await page.screenshot({ path: `demo/inc3-data-${info.project.name}.png`, fullPage: true });
  await page.getByRole('button', { name: '2023/24' }).click();
  await expect(page.getByRole('heading', { name: 'Drives, 2023/24' })).toBeVisible();
});
