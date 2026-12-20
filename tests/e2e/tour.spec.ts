import { expect, test } from '@playwright/test'; // plain test: the tour must start by itself here

test('first run: the tour starts on a practice day, walks the screen, and is remembered', async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.goto('/?today=2027-01-09');
  const tour = page.getByTestId('tour');
  await expect(tour).toContainText('A practice day', { timeout: 30_000 });
  await expect(page.getByTestId('tour-count')).toHaveText('1 of 9');
  await expect(page.locator('[data-testid="plan-hero"].tour-hl')).toHaveCount(1);
  await page.screenshot({ path: `demo/tour-1-${info.project.name}.png` });

  await tour.getByRole('button', { name: 'Next' }).click();
  await expect(tour).toContainText('The answer');
  await tour.getByRole('button', { name: 'Next' }).click();
  await expect(tour).toContainText('The drives');
  await expect(page.locator('[data-testid="plan-order"].tour-hl')).toHaveCount(1, { timeout: 30_000 });
  await page.screenshot({ path: `demo/tour-3-${info.project.name}.png` });

  // The highlighted part is visible above the sheet, never hidden behind it.
  const box = async (sel: string) => page.locator(sel).first().boundingBox();
  const sheet = (await tour.boundingBox())!;
  const target = (await box('[data-testid="plan-order"]'))!;
  expect(target.y).toBeGreaterThanOrEqual(0);
  expect(target.y).toBeLessThan(sheet.y - 40);

  // Every button on the sheet is a comfortable tap target.
  for (const b of await tour.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await tour.getByRole('button', { name: 'Back' }).click();
  await expect(tour).toContainText('The answer');
  for (let i = 0; i < 7; i++) await tour.getByRole('button', { name: 'Next' }).click();
  await expect(tour).toContainText("That's it");
  await page.screenshot({ path: `demo/tour-9-${info.project.name}.png` });
  await tour.getByRole('button', { name: 'Done' }).click();
  await expect(tour).toHaveCount(0);

  // Remembered: not shown again; the ? button brings it back.
  await page.reload();
  await expect(page.getByTestId('bag-bar')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('tour')).toHaveCount(0);
  await page.getByTestId('tour-open').click();
  await expect(page.getByTestId('tour')).toContainText('A practice day');
});

test('skip and Escape both close it for good', async ({ page }) => {
  await page.goto('/?today=2027-01-09');
  await expect(page.getByTestId('tour')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.getByTestId('tour')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('bag-bar')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('tour')).toHaveCount(0);
  await page.getByTestId('tour-open').click();
  await expect(page.getByTestId('tour')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('tour')).toHaveCount(0);
});

test('on a no-shoot day the practice day moves to the next shooting day', async ({ page }) => {
  await page.goto('/?today=2027-01-10'); // a Sunday: not a shooting day by shoot custom
  await expect(page.getByTestId('tour')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('bag-bar')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('plan-hero')).toContainText('Mon 11 Jan 2027');
});

test('tap-to-reveal explanations', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('dp.tour.v1', 'done'); } catch { /* */ } });
  await page.goto('/?today=2027-01-09');
  await expect(page.getByTestId('bag-bar')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('help-answer')).toHaveCount(0);
  await page.getByTestId('help-btn-answer').click();
  await expect(page.getByTestId('help-answer')).toContainText('rough guide, not a promise');
  await page.getByTestId('help-btn-answer').click();
  await expect(page.getByTestId('help-answer')).toHaveCount(0);
  await page.getByTestId('help-btn-holdback').click();
  await expect(page.getByTestId('help-holdback')).toContainText('Rests your best drives');
  for (const id of ['help-btn-answer', 'help-btn-holdback']) expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('new-user empty state explains what Locations is for', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('dp.tour.v1', 'done'); } catch { /* */ } });
  await page.goto('/?today=2027-01-09#drives');
  const setup = page.getByTestId('vault-setup');
  await expect(setup).toContainText('Optional: you can plan the day without this');
  await expect(setup).toContainText('Tap each drive on the map');
  await expect(setup).toContainText('No recovery');
});
