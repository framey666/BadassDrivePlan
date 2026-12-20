import { expect, test } from '@playwright/test';

// Embedded like an artifact viewer. (Without allow-same-origin, module scripts need CORS from the host,
// which a static preview server does not send; that case depends on the host.)
for (const sandbox of ['allow-scripts allow-same-origin']) {
  test(`works inside a sandboxed frame (${sandbox})`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setContent(`<iframe id="f" sandbox="${sandbox}" src="http://localhost:4173/?today=2027-01-09" style="width:390px;height:800px;border:0"></iframe>`);
    const f = page.frameLocator('#f');
    await expect(f.getByTestId('preview-note')).toBeVisible({ timeout: 15_000 });
    await expect(f.getByTestId('install-hint')).toHaveCount(0);
    await expect(f.getByTestId('bag-bar')).toBeVisible({ timeout: 60_000 });
    await f.getByRole('button', { name: 'Accuracy', exact: true }).click();
    await expect(f.getByTestId('model-status')).toContainText('baseline');
    await f.getByRole('button', { name: 'Locations', exact: true }).click();
    await expect(f.locator('main')).toContainText(/Protect drive locations|cannot store encrypted data/);
  });
}
