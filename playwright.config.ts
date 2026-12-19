import { defineConfig, devices } from '@playwright/test';

// Chromium only (pre-installed). iPhone profile emulates viewport and UA,
// not WebKit itself; real-Safari checks are a manual step per increment.
export default defineConfig({
  testDir: 'tests/e2e',
  use: { baseURL: 'http://localhost:4173', locale: 'en-GB', timezoneId: 'Europe/London', launchOptions: { executablePath: '/opt/pw-browsers/chromium' } },
  webServer: { command: 'npm run build && npm run preview', url: 'http://localhost:4173', reuseExistingServer: true, timeout: 60_000 },
  projects: [
    { name: 'android', use: { ...devices['Pixel 7'] } },
    { name: 'iphone', use: { ...devices['iPhone 14'], browserName: 'chromium', defaultBrowserType: 'chromium' } },
  ],
});
