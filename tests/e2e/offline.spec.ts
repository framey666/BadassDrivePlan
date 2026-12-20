import { expect, test } from '@playwright/test';

test('loads offline after first visit', async ({ page, context }, info) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Drive Planner' })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // ensure SW controls the page
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Drive Planner' })).toBeVisible();
  await expect(page.locator('#net')).toHaveText('Offline');
  await page.screenshot({ path: `demo/inc1-offline-${info.project.name}.png`, fullPage: true });
});

test('platform-specific install hint', async ({ page }, info) => {
  await page.goto('/');
  const hint = page.getByTestId('install-hint');
  if (info.project.name === 'iphone') await expect(hint).toContainText('delete your data');
  else await expect(hint).toContainText('Install recommended');
});

test('no third-party requests', async ({ page }) => {
  const foreign: string[] = [];
  page.on('request', (r) => { if (!r.url().startsWith('http://localhost:4173')) foreign.push(r.url()); });
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  expect(foreign).toEqual([]);
});
