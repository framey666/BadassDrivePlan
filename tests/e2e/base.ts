import { test as base } from '@playwright/test';

/** Existing specs start with the first-run tour already seen, so it never covers the controls under test. */
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.addInitScript(() => { try { localStorage.setItem('dp.tour.v1', 'done'); } catch { /* storage denied */ } });
    await use(context);
  },
});
export { expect } from '@playwright/test';
