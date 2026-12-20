import { expect, test } from '@playwright/test';

test('model tab states the verdict and compares all three models', async ({ page }, info) => {
  await page.goto('/?today=2026-12-19');
  await page.getByRole('button', { name: 'Accuracy' }).click();
  await expect(page.getByTestId('model-status')).toContainText('does not beat the baseline', { timeout: 20_000 });
  await expect(page.getByTestId('model-status')).toContainText('95% CI of the difference includes zero');
  await expect(page.getByTestId('model-scores').locator('tbody tr')).toHaveCount(3);
  await expect(page.getByTestId('model-ci')).toContainText('2,000 resamples');
  for (const id of ['model-scores', 'model-effects']) {
    expect(await page.getByTestId(id).evaluate((t) => t.scrollWidth <= t.parentElement!.clientWidth), id).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await expect(page.getByTestId('decoy-warning')).toBeVisible();
  await page.screenshot({ path: `demo/inc5-model-${info.project.name}.png`, fullPage: true });
});
