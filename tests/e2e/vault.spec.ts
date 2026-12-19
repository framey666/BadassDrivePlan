import { expect, test, type Page } from '@playwright/test';

const PASS = 'correct horse battery staple';

async function rawIndexedDb(page: Page): Promise<string> {
  return page.evaluate(() => new Promise<string>((resolve, reject) => {
    const r = indexedDB.open('drive-planner-vault');
    r.onerror = () => reject(r.error);
    r.onsuccess = () => {
      const db = r.result, out: unknown[] = [];
      const tx = db.transaction(['meta', 'locations'], 'readonly');
      for (const s of ['meta', 'locations']) tx.objectStore(s).getAll().onsuccess = (e) => out.push((e.target as IDBRequest).result);
      tx.oncomplete = () => resolve(JSON.stringify(out));
    };
  }));
}

test('locations are encrypted at rest, lock and unlock, backup restores', async ({ page, browser }, info) => {
  test.setTimeout(90_000);
  await page.goto('/?today=2027-01-09#drives');
  await expect(page.getByTestId('vault-setup')).toBeVisible();

  await page.getByLabel(/^Passphrase \(at least 12/).fill('too short');
  await page.getByLabel('Repeat passphrase').fill('too short');
  await page.getByRole('button', { name: 'Create vault' }).click();
  await expect(page.getByTestId('vault-error')).toContainText('at least 12');

  await page.getByLabel(/^Passphrase \(at least 12/).fill(PASS);
  await page.getByLabel('Repeat passphrase').fill(PASS);
  await page.getByRole('button', { name: 'Create vault' }).click();
  await expect(page.getByTestId('vault-unlocked')).toBeVisible({ timeout: 20_000 });

  await page.locator('details.locdrive', { hasText: 'D8' }).locator('summary').click();
  const f = page.locator('form[data-loc="D8"]');
  await f.getByLabel('Drive name').fill('High Wood');
  await f.getByLabel('Grid reference or coordinates').fill('NN 123 456');
  await f.getByLabel('Notes').fill('Gate code 4471');
  await f.getByRole('button', { name: 'Save D8' }).click();
  await expect(page.getByTestId('vault-message')).toContainText('D8 saved, encrypted');
  await expect(page.getByTestId('backup-nag')).toContainText('No backup yet');

  // At rest: nothing readable in IndexedDB or localStorage.
  const raw = await rawIndexedDb(page);
  for (const s of ['High Wood', 'NN 123 456', '4471', PASS]) expect(raw).not.toContain(s);
  const ls = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  for (const s of ['High Wood', 'NN 123 456', PASS]) expect(ls).not.toContain(s);
  await page.screenshot({ path: `demo/inc7-unlocked-${info.project.name}.png`, fullPage: true });

  // Name appears on the Today plan while unlocked.
  await page.getByRole('button', { name: 'Today' }).click();
  await page.getByRole('button', { name: 'Plan the day' }).click();
  await expect(page.getByTestId('plan-kpis')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('body')).toContainText('D8 High Wood');

  // Putting the app away locks it and removes names from the page.
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect(page.locator('body')).not.toContainText('High Wood');
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); });

  // Export the encrypted backup while unlocked, then lock.
  await page.getByRole('button', { name: 'Drives' }).click();
  await page.getByLabel('Passphrase', { exact: true }).fill(PASS);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByTestId('unlock-time')).toContainText('Unlocked in', { timeout: 20_000 });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export encrypted backup' }).click()]);
  const backupPath = await dl.path();
  const fs = await import('node:fs');
  const backup = fs.readFileSync(backupPath!, 'utf8');
  await expect(page.getByTestId('backup-nag')).toHaveCount(0);
  expect(backup).not.toContain('High Wood');
  await page.getByRole('button', { name: 'Lock' }).click();
  await expect(page.getByTestId('vault-locked')).toBeVisible();

  // Wrong passphrase refused.
  await page.getByLabel('Passphrase', { exact: true }).fill('not the right passphrase');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByTestId('vault-error')).toContainText('Wrong passphrase', { timeout: 20_000 });
  await page.screenshot({ path: `demo/inc7-locked-${info.project.name}.png`, fullPage: true });

  // Restore on a fresh device.
  const ctx2 = await browser.newContext();
  const p2 = await ctx2.newPage();
  await p2.goto('/?today=2027-01-09#drives');
  await p2.getByLabel(/^Passphrase \(at least 12/).fill('another long passphrase');
  await p2.getByLabel('Repeat passphrase').fill('another long passphrase');
  await p2.getByRole('button', { name: 'Create vault' }).click();
  await expect(p2.getByTestId('vault-unlocked')).toBeVisible({ timeout: 20_000 });
  await p2.getByRole('button', { name: 'Lock' }).click();
  await p2.getByLabel('Backup file').setInputFiles(backupPath!);
  await p2.getByLabel('Backup passphrase').fill(PASS);
  await p2.getByRole('button', { name: 'Restore' }).click();
  await expect(p2.getByTestId('vault-message')).toContainText('Backup restored', { timeout: 20_000 });
  await p2.getByLabel('Passphrase', { exact: true }).fill(PASS);
  await p2.getByRole('button', { name: 'Unlock' }).click();
  await expect(p2.locator('details.locdrive', { hasText: 'High Wood' })).toBeVisible({ timeout: 20_000 });
  await ctx2.close();
});
