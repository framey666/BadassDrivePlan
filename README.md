# Drive Planner (proof of concept)

Offline-first mobile web app for a Scottish pheasant shoot. Predicts birds flushed per drive with a range and recommends the day's drives. **Synthetic data only. Not a safety tool.** See `SPEC.md` for the agreed specification and its amendments.

## Run
```
npm install
npm run dev          # local development
npm run build && npm run preview   # production build on http://localhost:4173
```
Host `dist/` on any static HTTPS host. Install to the home screen on iPhone (Share → Add to Home Screen) so Safari does not evict data.

## Test
```
npm test                       # unit tests (Vitest)
npm run e2e                    # browser tests, Pixel 7 and iPhone 14 profiles (Chromium)
npm run evaluate               # held-out season scores, with oracle ceiling
npm run recovery -- 30         # diagnostic: does the model recover the truth with 30 seasons?
npx tsx scripts/bag-calibration.ts 20   # day-bag 80% range coverage over 20 synthetic shoots
npm run crosscheck             # ridge NB coefficients vs statsmodels (needs Python + statsmodels)
npm run vault-crosscheck       # vault records decrypt with Python hashlib + cryptography
npm run gen                    # regenerate synthetic data (seeded; committed output must not change)
```

## Checks still needed on real phones
Browser tests run in Chromium with phone profiles, not in Safari. Before a field trial, on one iPhone (Safari) and one Android phone (Chrome):

| Check | Pass if |
|---|---|
| Install to home screen, open with flight mode on | App loads and plans offline |
| Date field | Shows UK order (day/month/year) |
| Plan the day | Result within about 10 s; screen scrolls while it works |
| Vault unlock | Under about 3 s; note the time shown |
| Put app away while unlocked, reopen | Locked; app-switcher thumbnail shows no drive names |
| Leave a week, reopen (iPhone, installed) | Vault and inputs still present |

## Layout
`src/rules` legal days · `src/synth` synthetic generator and hidden truth · `src/model` baselines, ridge NB, evaluation, day effect · `src/plan` optimiser · `src/crypto` vault · `src/worker.ts` off-thread fitting and planning · `scripts/` offline evaluation and cross-checks.
