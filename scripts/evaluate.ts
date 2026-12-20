// Offline evaluation report. The oracle uses the hidden truth and lives here,
// outside src/, so the app and its models can never see it.
import { ROWS } from '../src/data';
import { runPipeline } from '../src/model/pipeline';
import { score, splitLatest } from '../src/model/evaluate';
import { TRUTH, generate, trueMean } from '../src/synth/generate';

const { train, test, testSeason } = splitLatest(ROWS);
const pipe = runPipeline(ROWS);

// Oracle: replay the generator's true mean for each test row.
const { drives } = generate();
const cum: Record<string, number> = {};
const oracleMu = new Map<object, number>();
for (const r of test) {
  const d = drives.find((x) => x.id === r.drive_id)!;
  const progress = (Date.parse(r.date) - Date.parse(`${r.season}-10-01`)) / 86_400_000 / 123;
  const wind = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].indexOf(r.wind_dir);
  oracleMu.set(r, trueMean(d, { wind, strength: r.wind_strength, rain: r.rain, temp: r.temp_c, rest: r.days_since_last_shot, cumShot: cum[r.drive_id] ?? 0, released: r.released, progress, beaters: r.beaters, afternoon: r.start_time >= '12:00' }));
  cum[r.drive_id] = (cum[r.drive_id] ?? 0) + r.birds_shot;
}
const oracle = { name: 'Oracle (true mean, not available to app)', predict: (x: object) => ({ mu: oracleMu.get(x)!, theta: TRUTH.dispersion_theta }) };

const fmt = (s: ReturnType<typeof score>) => `${s.model.padEnd(42)} log score ${s.logScore.toFixed(3)}  MAE ${s.mae.toFixed(1)}  80% coverage ${(100 * s.coverage80).toFixed(0)}%`;
console.log(`Test season ${testSeason}/${testSeason + 1 - 2000}: ${test.length} drive-days. Trained on ${train.length}.`);
for (const s of [pipe.plain, pipe.rate, pipe.ridge]) console.log(fmt(s));
console.log(fmt(score(oracle, test)));
console.log(`Ridge − rate baseline: ${pipe.boot.meanDiff.toFixed(3)}, 95% CI [${pipe.boot.lo.toFixed(3)}, ${pipe.boot.hi.toFixed(3)}]; lambda ${pipe.tuning.lambda}`);
console.log(`Verdict: ${pipe.verdict.pass ? 'PASS' : 'FAIL'} - ${pipe.verdict.reasons.join('; ')}`);
const f = pipe.fit;
console.log(`Estimated vs true: heavy rain ${f.effect('rain_heavy').toFixed(3)} (0.850), temp +5C ${f.effect('temp_c', 5).toFixed(3)} (1.000 decoy)`);
