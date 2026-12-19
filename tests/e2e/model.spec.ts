import { expect, test } from '@playwright/test';

test('model tab shows baseline in use and its held-out scores', async ({ page }, info) => {
  await page.goto('/?today=2026-12-19');
  await page.getByRole('button', { name: 'Model' }).click();
  await expect(page.getByTestId('model-status')).toContainText('per-drive average');
  await expect(page.getByTestId('baseline-scores')).toContainText('Log score');
  await expect(page.getByTestId('baseline-drives').locator('tbody tr')).toHaveCount(10);
  for (const id of ['baseline-scores', 'baseline-drives']) {
    expect(await page.getByTestId(id).evaluate((t) => t.scrollWidth <= t.parentElement!.clientWidth), id).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.screenshot({ path: `demo/inc4-model-${info.project.name}.png`, fullPage: true });
});
