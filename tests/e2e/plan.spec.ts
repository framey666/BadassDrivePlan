import { expect, test } from './base';

test('opens with a plan, controls re-plan, constraints shown on the drive list', async ({ page }, info) => {
  test.setTimeout(90_000);
  // Start from saved inputs where D3 was shot 6 days ago (the stepper is tested below).
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    const drives: Record<string, { available: boolean; rest: number }> = {};
    for (let i = 1; i <= 10; i++) drives[`D${i}`] = { available: true, rest: i === 3 ? 6 : 130 };
    localStorage.setItem('dp.plan.v1', JSON.stringify({ date: '2027-01-09', wind_dir: 'SW', wind_strength: 'moderate', temp_c: 6, rain: 'none', beaters: 14, target: 150, holdBack: 0, drives }));
  });
  await page.goto('/?today=2027-01-09');
  await expect(page.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-current', 'page');
  // Plans on open, no button press needed.
  await expect(page.getByTestId('bag-bar')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('plan-model')).toContainText("each drive's average");
  await expect(page.getByTestId('order-note')).toContainText('no measurable difference');

  await page.getByRole('button', { name: 'Wind from NE' }).click();
  await expect(page.getByRole('button', { name: 'Wind from NE' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('group', { name: 'Rain' }).getByRole('button', { name: 'Light' }).click();
  await page.getByRole('button', { name: 'Less temperature' }).click();
  await page.getByRole('button', { name: 'Less temperature' }).click();
  await expect(page.locator('#in-temp_c')).toHaveValue('4');

  // D3 rested only 5 days, D6 switched off.
  await page.getByRole('button', { name: 'D3 fewer rest days' }).click();
  await expect(page.getByTestId('rest-D3')).toHaveText('5 d');
  await page.getByRole('checkbox', { name: 'D6 available' }).uncheck();
  const list = page.getByTestId('drives-today');
  await expect(list.locator('li', { hasText: 'D3' })).toContainText('Resting: needs 7 days', { timeout: 30_000 });
  await expect(list.locator('li', { hasText: 'D6' })).toContainText('Not available');
  const order = page.getByTestId('plan-order').locator('li:not(.lunch)');
  await expect(order).toHaveCount(5);
  await expect(order.filter({ hasText: /\bD3\b/ })).toHaveCount(0);
  await expect(page.getByTestId('p-target')).toHaveText(/^(\d{1,2}|>99|<1)%$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.screenshot({ path: `demo/redesign-plan-${info.project.name}.png`, fullPage: true });

  // Inputs survive a reload on the same day.
  await page.reload();
  await expect(page.locator('#in-temp_c')).toHaveValue('4');
  await expect(page.getByTestId('rest-D3')).toHaveText('5 d');
});

test('a no-shoot day offers the next shooting day', async ({ page }) => {
  await page.goto('/?today=2027-01-10'); // Sunday, no-shoot by default
  await expect(page.getByTestId('plan-blocked')).toContainText('Not a shooting day');
  // The reason must read as a sentence, not a one-word-per-line column.
  const reason = (await page.getByTestId('blocked-reason').boundingBox())!;
  expect(reason.height).toBeLessThan(120);
  await page.getByRole('button', { name: /Plan Mon 11 Jan 2027 instead/ }).click();
  await expect(page.getByTestId('bag-bar')).toBeVisible({ timeout: 30_000 });
});

test('demo flag shows time-of-day ordering, clearly bannered', async ({ page }, info) => {
  await page.goto('/?today=2027-01-09&demo=ridge');
  await expect(page.getByTestId('demo-banner')).toContainText('DEMO ONLY');
  await expect(page.getByTestId('plan-model')).toContainText('Do not rely on this order', { timeout: 30_000 });
  await expect(page.getByTestId('order-note')).toContainText('flushes best');
  const items = page.getByTestId('plan-order').locator('li:not(.lunch)');
  await expect(items).toHaveCount(5);
  for (const i of [3, 4]) await expect(items.nth(i).locator('.cover-woodland')).toHaveCount(1);
  await page.screenshot({ path: `demo/redesign-demo-ridge-${info.project.name}.png`, fullPage: true });
});

test('hold back uses fewer birds on an easy day', async ({ page }) => {
  await page.goto('/?today=2027-01-09');
  await expect(page.getByTestId('bag-bar')).toBeVisible({ timeout: 30_000 });
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Less target bag' }).click();
  await expect(page.locator('#in-target')).toHaveValue('120');
  await page.getByRole('group', { name: 'Hold back best drives' }).getByRole('button', { name: '80%' }).click();
  await expect(page.getByTestId('holdback-note')).toContainText('at least 80%', { timeout: 30_000 });
  await expect(page.getByTestId('drives-today')).toContainText('Saved for another day');
});
