import type { Row } from '../synth/generate';
import { fitBaseline, fitRateBaseline } from './baseline';
import { pairedBootstrap, score, splitLatest, verdict, type Bootstrap, type Scores, type Verdict } from './evaluate';
import { withHistory } from './history';
import { fitRidgeNB, makeDesign, tuneLambda, type RidgeFit, type Tuning } from './ridge';
import type { Model } from './types';
import { mulberry32 } from '../synth/rng';
import type { HRow } from './history';

export interface PipelineResult {
  testSeason: number; nTrain: number; nTest: number;
  plain: Scores; rate: Scores; ridge: Scores;
  tuning: Tuning; boot: Bootstrap; verdict: Verdict;
  fit: RidgeFit; inUse: Model; rateModel: Model;
}

/** Fit on earlier seasons, tune by LOSO on them, score once on the latest season. */
export function runPipeline(rows: Row[]): PipelineResult {
  const all = withHistory(rows);
  const { train, test, testSeason } = splitLatest(all);
  const drives = [...new Set(train.map((r) => r.drive_id))].sort((a, b) => +a.slice(1) - +b.slice(1));
  const plainM = fitBaseline(train), rateM = fitRateBaseline(train);
  const tuning = tuneLambda(train, drives);
  const fit = fitRidgeNB(train, makeDesign(drives), { lambda: tuning.lambda });
  const plain = score(plainM, test), rate = score(rateM, test), ridge = score(fit, test);
  const boot = pairedBootstrap(ridge.perRow, rate.perRow, test.map((r) => r.date), 2000, 42);
  const v = verdict(ridge, rate, boot);
  return { testSeason, nTrain: train.length, nTest: test.length, plain, rate, ridge, tuning, boot, verdict: v, fit, rateModel: rateM, inUse: v.pass ? fit : rateM };
}

/**
 * Parameter uncertainty: refit the chosen model on training data resampled by
 * whole shoot days (with replacement). Each refit is one plausible model.
 * Ridge refits keep the tuned lambda (tuning is not repeated).
 */
export function bootstrapEnsemble(rows: Row[], kind: 'rate' | 'ridge', lambda: number, B = 40, seed = 11): Model[] {
  const { train } = splitLatest(withHistory(rows));
  const drives = [...new Set(train.map((r) => r.drive_id))].sort((a, b) => +a.slice(1) - +b.slice(1));
  const byDay = new Map<string, HRow[]>();
  for (const r of train) { const l = byDay.get(r.date) ?? []; l.push(r); byDay.set(r.date, l); }
  const days = [...byDay.values()];
  const rng = mulberry32(seed);
  const design = makeDesign(drives);
  const out: Model[] = [];
  for (let b = 0; b < B; b++) {
    const sample: HRow[] = [];
    for (let i = 0; i < days.length; i++) sample.push(...days[Math.floor(rng() * days.length)]!);
    // A drive can be missing from a resample; the rate model then falls back to the overall rate.
    out.push(kind === 'rate' ? fitRateBaseline(sample) : fitRidgeNB(sample, design, { lambda }));
  }
  return out;
}
