# Drive Planner — Specification v0.1 (draft for approval)

Offline-first mobile web app for a Scottish pheasant shoot. Given a date and a manually entered forecast, it predicts birds flushed per drive, with an 80% range, and recommends a drive order that hits a target bag with the least risk, giving reasons. **This is not a safety tool.** All data shipped with the app is **synthetic**.

## 1. Users and context
| Item | Decision |
|---|---|
| Primary user | Shoot captain, on the morning, in poor or no signal |
| Main screen | One screen, large text: drive order, then predictions with ranges, reasons one tap away |
| Forecast | Manual entry: wind direction (8 sectors), wind strength (calm/moderate/strong), temperature °C, rain (none/light/heavy). Target under 30 s. |
| Network | None needed after first load. No telemetry, no third-party calls. |
| Phones | iPhone and Android. Installing to the home screen is **required on iOS**, because Safari can evict storage after about 7 days unused. The app also requests persistent storage and nags if no backup has been exported for 14 days. |
| Hosting | Static HTTPS (e.g. GitHub Pages). The app holds no secrets and the data never leaves the phone. |

## 2. Data model
One row per drive per shoot day: `drive_id, date, start_time, wind_dir, wind_strength, temp_c, rain, cover_type, days_since_last_shot, beaters, released, birds_flushed, birds_shot, is_synthetic`.

`released` is per drive per season, and `cover_type` is one of kale, maize or woodland. Every synthetic row has `is_synthetic=true`, and the UI shows a persistent "SYNTHETIC DATA" banner while any synthetic rows are loaded.

## 3. Synthetic data (3 seasons)
There are 10 drives, 5 drives per day, and 20 legal shoot days per season (October–January), giving about 100 drive-days a season. Beaters number 8–20, and releases are 400–1,200 per drive. Fixed seed. The true parameters are stored in `synthetic/truth.json`.

| Hidden pattern | True effect |
|---|---|
| Wind | Each drive has a favoured sector: +20% when the wind is in it, −15% when opposite |
| Rest | Saturating effect, levelling off at about 21 days. Under 7 days costs about −25%. |
| Depletion | Stock is released minus cumulative shot. Flush is about −30% by late January. |
| Rain | Heavy −15%. Light has no effect. |
| Cover × season | Kale and maize better early, woodland better late |
| Beaters | Diminishing returns above about 12 |
| Temperature | No effect (decoy) |
| Time of day (amendment 1, 19 Dec 2026) | Kale and maize ×1.10 in the morning (drives 1–3); woodland ×1.15 in the afternoon (drives 4–5). Assumption, not established behaviour. Drive order within a day stays random. |
| Noise | Negative binomial overdispersion |
| Season 3 shift | Releases −10% |

## 4. Models and evaluation
| Item | Decision |
|---|---|
| Baselines | **Primary:** per-drive flush rate (Σ flushed ÷ Σ released over training rows) × this season's releases. **Also reported:** plain per-drive mean flush. Both use one NB dispersion fitted to their residuals for the range. (Changed after increment 4: the plain mean ignores releases, so it is a soft target.) |
| Candidate | Ridge-penalised negative binomial GLM (amendment 1 adds cover × afternoon terms), log link, `log(released)` as an offset-like covariate, fitted in the browser (IRLS) |
| Tuning | Ridge λ chosen by leave-one-season-out on seasons 1–2 only |
| Test set | Season 3 only, never used for tuning |
| Primary metric | Mean NB log score |
| Secondary metrics | MAE; coverage of the 80% interval |
| Pass rule | Judged against the **primary** baseline. Candidate log score better than baseline, **and** a bootstrap 95% CI for the difference (2,000 resamples by shoot day) excludes 0, **and** 80%-interval coverage inside the 95% binomial band for the test size (72–88% for 100 rows; amendment 2) |
| On fail | App shows "Model does not beat the baseline on the held-out season. Using baseline." and predicts with the primary baseline. |
| History features | Cumulative birds shot on a drive earlier in the same season is derived from earlier records (known on the morning). Test season scored one day ahead in date order. |
| Cross-check | A one-off Python script (statsmodels) must match the JS coefficients to within 1e-3 on the synthetic data |
| Recovery check | Report the fitted effects against `truth.json`. A non-zero temperature effect is reported as a failure of the model. |

## 5. Drive order
**Objective (amended):** choose the drives *and* assign them to morning (1–3) and afternoon (4–5) slots to maximise P(total shot ≥ target bag), using Monte Carlo draws from each drive's predictive distribution for its slot. Ties are broken by lower variance. If the model in use has no time-of-day term (the baseline), the app says order makes no measurable difference and shows the shoot's usual order.

**Hold back (amendment 3, optional, off by default):** the captain can set a confidence level (70/80/90%). The planner then picks the plan with the lowest expected flush whose P(bag ≥ target) still meets it, so the strongest drives are rested. Unused strong drives are marked "held back". If no plan meets the level, it falls back to the highest P and says so.

**Hard constraints (all editable):**
- drives available that day
- minimum rest of 7 days
- lunch after drive 3

**Reasons:** each placement gets the top two contributing factors, for example "wind favourable (SW)" or "rested 18 days".

## 6. Legal shooting days (verified 19 Dec 2026)
Source: Wildlife and Countryside Act 1981, s.2 (Scotland version) and Sch. 2, on legislation.gov.uk, revised to 19 Dec 2026.

