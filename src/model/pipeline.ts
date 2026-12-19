import type { Row } from '../synth/generate';
import { fitBaseline, fitRateBaseline } from './baseline';
import { pairedBootstrap, score, splitLatest, verdict, type Bootstrap, type Scores, type Verdict } from './evaluate';
import { withHistory } from './history';
import { fitRidgeNB, makeDesign, tuneLambda, type RidgeFit, type Tuning } from './ridge';
import type { Model } from './types';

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
