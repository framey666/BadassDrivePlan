import { expect, test } from '@playwright/test';

test('plan the day: constraints, verdict line and baseline order note', async ({ page }, info) => {
  await page.goto('/?today=2027-01-09');
  await expect(page.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-current', 'page');
  await page.getByLabel('Target bag').fill('150');
  await page.getByLabel('Wind from').selectOption('SW');
  await page.getByLabel('Temp °C').fill('4');
  await page.getByLabel('Rain').selectOption('light');
  await page.getByText('Drives: availability and rest days').click();
  await page.getByLabel('D3 days since last shot').fill('5');
  await page.getByRole('checkbox', { name: /D6/ }).uncheck();
  await page.getByRole('button', { name: 'Plan the day' }).click();

  await expect(page.getByTestId('plan-kpis')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('plan-model')).toContainText('Using baseline');
  await expect(page.getByTestId('order-note')).toContainText('no measurable difference');
  const order = page.getByTestId('plan-order').locator('li:not(.lunch)');
  await expect(order).toHaveCount(5);
  await expect(order.filter({ hasText: /^.?D3 ·/ })).toHaveCount(0);
  await expect(page.getByTestId('plan-excluded')).toContainText('D3: Rested 5 days (minimum 7)');
  await expect(page.getByTestId('plan-excluded')).toContainText('D6: Marked not available');
  await expect(page.getByTestId('p-target')).toHaveText(/^(\d{1,2}|>99|<1)%$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.screenshot({ path: `demo/inc6-plan-${info.project.name}.png`, fullPage: true });

  // Inputs survive a reload on the same day.
  await page.reload();
  await expect(page.getByLabel('Temp °C')).toHaveValue('4');
});

test('refuses to plan a no-shoot day', async ({ page }) => {
  await page.goto('/?today=2027-01-10'); // Sunday, no-shoot by default
  await expect(page.getByTestId('plan-blocked')).toContainText('not a shooting day');
});

test('demo flag shows time-of-day ordering, clearly bannered', async ({ page }, info) => {
  await page.goto('/?today=2027-01-09&demo=ridge');
  await expect(page.getByTestId('demo-banner')).toContainText('DEMO ONLY');
  await page.getByText('Drives: availability and rest days').click();
  const rests: Record<string, string> = { D1: '21', D2: '9', D3: '5', D4: '14', D5: '28', D6: '10', D7: '16', D8: '12', D9: '7', D10: '19' };
  for (const [d, v] of Object.entries(rests)) await page.getByLabel(`${d} days since last shot`).fill(v);
  await page.getByRole('button', { name: 'Plan the day' }).click();
  await expect(page.getByTestId('plan-model')).toContainText('do not rely on this order', { timeout: 30_000 });
  await expect(page.getByTestId('order-note')).toContainText('time of day');
  const items = page.getByTestId('plan-order').locator('li:not(.lunch)');
  await expect(items).toHaveCount(5);
  // With woodland better after lunch, afternoon slots should hold woodland drives.
  for (const i of [3, 4]) await expect(items.nth(i)).toContainText('woodland');
  await page.screenshot({ path: `demo/inc6-plan-demo-ridge-${info.project.name}.png`, fullPage: true });
});

test('hold back uses fewer birds on an easy day', async ({ page }, info) => {
  await page.goto('/?today=2027-01-09');
  await page.getByLabel('Target bag').fill('120');
  await page.getByLabel('Hold back best drives').selectOption('0.8');
  await page.getByRole('button', { name: 'Plan the day' }).click();
  await expect(page.getByTestId('holdback-note')).toContainText('at least 80%', { timeout: 30_000 });
  await expect(page.getByTestId('plan-excluded')).toContainText('Held back');
  await page.screenshot({ path: `demo/inc6-holdback-${info.project.name}.png`, fullPage: true });
});
