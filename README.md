# BadassDrivePlan: Drive Planner (proof of concept)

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

## Maps
The app shows drives on offline Ordnance Survey maps (OS VectorMap District raster, OS OpenData).
- **Sample map:** `public/maps/demo` is a public area (Achray Forest, Queen Elizabeth Forest Park) with fictional drive positions for the synthetic data.
- **Your own ground:** download the OS VectorMap District *GeoTIFF Full Colour* zip for your 100 km square from the OS Data Hub, then
  `python3 scripts/make_map_pack.py --zip vmdras_xx.zip --bbox E0 N0 E1 N1 --name "My shoot" --encrypt --out myshoot.dpmap`
  and import the file in **Locations → Your map**. It is re-encrypted with the vault passphrase and only decrypted while unlocked.
- Map data: Contains OS data © Crown copyright and database right 2026, used under the [Open Government Licence](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).

## Contributing
- The repo is public. **Never commit real shoot data:** real map packs (`.dpmap`), vault backups, OS downloads or real grid references. `.gitignore` blocks the usual file names; check `git status` before committing anyway.
- Run `npm test` and `npm run e2e` before opening a pull request.
- Code: MIT (see `LICENSE`). Map data: OS OpenData, Open Government Licence.

## Layout
`src/rules` legal days · `src/synth` synthetic generator and hidden truth · `src/model` baselines, ridge NB, evaluation, day effect · `src/plan` optimiser · `src/crypto` vault · `src/maps` grid references, map packs, Leaflet map · `src/worker.ts` off-thread fitting and planning · `scripts/` offline evaluation and cross-checks.
