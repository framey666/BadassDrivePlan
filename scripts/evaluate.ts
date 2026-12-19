// Offline evaluation report. The oracle uses the hidden truth and lives here,
// outside src/, so the app and its models can never see it.
import { ROWS } from '../src/data';
import { fitBaseline } from '../src/model/baseline';
import { score, splitLatest } from '../src/model/evaluate';
import { TRUTH, generate, trueMean } from '../src/synth/generate';

const { train, test, testSeason } = splitLatest(ROWS);
const base = fitBaseline(train);

// Oracle: replay the generator's true mean for each test row.
const { drives } = generate();
const cum: Record<string, number> = {};
const oracleMu = new Map<object, number>();
for (const r of test) {
  const d = drives.find((x) => x.id === r.drive_id)!;
  const progress = (Date.parse(r.date) - Date.parse(`${r.season}-10-01`)) / 86_400_000 / 123;
  const wind = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].indexOf(r.wind_dir);
  oracleMu.set(r, trueMean(d, { wind, strength: r.wind_strength, rain: r.rain, temp: r.temp_c, rest: r.days_since_last_shot, cumShot: cum[r.drive_id] ?? 0, released: r.released, progress, beaters: r.beaters }));
  cum[r.drive_id] = (cum[r.drive_id] ?? 0) + r.birds_shot;
}
const oracle = { name: 'Oracle (true mean, not available to app)', predict: (x: object) => ({ mu: oracleMu.get(x)!, theta: TRUTH.dispersion_theta }) };

const fmt = (s: ReturnType<typeof score>) => `${s.model.padEnd(42)} log score ${s.logScore.toFixed(3)}  MAE ${s.mae.toFixed(1)}  80% coverage ${(100 * s.coverage80).toFixed(0)}%`;
console.log(`Test season ${testSeason}/${testSeason + 1 - 2000}: ${test.length} drive-days. Trained on ${train.length}.`);
console.log(`Baseline theta = ${base.theta.toFixed(2)} (true ${TRUTH.dispersion_theta})`);
console.log(fmt(score(base, test)));
console.log(fmt(score(oracle, test)));
const meanPred = test.reduce((a, r) => a + base.predict(r).mu, 0) / test.length;
const meanObs = test.reduce((a, r) => a + r.birds_flushed, 0) / test.length;
console.log(`Baseline mean prediction ${meanPred.toFixed(1)} vs observed ${meanObs.toFixed(1)} (bias ${(100 * (meanPred / meanObs - 1)).toFixed(0)}%)`);
