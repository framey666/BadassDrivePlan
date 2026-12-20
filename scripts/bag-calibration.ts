// Is the day-bag forecast calibrated? Over many synthetic shoots, train on two
// seasons, then for each test-season day check whether the real bag falls in the
// predicted 80% range. Compares point predictions with the bootstrap ensemble.
import { runPipeline, bootstrapEnsemble } from '../src/model/pipeline';
import { withHistory } from '../src/model/history';
import { splitLatest } from '../src/model/evaluate';
import { simulateBag, simulateBagMixture } from '../src/plan/optimiser';
import { shotRatio } from '../src/planView';
import { generate } from '../src/synth/generate';
import type { Model } from '../src/model/types';
import { dayVariance } from '../src/model/dayeffect';
import { fitRateBaseline } from '../src/model/baseline';
import { fitRidgeNB, makeDesign } from '../src/model/ridge';

const SEEDS = Number(process.argv[2] ?? 20);
type Acc = { inside: number; n: number; width: number };
const acc: Record<string, Acc> = {};
const dv: string[] = [];
const add = (k: string, inside: boolean, width: number) => { const a = (acc[k] ??= { inside: 0, n: 0, width: 0 }); a.n++; if (inside) a.inside++; a.width += width; };

for (let seed = 1; seed <= SEEDS; seed++) {
  const { rows } = generate(1000 + seed);
  const pipe = runPipeline(rows);
  const { train, test } = splitLatest(withHistory(rows));
  const sr = shotRatio(train);
  const design = makeDesign([...new Set(train.map((r) => r.drive_id))].sort((a, b) => +a.slice(1) - +b.slice(1)));
  const variants: Array<[string, Model, Model[], number]> = [
    ['rate', pipe.rateModel, bootstrapEnsemble(rows, 'rate', 0, 40, seed), dayVariance(train, fitRateBaseline)],
    ['ridge', pipe.fit, bootstrapEnsemble(rows, 'ridge', pipe.tuning.lambda, 40, seed), dayVariance(train, (t) => fitRidgeNB(t, design, { lambda: pipe.tuning.lambda }))],
  ];
  dv.push(`${variants[0]![3].toFixed(3)}/${variants[1]![3].toFixed(3)}`);
  const days = [...new Set(test.map((r) => r.date))];
  for (const day of days) {
    const dr = test.filter((r) => r.date === day);
    const actual = dr.reduce((a, r) => a + r.birds_shot, 0);
    for (const [name, m, ens, dvar] of variants) {
      for (const [label, bags] of [
        [`${name} point`, simulateBag(dr.map((r) => m.predict(r)), sr, 4000, seed)],
        [`${name} ensemble`, simulateBagMixture(ens.map((e) => dr.map((r) => e.predict(r))), sr, 4000, seed)],
        [`${name} ens+day`, simulateBagMixture(ens.map((e) => dr.map((r) => e.predict(r))), sr, 4000, seed, dvar)],
      ] as const) {
        const s = [...bags].sort((a, b) => a - b);
        const lo = s[Math.floor(0.1 * s.length)]!, hi = s[Math.floor(0.9 * s.length)]!;
        add(label, actual >= lo && actual <= hi, hi - lo);
      }
    }
  }
  process.stderr.write(`seed ${seed} done (${pipe.verdict.pass ? 'ridge passes' : 'ridge fails'})\n`);
}
console.log(`Day-bag 80% range coverage over ${SEEDS} synthetic shoots (20 test days each):`);
for (const [k, a] of Object.entries(acc)) console.log(`  ${k.padEnd(16)} ${(100 * a.inside / a.n).toFixed(1)}%  (n=${a.n}, mean width ${(a.width / a.n).toFixed(0)} birds)`);
console.log('day variance (rate/ridge) per shoot:', dv.join(' '));
