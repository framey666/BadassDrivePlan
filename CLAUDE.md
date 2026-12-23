# Drive Planner (BadassDrivePlan): notes for Claude Code and contributors

State as of 23 Dec 2026. Read `SPEC.md` for the agreed design and its amendments, and `README.md` for run, test and real-device checks. Where `SPEC.md` and the code disagree, the code and its tests are right (see "Known gaps").

## What this is
Offline-first mobile web app for a Scottish pheasant shoot (a private syndicate, hobbyists, not professionals). Main user: the shoot captain, on the morning, with poor signal. It forecasts birds flushed per drive with a range, and recommends the day's drives to maximise the chance of reaching a target bag. **All data is synthetic. It is not a safety tool.** Proof of concept.

## Commands
- `npm install`, `npm run dev`, `npm run build && npm run preview` (http://localhost:4173)
- `npm test`: unit tests (Vitest, 139 at last run)
- `npm run e2e`: browser tests (Playwright, Pixel 7 and iPhone 14 profiles, Chromium; 46 at last run). `playwright.config.ts` hard-codes `/opt/pw-browsers/chromium`, which exists only in the Claude cloud container. Elsewhere, remove `launchOptions.executablePath` and run `npx playwright install chromium`.
- `npm run evaluate`, `npm run recovery -- 30`, `npx tsx scripts/bag-calibration.ts 20`: model diagnostics
- `npm run crosscheck` (needs Python with statsmodels) and `npm run vault-crosscheck` (Python `cryptography`): cross-language checks
- `python3 scripts/make_map_pack.py ...`: builds map packs (see README, needs Pillow, and `cryptography` for `--encrypt`)
- `npm run gen`: regenerates the synthetic data. The committed output must not change.

## Rules that must not be broken
1. **The repo is public. Never commit real shoot data:** real map packs (`*.dpmap`, except `tests/fixtures/test-pack.dpmap`), vault backups, OS download zips, real grid references or names. `.gitignore` blocks the usual file names. Do not paste real locations into issues, PRs or screenshots.
2. **Strict CSP** (`index.html`): no inline scripts, handlers or `style=` attributes. Bar and pin positions are set from script (CSSOM). `blob:` images are allowed only for decrypted map tiles.
3. **Model code (`src/model/`) must never read the hidden truth** (`src/synth/generate.ts` values, `synthetic/truth.json`). A test enforces it. The oracle lives only in `scripts/evaluate.ts`.
4. **The test season is never used for tuning.** Lambda is tuned by leave-one-season-out on earlier seasons only.
5. **Changing an assumption in the synthetic truth:** write it into `SPEC.md` (amendments table) and `TRUTH`, commit, then refit and report. Never tune the data until the model passes.
6. **Sandboxed viewers** (Claude artifact frame): use `safeStorage`, keep the worker fallback, no service worker when embedded.
7. Do not open a pull request unless the user asks.

## Where things are
`src/rules` legal days (WCA 1981 s.2, checked 19 Dec 2026, `rules.json`) · `src/synth` seeded generator and hidden truth · `src/model` baselines, ridge negative binomial, evaluation, day effect · `src/plan` optimiser (P(bag ≥ target), hold-back) · `src/crypto` vault (AES-GCM, PBKDF2 600k) · `src/maps` grid references, map packs, Leaflet · `src/worker*.ts` off-thread fitting and planning · `src/tour.ts`, `src/help.ts` first-run walkthrough and explanations · `scripts/` diagnostics and cross-checks · `public/maps/demo` sample map (Achray Forest, OS OpenData, OGL).

## Decisions made with the user
Scotland. Released birds per drive included. Manual forecast entry (nothing leaves the device). Locations encrypted, no recovery. 10 drives, 5 a day, 20 days a season, 3 seasons. Vite + TypeScript, fitting in the browser. Drive order objective: target bag. Pass rule: log score better, bootstrap 95% CI (by shoot day) excludes zero, 80% coverage inside the exact binomial band. Primary baseline: per-drive rate × released (plain per-drive average also reported). Time of day is the factor that sets order. Hold-back of best drives is optional (off by default). Proof-of-concept security: weak passphrases warn only, names shown when unlocked, no cloud backups. Real maps: offline OS map packs, public sample built in, own map imported encrypted.

## Results so far (synthetic data)
Season-3 held-out: ridge model fails the pass rule (CI of the gain includes zero), so the app uses the baseline and says so. With 30 seasons it passes and recovers the true effects. Day-bag 80% ranges cover 82–84% of real days across 20 simulated shoots. Every hidden effect size (wind, rest, depletion, time of day, rain, beaters) is the author's assumption, not established fact.

## Next steps (not started unless noted)
1. Open a PR for branch `claude/first-run-tour` (pushed, no PR yet).
2. Specialist validation of assumptions: sensitivity run, then an assumptions register the specialist answers (ranges asked blind, structured elicitation).
3. Import real game books and let users define their own drives (not built; the app only uses the synthetic drive set).
4. Make minimum rest editable in the UI; consider per-drive favoured wind entered by the keeper instead of learned.
5. Real-device checks on Safari and Android (README checklist). Watch a captain use it cold.
6. Check calibration of the "chance of reaching target" figure itself (only the bag range is checked).
7. Production security: Argon2id, passphrase strength gate, app-switcher hardening, release signing. Host on static HTTPS (e.g. GitHub Pages).

## Known gaps
- `SPEC.md` lags the code: the redesign, worker, day-effect calibration, embedded mode, walkthrough details and map internals are in the code, tests and README only.
- Playwright config path (above).

## Artifact preview
A built copy runs as a Claude artifact (slug `d0e58ee0-b7b2-45a8-8764-d2853c3aa608`, https://claude.ai/artifact/So8v7Gb5i1EeQNTQQq54kX). Its sharing is currently public. To update: `npm run build`, then publish the changed files from `dist/` (omit `sw.js`), passing `shared_live: "public"` and the artifact title, and removing superseded hashed files. Viewer limits: no offline cache, no downloads, storage may not persist.
