import type { PipelineResult } from './pipeline';
import type { Bootstrap, Scores, Verdict } from './evaluate';
import type { Tuning } from './ridge';

/** Plain-data view of the pipeline, safe to post from a worker. */
export interface ReportSummary {
  testSeason: number; nTrain: number; nTest: number;
  plain: Scores; rate: Scores; ridge: Scores;
  tuning: Tuning; boot: Bootstrap; verdict: Verdict;
  effects: { rainHeavy: number; temp5: number; beaters20v12: number; restUnder7: number; afternoonWoodland: number; afternoonKale: number };
  inUse: { name: string; timeAware: boolean };
  /** Shared day-level variance (multiplier), estimated out of sample. Set by the worker. */
  dayVar?: number;
}

export function summarise(r: PipelineResult): ReportSummary {
  const f = r.fit;
  return {
    testSeason: r.testSeason, nTrain: r.nTrain, nTest: r.nTest, plain: r.plain, rate: r.rate, ridge: r.ridge,
    tuning: r.tuning, boot: r.boot, verdict: r.verdict,
    effects: {
      rainHeavy: f.effect('rain_heavy'), temp5: f.effect('temp_c', 5), beaters20v12: f.effect('log_beaters', Math.log(20 / 12)),
      restUnder7: f.effect('rest_under_7'), afternoonWoodland: f.effect('afternoon_woodland'), afternoonKale: f.effect('afternoon_kale'),
    },
    inUse: { name: r.inUse.name, timeAware: !!r.inUse.timeAware },
  };
}
