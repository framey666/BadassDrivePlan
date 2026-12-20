import type { HRow } from './history';
import type { Model } from './types';

/**
 * Shared day-level variation. Drives on the same day share weather, depletion
 * and season drift, so their errors are correlated. Estimated out of sample:
 * for each training season, fit on the others, then compare each day's total
 * flushed with the predicted total. Variance beyond independent NB noise is
 * the day effect (as a multiplier with mean 1). Bias is folded into it.
 */
export function dayVariance(train: HRow[], fit: (rows: HRow[]) => Model): number {
  const seasons = [...new Set(train.map((r) => r.season))];
  let excess = 0, n = 0;
  for (const s of seasons) {
    const m = fit(train.filter((r) => r.season !== s));
    const byDay = new Map<string, { y: number; mu: number; v: number }>();
    for (const r of train.filter((x) => x.season === s)) {
      const p = m.predict(r);
      const d = byDay.get(r.date) ?? { y: 0, mu: 0, v: 0 };
      d.y += r.birds_flushed; d.mu += p.mu; d.v += p.mu + p.mu ** 2 / p.theta;
      byDay.set(r.date, d);
    }
    for (const d of byDay.values()) { excess += (d.y / d.mu - 1) ** 2 - d.v / d.mu ** 2; n++; }
  }
  return n ? Math.max(0, excess / n) : 0;
}