| Rule | Verified position |
|---|---|
| Pheasant close season, Scotland | 2 Feb – 30 Sep (s.2(4)(ba)). Open season is **1 Oct – 1 Feb inclusive**. |
| Sunday / Christmas Day | The ban in s.2(3) applies only to birds in Sch. 2 Part IA (wildfowl, waders, woodcock, snipe). Pheasant is **not** in Part IA, so there is **no statutory ban** on shooting pheasant on Sundays or Christmas Day in Scotland. |
| Right or permission | Shooting is lawful only with a legal right or permission (s.2(1A)). Recorded in the app as a pre-season checkbox, not checked by the app. |
| Section 16AA licence | Applies to red grouse only (Part 1B). Not relevant to pheasant. |
| Variable risks | Special protection orders (s.2(6)) and any future amendments. The app shows the date the rules were last checked and warns when that is more than 12 months ago. |

App behaviour: dates outside 1 Oct – 1 Feb are blocked. Sundays and Christmas Day are legal, but the shoot can mark them as no-shoot days (on by default, because of local custom). Rules live in `rules.json` with source URL, the subsection cited and date checked. The synthetic data uses Monday–Saturday only.

## 7. Privacy and encryption
| Item | Decision |
|---|---|
| Encrypted | Drive names, grid references or coordinates, pegs, pen sites, free-text notes |
| Plain | Counts, weather and dates, keyed by drive code (D1–D10) |
| Crypto | WebCrypto AES-GCM-256 with a fresh 96-bit IV per record; key from PBKDF2-SHA-256 at 600k iterations, per-install salt |
| Key handling | In memory only. Wiped when the app locks or after 5 minutes idle. |
| Recovery | None, by design. Encrypted backup can be exported. |
| Threat model | Lost or stolen phone, shared device. Out of scope: forensic or targeted attackers, and a compromised browser. |

```mermaid
flowchart LR
  U[Captain] -->|manual forecast| UI[PWA UI]
  UI --> M[Model + optimiser<br/>in browser]
  UI -->|passphrase| K[Key in memory]
  K --> E[AES-GCM]
  E --> DB[(IndexedDB<br/>encrypted locations)]
  M --> DB2[(IndexedDB<br/>counts, weather)]
  subgraph Device trust boundary
    UI; M; K; E; DB; DB2
  end
```

## 8. Stack
Vite + TypeScript PWA with a service worker and IndexedDB. Tests use Vitest (units, statistics, crypto) and Playwright (mobile viewport, offline mode). Python is used only for the cross-check script.

## 9. Increments (each one ends with tests passing and a demo)
| # | Increment | Demo |
|---|---|---|
| 1 | Scaffold, PWA shell, offline load | App loads in airplane mode |
| 2 | Legal-day rules (`rules.json`, sourced) | Calendar shows legal and blocked days |
| 3 | Synthetic generator plus `truth.json` | Summary tables per season |
| 4 | Baseline and evaluation harness | Season 3 scores for the baseline |
| 5 | Ridge NB model, LOSO tuning, Python cross-check | Pass/fail verdict against the baseline, with CI |
| 6 | Drive-order optimiser plus reasons | Recommended order for a sample morning |
| 7 | Encryption and lock screen | Locations unreadable in IndexedDB |
| 8 | Captain's morning UI polish | Full flow on a phone viewport |

## 10. Out of scope (v1)
Forecast fetching, multi-user sync, real data import and accounts.

## 11. Amendments
| # | Date | Change | Reason |
|---|---|---|---|
| 1 | 19 Dec 2026 | Cover × time-of-day effect added to the synthetic truth, model and optimiser | A target-bag total does not depend on order; the user chose time of day as the factor that should set it. Effect fixed and committed before refitting. |
| 2 | 19 Dec 2026 | Coverage test changed from fixed 75–85% to the exact 95% binomial band for the test size (72–88% at n=100) | A calibrated model falls outside 75–85% about 17% of the time with 100 rows. Change does not alter the season-3 verdict (fails on CI). |
| 3 | 19 Dec 2026 | Optional hold-back mode | Maximising P(target) always uses the biggest drives and depletes them on easy days. User asked for discretionary hold-back. |

## 12. Proof-of-concept security decisions (19 Dec 2026)
| Decision | Status |
|---|---|
| Weak passphrases | Warn only (12-character minimum kept). Revisit before real use. |
| Drive names on plan when unlocked | Shown. |
| Backups | Local file only; no cloud storage. |
| Deferred to production | Argon2id or a stronger KDF, a strength gate, app-switcher snapshot hardening, release signing. |
| 4 | 20 Dec 2026 | Real maps (option C): offline OS OpenData map packs on the British National Grid. Built-in public sample area (Achray Forest) with fictional drive positions; the shoot's own pack is built with `scripts/make_map_pack.py`, imported encrypted, re-sealed with the vault key, and shown only while unlocked. Drives placed by tapping the map or typing a grid reference. | Online tiles would leak the shoot's area to tile servers and fail offline and in Claude's viewer. |
| 5 | 20 Dec 2026 | First-run walkthrough on the sample practice day (nine short steps, skippable, reopened by the ? button), tap-to-reveal plain-language explanations for the chance, likely range and hold-back, and clearer empty states (Locations says it is optional and what it is for). | A new captain meets a passphrase screen and statistical terms straight away. Tour copy avoids jargon; a unit test checks for it. |
