import { expect, test } from '@playwright/test';

// Embedded like an artifact viewer. (Without allow-same-origin, module scripts need CORS from the host,
// which a static preview server does not send; that case depends on the host.)
for (const sandbox of ['allow-scripts allow-same-origin']) {
  test(`works inside a sandboxed frame (${sandbox})`, async ({ page }) => {
    await page.setContent(`<iframe id="f" sandbox="${sandbox}" src="http://localhost:4173/" style="width:390px;height:2400px;border:0"></iframe>`);
    const f = page.frameLocator('#f');
    await expect(f.getByTestId('preview-note')).toBeVisible({ timeout: 15_000 });
    await expect(f.getByTestId('install-hint')).toHaveCount(0);
    await f.getByRole('button', { name: 'Plan the day' }).click();
    await expect(f.getByTestId('plan-kpis')).toBeVisible({ timeout: 60_000 });
    await f.getByRole('button', { name: 'Model', exact: true }).click();
    await expect(f.getByTestId('model-status')).toContainText('baseline');
    await f.getByRole('button', { name: 'Drives', exact: true }).click();
    await expect(f.locator('main')).toContainText(/Protect drive locations|cannot store encrypted data/);
  });
}
