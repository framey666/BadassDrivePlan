import { expect, test } from '@playwright/test';

test('tap targets are at least 44 px tall on every tab', async ({ page }) => {
  await page.goto('/?today=2027-01-09');
  for (const tab of ['Today', 'Locations', 'Calendar', 'Records', 'Accuracy']) {
    await page.getByRole('button', { name: tab, exact: true }).click();
    await page.waitForTimeout(200);
    const small = await page.evaluate(() => [...document.querySelectorAll('button, select, input:not([type=checkbox]), summary')]
      .filter((e) => (e as HTMLElement).offsetParent !== null)
      .map((e) => ({ t: (e.textContent || (e as HTMLInputElement).name || e.tagName).trim().slice(0, 30), h: Math.round(e.getBoundingClientRect().height) }))
      .filter((x) => x.h < 44));
    expect(small, `${tab}: ${JSON.stringify(small)}`).toEqual([]);
  }
});

test('plans offline: model worker is served from cache', async ({ page, context }) => {
  await page.goto('/?today=2027-01-09');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('bag-bar')).toBeVisible({ timeout: 60_000 });
});

test('UI stays responsive while planning at phone-like CPU speed', async ({ page }, info) => {
  test.setTimeout(120_000);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.goto('/?today=2027-01-09');
  await page.evaluate(() => {
    (window as unknown as { longest: number }).longest = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) (window as unknown as { longest: number }).longest = Math.max((window as unknown as { longest: number }).longest, e.duration); })
      .observe({ type: 'longtask', buffered: false });
  });
  const t0 = Date.now();
  await page.getByRole('button', { name: 'More beaters' }).click();
  await expect(page.getByTestId('bag-bar')).toBeVisible({ timeout: 110_000 });
  await expect(page.locator('.hero.updating')).toHaveCount(0, { timeout: 110_000 });
  const total = Date.now() - t0;
  const longest = await page.evaluate(() => (window as unknown as { longest: number }).longest);
  const timings = await page.getByTestId('timings').textContent();
  console.log(`[${info.project.name}] 4x CPU throttle: plan visible after ${(total / 1000).toFixed(1)} s; longest main-thread task ${Math.round(longest)} ms; ${timings}`);
  // Rendering big result pages costs some main-thread time; fitting must not.
  expect(longest).toBeLessThan(500);
});
