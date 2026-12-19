import type { Row } from '../synth/generate';
import { mulberry32 } from '../synth/rng';
import { interval, nbLogPmf } from './nb';
import type { Model } from './types';

export interface Scores {
  model: string;
  n: number;
  logScore: number; // mean log predictive probability; higher is better
  mae: number;      // mean absolute error of the predicted mean
  coverage80: number;
  perRow: number[]; // log score per row, for paired comparison
}

export function score(model: Model, test: Row[]): Scores {
  const perRow: number[] = [];
  let ae = 0, inside = 0;
  for (const r of test) {
    const p = model.predict(r);
    perRow.push(nbLogPmf(r.birds_flushed, p.mu, p.theta));
    ae += Math.abs(r.birds_flushed - p.mu);
    const [lo, hi] = interval(p, 0.8);
    if (r.birds_flushed >= lo && r.birds_flushed <= hi) inside++;
  }
  const n = test.length;
  return { model: model.name, n, logScore: perRow.reduce((a, b) => a + b, 0) / n, mae: ae / n, coverage80: inside / n, perRow };
}

export interface Bootstrap { meanDiff: number; lo: number; hi: number; resamples: number }

/**
 * Paired bootstrap of the mean log-score difference (a − b), resampling whole
 * shoot days: drives on the same day share weather, so rows are not independent.
 */
export function pairedBootstrap(a: number[], b: number[], days: string[], resamples = 2000, seed = 1): Bootstrap {
  const byDay = new Map<string, number[]>();
  days.forEach((d, i) => { const l = byDay.get(d) ?? []; l.push(a[i]! - b[i]!); byDay.set(d, l); });
  const groups = [...byDay.values()];
  const all = groups.flat();
  const meanDiff = all.reduce((s, x) => s + x, 0) / all.length;
  const r = mulberry32(seed);
  const stats: number[] = [];
  for (let k = 0; k < resamples; k++) {
    let s = 0, n = 0;
    for (let g = 0; g < groups.length; g++) {
      const grp = groups[Math.floor(r() * groups.length)]!;
      for (const x of grp) { s += x; n++; }
    }
    stats.push(s / n);
  }
  stats.sort((x, y) => x - y);
  return { meanDiff, lo: stats[Math.floor(0.025 * resamples)]!, hi: stats[Math.ceil(0.975 * resamples) - 1]!, resamples };
}

export interface Verdict { pass: boolean; reasons: string[]; band: [number, number] }

/**
 * Coverage a perfectly calibrated 80% interval would show in 95% of test sets
 * of size n: exact binomial 2.5% and 97.5% quantiles of Bin(n, level), as shares.
 */
export function coverageBand(n: number, level = 0.8, conf = 0.95): [number, number] {
  const a = (1 - conf) / 2;
  let cdf = 0, lo = -1, hi = n;
  const logC = (k: number) => { let s = 0; for (let i = 1; i <= k; i++) s += Math.log((n - k + i) / i); return s; };
  for (let k = 0; k <= n; k++) {
    cdf += Math.exp(logC(k) + k * Math.log(level) + (n - k) * Math.log(1 - level));
    if (lo < 0 && cdf >= a) lo = k;
    if (cdf >= 1 - a) { hi = k; break; }
  }
  return [lo / n, hi / n];
}

/** The pass rule agreed in SPEC §4. */
export function verdict(candidate: Scores, baseline: Scores, boot: Bootstrap): Verdict {
  const reasons: string[] = [];
  const better = candidate.logScore > baseline.logScore;
  const sig = boot.lo > 0;
  const band = coverageBand(candidate.n);
  const cov = candidate.coverage80 >= band[0] && candidate.coverage80 <= band[1];
  const b = `${Math.round(100 * band[0])}–${Math.round(100 * band[1])}%`;
  reasons.push(better ? 'Log score better than baseline' : 'Log score not better than baseline');
  reasons.push(sig ? '95% CI of the difference excludes zero' : '95% CI of the difference includes zero');
  reasons.push(cov ? `80% interval coverage within ${b} (95% band for ${candidate.n} rows)` : `80% interval coverage ${(100 * candidate.coverage80).toFixed(0)}% outside ${b} (95% band for ${candidate.n} rows)`);
  return { pass: better && sig && cov, reasons, band };
}

export function splitLatest<T extends Row>(rows: T[]): { train: T[]; test: T[]; testSeason: number } {
  const testSeason = Math.max(...rows.map((r) => r.season));
  return { train: rows.filter((r) => r.season < testSeason), test: rows.filter((r) => r.season === testSeason), testSeason };
}
