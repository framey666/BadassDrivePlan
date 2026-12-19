import { expect, test } from '@playwright/test';

test('legal-day calendar', async ({ page }, info) => {
  await page.goto('/?today=2026-12-19#calendar');
  await expect(page.getByRole('heading', { name: 'December 2026' })).toBeVisible();
  // No horizontal overflow: overflow makes mobile browsers zoom out and mis-tap.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);

  await page.getByRole('button', { name: /^25 December 2026/ }).click();
  await expect(page.getByTestId('day-detail')).toContainText('Christmas Day (legal in Scotland)');
  await page.screenshot({ path: `demo/inc2-december-${info.project.name}.png`, fullPage: true });

  // Turning off the Sunday custom makes Sundays shootable, and it persists.
  await expect(page.getByRole('button', { name: '20 December 2026: no-shoot day', exact: true })).toBeVisible();
  await page.getByLabel('No shooting on Sundays').uncheck();
  await expect(page.getByRole('button', { name: '20 December 2026: shooting day', exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Calendar' }).click();
  await expect(page.getByLabel('No shooting on Sundays')).not.toBeChecked();

  await page.getByRole('button', { name: 'Next month' }).click();
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page.getByRole('heading', { name: 'February 2027' })).toBeVisible();
  await expect(page.getByRole('button', { name: '1 February 2027: shooting day', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '2 February 2027: close season', exact: true }).click();
  await expect(page.getByTestId('day-detail')).toContainText('s.2(4)(ba)');
  await expect(page.getByRole('button', { name: 'Next month' })).toBeDisabled();
  await page.screenshot({ path: `demo/inc2-february-${info.project.name}.png`, fullPage: true });
});

test('stale rules warning', async ({ page }) => {
  await page.goto('/?today=2028-01-05#calendar');
  await expect(page.getByTestId('rules-age')).toContainText('Out of date');
});
