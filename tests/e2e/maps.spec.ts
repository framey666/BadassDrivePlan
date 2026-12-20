import { expect, test } from '@playwright/test';

test('Today shows the day on the sample map, numbered in shooting order', async ({ page }, info) => {
  await page.goto('/?today=2027-01-09');
  await expect(page.getByTestId('bag-bar')).toBeVisible({ timeout: 30_000 });
  const map = page.getByTestId('map');
  await map.scrollIntoViewIfNeeded();
  await expect(map.locator('.pin:not(.dim)')).toHaveCount(5);
  await expect(map.locator('.pin.dim')).toHaveCount(5);
  await expect(map.locator('.leaflet-tile-loaded').first()).toBeVisible();
  await expect(map).toContainText('Contains OS data');
  await expect(page.getByTestId('map-note')).toContainText('fictional drive positions');
  await map.locator('.pin:not(.dim)').first().click();
  await expect(map.locator('.leaflet-popup')).toContainText(/About \d+ birds/);
  await page.getByTestId('map-card').screenshot({ path: `demo/map-today-${info.project.name}.png` });
});

test('place a drive by tapping, import an encrypted map pack, lock hides it', async ({ page }, info) => {
  test.setTimeout(120_000);
  await page.goto('/?today=2027-01-09#drives');
  const pass = 'correct horse battery staple';
  await page.getByLabel(/^Passphrase \(at least 12/).fill(pass);
  await page.getByLabel('Repeat passphrase').fill(pass);
  await page.getByRole('button', { name: 'Create vault' }).click();
  await expect(page.getByTestId('vault-unlocked')).toBeVisible({ timeout: 20_000 });

  // Import the shoot's own map (made by scripts/make_map_pack.py).
  await page.getByLabel('Map pack file (.dpmap)').setInputFiles('tests/fixtures/test-pack.dpmap');
  await page.getByLabel('Map pack passphrase').fill('wrong passphrase here');
  await page.getByRole('button', { name: 'Import map' }).click();
  await expect(page.getByTestId('vault-error')).toContainText('Wrong map pack passphrase', { timeout: 20_000 });
  await page.getByLabel('Map pack file (.dpmap)').setInputFiles('tests/fixtures/test-pack.dpmap');
  await page.getByLabel('Map pack passphrase').fill('test map passphrase');
  await page.getByRole('button', { name: 'Import map' }).click();
  await expect(page.getByTestId('vault-message')).toContainText('Map imported: Test pack: Achray', { timeout: 20_000 });
  await expect(page.getByTestId('map').locator('img.leaflet-tile-loaded').first()).toBeVisible({ timeout: 10_000 });
  expect(await page.getByTestId('map').locator('img.leaflet-tile-loaded').first().getAttribute('src')).toMatch(/^blob:/);

  // Place D3: tap "Set on map", then tap the middle of the map.
  await page.locator('details.locdrive', { hasText: 'D3' }).locator('summary').click();
  await page.getByRole('button', { name: 'Set on map' }).first().click();
  await expect(page.getByTestId('pick-note')).toContainText('Tap the map where D3 is');
  const map = page.getByTestId('map');
  await map.scrollIntoViewIfNeeded();
  await map.click({ position: { x: 160, y: 150 } });
  await expect(page.getByTestId('vault-message')).toContainText(/D3 placed at NN \d{4} \d{4}, encrypted/);
  await expect(page.getByTestId('pos-D3')).toContainText(/On map at NN 5\d{3} 0\d{3}/);
  await expect(map.locator('.pinlab', { hasText: 'D3' })).toHaveCount(1);
  await page.screenshot({ path: `demo/map-locations-${info.project.name}.png`, fullPage: true });

  // Today now uses the imported map and D3's stored position.
  await page.getByRole('button', { name: 'Today' }).click();
  await expect(page.getByTestId('map-note')).toContainText('Test pack: Achray', { timeout: 30_000 });

  // Locking drops the decrypted map: back to the public sample.
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect(page.getByTestId('map-note')).toContainText('Sample map');
});
